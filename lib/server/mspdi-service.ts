import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { buildImportPlan, exportMspdi, parseMspdi, type ExportTask, type ImportPlan } from "@/lib/mspdi";
import { wbsCodes, wbsOrder } from "@/lib/schedule-grid";
import { depthOf } from "@/lib/tasks";
import { activityHH, loadScheduleContext, previewSchedule } from "@/lib/server/schedule-service";
import { recomputeRollup } from "@/lib/server/rollup";
import { recalculateProjectDRI } from "@/lib/server/dri-service";

export interface ImportOptions {
  /** Cancelar as linhas que vieram do Project e não estão mais no arquivo. */
  cancelMissing: boolean;
  /** Criar a linha de base do DataPulse a partir da linha de base 0 do Project. */
  createBaseline: boolean;
}

async function existingRows(projectId: string) {
  return prisma.milestone.findMany({
    where: { projectId },
    select: { id: true, externalId: true, name: true, startDate: true, forecastDate: true, plannedDate: true, kind: true },
  });
}

export async function planImport(projectId: string, organizationId: string, xml: string): Promise<{ plan?: ImportPlan; error?: string }> {
  // Id ausente nunca vira consulta sem filtro.
  if (typeof projectId !== "string" || !projectId || typeof organizationId !== "string" || !organizationId) {
    return { error: "Projeto não identificado." };
  }
  if (typeof xml !== "string" || !xml) return { error: "Arquivo vazio." };
  const project = await prisma.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } });
  if (!project) return { error: "Projeto não encontrado." };
  let ms;
  try {
    ms = parseMspdi(xml);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Arquivo inválido." };
  }
  if (!ms.tasks.length) return { error: "Nenhuma tarefa no arquivo." };
  const rows = await existingRows(project.id);
  return {
    plan: buildImportPlan(
      ms,
      rows.map((r) => ({ id: r.id, externalId: r.externalId, name: r.name, start: r.startDate, finish: r.forecastDate ?? r.plannedDate })),
    ),
  };
}

/** Grava a importação. Nada é apagado; o realizado do Project (% e datas reais) vale para atividades sem documentos. */
export async function applyImport(
  projectId: string,
  organizationId: string,
  actor: { id: string; name: string },
  xml: string,
  fileName: string,
  opts: ImportOptions,
): Promise<{ error?: string; plan?: ImportPlan }> {
  const { plan, error } = await planImport(projectId, organizationId, xml);
  if (error || !plan) return { error };
  const rows = await existingRows(projectId);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const idByUid = new Map<number, string>();
  for (const i of plan.items) idByUid.set(i.uid, i.matchId ?? `ms${randomUUID().replace(/-/g, "").slice(0, 23)}`);

  // Realizado do Project (% e datas reais) só entra em atividade sem
  // documentos: onde há documento, o avanço continua vindo deles.
  const withDocs = new Set(
    (
      await prisma.document.findMany({
        where: { projectId, scheduleTaskId: { not: null } },
        select: { scheduleTaskId: true },
        distinct: ["scheduleTaskId"],
      })
    ).map((d) => d.scheduleTaskId as string),
  );
  const realized = (i: (typeof plan.items)[number], id: string) => {
    if (i.summary || withDocs.has(id) || (i.percent <= 0 && !i.actualStart)) return {};
    const done = i.percent >= 100;
    return {
      actualStart: i.actualStart ?? i.start,
      ...(done
        ? { status: "DONE" as const, progress: 100, actualDate: i.actualFinish ?? i.finish }
        : { status: "IN_PROGRESS" as const, progress: Math.round(i.percent) }),
    };
  };

  const ops = [];
  for (const i of plan.items) {
    const id = idByUid.get(i.uid)!;
    const parentId = i.parentUid != null ? idByUid.get(i.parentUid) ?? null : null;
    const leafMilestone = i.kind === "MILESTONE" && !i.summary;
    const common = {
      name: i.name,
      parentId,
      sortOrder: i.order,
      scheduleMode: i.mode,
      durationDays: i.summary ? null : i.durationDays,
      startDate: leafMilestone ? null : i.start,
      forecastDate: i.finish,
      constraintType: i.constraint,
      constraintDate: i.constraintDate,
      hh: i.workHours,
      externalId: String(i.uid),
      ...realized(i, id),
    };
    if (i.matchId) {
      const cur = rowById.get(i.matchId)!;
      ops.push(
        prisma.milestone.update({
          where: { id },
          data: {
            ...common,
            ...(leafMilestone ? { kind: "MILESTONE" as const } : {}),
            ...(cur.plannedDate ? {} : { plannedDate: i.baseline?.finish ?? i.finish }),
          },
        }),
      );
      if (i.finishChanged && i.fromFinish && i.finish) {
        ops.push(
          prisma.deadlineChange.create({
            data: { milestoneId: id, fromDate: i.fromFinish, toDate: i.finish, reason: `Importado do MS Project (${fileName}).`, origin: "MSPROJECT", changedById: actor.id },
          }),
        );
      }
    } else {
      ops.push(
        prisma.milestone.create({
          data: { id, projectId, kind: i.kind, plannedDate: i.baseline?.finish ?? i.finish, ...common },
        }),
      );
    }
  }

  // Dependências das linhas importadas: as do arquivo substituem as atuais.
  const importedIds = [...idByUid.values()];
  ops.push(prisma.taskDependency.deleteMany({ where: { successorId: { in: importedIds } } }));
  const deps = plan.items.flatMap((i) =>
    i.predecessors.map((p) => ({
      predecessorId: idByUid.get(p.uid)!,
      successorId: idByUid.get(i.uid)!,
      type: p.type,
      lagDays: p.lagDays,
    })),
  );
  if (deps.length) ops.push(prisma.taskDependency.createMany({ data: deps, skipDuplicates: true }));

  if (opts.cancelMissing && plan.missing.length) {
    ops.push(prisma.milestone.updateMany({ where: { id: { in: plan.missing.map((m) => m.id) }, projectId }, data: { status: "CANCELLED" } }));
  }

  const baselineItems = plan.items.filter((i) => !i.summary && i.baseline);
  const makeBaseline = opts.createBaseline && baselineItems.length > 0;
  if (makeBaseline) {
    const last = await prisma.scheduleBaseline.findFirst({ where: { projectId }, orderBy: { number: "desc" }, select: { number: true } });
    ops.push(prisma.scheduleBaseline.updateMany({ where: { projectId, active: true }, data: { active: false } }));
    ops.push(
      prisma.scheduleBaseline.create({
        data: {
          projectId,
          number: last ? last.number + 1 : 0,
          reason: `Linha de base 0 do MS Project (${fileName})`,
          createdById: actor.id,
          createdByName: actor.name,
          items: {
            create: baselineItems.map((i) => ({
              milestoneId: idByUid.get(i.uid)!,
              name: i.name,
              start: i.baseline!.start,
              finish: i.baseline!.finish,
              hh: i.baseline!.workHours ?? i.workHours ?? Math.max(i.durationDays, 0) * 8,
              hhFromDuration: !(i.baseline!.workHours ?? i.workHours),
            })),
          },
        },
      }),
    );
    for (const i of baselineItems) {
      ops.push(prisma.milestone.update({ where: { id: idByUid.get(i.uid)! }, data: { plannedDate: i.baseline!.finish } }));
    }
  }

  ops.push(
    prisma.scheduleExchange.create({
      data: {
        projectId, direction: "IMPORT", fileName, created: plan.created, updated: plan.updated,
        cancelled: opts.cancelMissing ? plan.missing.length : 0, baseline: makeBaseline, userId: actor.id, userName: actor.name,
      },
    }),
  );

  await prisma.$transaction(ops);
  await refreshFloat(projectId, organizationId);
  const parents = new Set(plan.items.map((i) => (i.parentUid != null ? idByUid.get(i.parentUid) : null)).filter((x): x is string => !!x));
  for (const p of parents) await recomputeRollup(p);
  await recalculateProjectDRI(projectId);
  return { plan };
}

/** Recalcula só folga e caminho crítico (as datas ficam como vieram do Project). */
export async function refreshFloat(projectId: string, organizationId: string): Promise<void> {
  const ctx = await loadScheduleContext(projectId, organizationId);
  if (!ctx) return;
  const { result } = previewSchedule(ctx);
  const now = new Date();
  await prisma.$transaction(
    [...result.tasks.values()].map((s) =>
      prisma.milestone.update({
        where: { id: s.id },
        data: { lateStart: s.lateStart, lateFinish: s.lateFinish, totalFloat: s.totalFloat, critical: s.critical, scheduledAt: now },
      }),
    ),
  );
}

/** XML (MSPDI) do cronograma, com o avanço dos documentos. Atribui UID a quem não tem. */
export async function buildExport(
  projectId: string,
  organizationId: string,
  actor: { id: string; name: string },
): Promise<{ xml: string; name: string } | null> {
  const ctx = await loadScheduleContext(projectId, organizationId);
  if (!ctx) return null;
  const project = await prisma.project.findUnique({ where: { id: ctx.projectId }, select: { name: true } });
  const db = await prisma.milestone.findMany({
    where: { projectId: ctx.projectId },
    select: { id: true, externalId: true, progress: true, status: true },
  });
  const dbById = new Map(db.map((m) => [m.id, m]));
  let nextUid = Math.max(0, ...db.map((m) => Number(m.externalId)).filter((n) => Number.isInteger(n))) + 1;
  const uidOf = new Map<string, number>();
  const assign: { id: string; uid: number }[] = [];
  for (const r of wbsOrder(ctx.state.rows)) {
    const ext = Number(dbById.get(r.id)?.externalId);
    if (Number.isInteger(ext) && ext > 0) uidOf.set(r.id, ext);
    else {
      uidOf.set(r.id, nextUid);
      assign.push({ id: r.id, uid: nextUid });
      nextUid += 1;
    }
  }

  const active = await prisma.scheduleBaseline.findFirst({
    where: { projectId: ctx.projectId, active: true },
    select: { items: { select: { milestoneId: true, start: true, finish: true, hh: true } } },
  });
  const bl = new Map((active?.items ?? []).map((i) => [i.milestoneId, i]));
  const { result } = previewSchedule(ctx);
  const codes = wbsCodes(ctx.state.rows);
  const parents = new Set(ctx.state.rows.map((r) => r.parentId).filter(Boolean));
  const today = new Date();

  const tasks: ExportTask[] = wbsOrder(ctx.state.rows)
    .filter((r) => r.status !== "CANCELLED")
    .map((r) => {
      const s = result.tasks.get(r.id);
      const start = s?.start ?? r.start ?? r.finish ?? today;
      const finish = s?.finish ?? r.finish ?? start;
      const summary = parents.has(r.id);
      const durationDays = s?.durationDays ?? r.durationDays ?? 1;
      const hh = activityHH(ctx, r) ?? durationDays * 8;
      const b = bl.get(r.id);
      const act = ctx.actual.get(r.id);
      const m = dbById.get(r.id);
      return {
        uid: uidOf.get(r.id)!,
        name: r.name,
        wbs: codes.get(r.id) ?? "",
        level: depthOf(ctx.state.rows, r.id),
        summary,
        milestone: r.kind === "MILESTONE" && !summary,
        manual: r.mode === "MANUAL",
        start,
        finish,
        durationDays: r.kind === "MILESTONE" && !summary ? 0 : durationDays,
        workHours: summary ? 0 : hh,
        percent: m?.status === "DONE" ? 100 : m?.progress ?? 0,
        constraint: r.constraint,
        constraintDate: r.constraintDate,
        actualStart: act?.actualStart ?? null,
        actualFinish: m?.status === "DONE" ? act?.actualDate ?? null : null,
        baseline: b ? { start: b.start, finish: b.finish, workHours: Number(b.hh) } : null,
        predecessors: ctx.state.deps
          .filter((d) => d.successorId === r.id && uidOf.has(d.predecessorId))
          .map((d) => ({ uid: uidOf.get(d.predecessorId)!, type: d.type, lagDays: d.lagDays })),
      };
    });

  await prisma.$transaction([
    ...assign.map((a) => prisma.milestone.update({ where: { id: a.id }, data: { externalId: String(a.uid) } })),
    prisma.scheduleExchange.create({
      data: { projectId: ctx.projectId, direction: "EXPORT", fileName: `${project?.name ?? "cronograma"}.xml`, userId: actor.id, userName: actor.name },
    }),
  ]);

  return {
    xml: exportMspdi({ projectName: project?.name ?? "Cronograma", projectStart: ctx.projectStart, holidays: ctx.settings.holidays, tasks }),
    name: project?.name ?? "cronograma",
  };
}
