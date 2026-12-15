import { prisma } from "@/lib/prisma";
import {
  computeSchedule,
  diffSchedule,
  durationFromHH,
  WorkCalendar,
  type ScheduleChange,
  type ScheduleResult,
  type ScheduleTask,
} from "@/lib/schedule";
import { applyGridEdit, wbsOrder, type GridEdit, type GridRow, type GridState } from "@/lib/schedule-grid";
import { documentMilestones, progressSummary, weightDocuments } from "@/lib/physical-progress";
import { loadDeadlineSettings } from "@/lib/server/deadline-settings";
import { recomputeRollup } from "@/lib/server/rollup";
import { descendantIds } from "@/lib/tasks";
import { recalculateProjectDRI } from "@/lib/server/dri-service";
import type { DeadlineSettings } from "@/lib/deadline-settings";
import type { SheetFormat } from "@/lib/documents";

/** Documento vinculado a uma atividade, com o que o cronograma precisa. */
export interface LinkedDoc {
  id: string;
  number: string | null;
  name: string;
  sheetFormat: SheetFormat | null;
  sheetCount: number;
  responsibleId: string | null;
  a1: number;
  hh: number;
  /** 0–100 pelo critério Emitiu/Aprovou. */
  progress: number;
  issuedAt: Date | null;
  approvedAt: Date | null;
  cancelled: boolean;
  /** Revisão atual em produção (rascunho sem pacote) — recebe o prazo da atividade. */
  productionRevision: { id: string; name: string; dueAt: Date | null } | null;
  currentStatus: string | null;
}

export interface ScheduleContext {
  projectId: string;
  organizationId: string;
  settings: DeadlineSettings;
  projectStart: Date;
  state: GridState;
  /** Datas atuais gravadas (para a prévia e o histórico). */
  current: Map<string, { start: Date | null; finish: Date | null }>;
  docsByTask: Map<string, LinkedDoc[]>;
  actual: Map<string, { actualStart: Date | null; actualDate: Date | null }>;
}

const num = (v: unknown) => (v == null ? null : Number(v));

export async function loadScheduleContext(rawProjectId: string, organizationId: string): Promise<ScheduleContext | null> {
  // Sem id válido não há consulta: `where: { id: undefined }` no Prisma
  // significaria "qualquer projeto".
  if (typeof rawProjectId !== "string" || !rawProjectId || typeof organizationId !== "string" || !organizationId) return null;
  const project = await prisma.project.findFirst({
    where: { id: rawProjectId, organizationId },
    select: { id: true, startsAt: true, createdAt: true },
  });
  if (!project) return null;
  const projectId = project.id;
  const [settings, tasks, deps, docs] = await Promise.all([
    loadDeadlineSettings(organizationId, projectId),
    prisma.milestone.findMany({
      where: { projectId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true, name: true, parentId: true, kind: true, status: true, sortOrder: true,
        scheduleMode: true, durationDays: true, durationFromHH: true, hh: true, crew: true,
        constraintType: true, constraintDate: true, startDate: true, plannedDate: true,
        forecastDate: true, actualDate: true, actualStart: true,
      },
    }),
    prisma.taskDependency.findMany({
      where: { successor: { projectId } },
      select: { predecessorId: true, successorId: true, type: true, lagDays: true },
    }),
    prisma.document.findMany({
      where: { projectId, scheduleTaskId: { not: null } },
      select: {
        id: true, number: true, name: true, sheetFormat: true, sheetCount: true, responsibleId: true, scheduleTaskId: true,
        revisions: {
          select: {
            id: true, name: true, status: true, sequence: true, milestoneId: true, dueAt: true,
            transitions: { where: { action: { in: ["SUBMITTED", "APPROVED"] } }, select: { action: true, createdAt: true } },
          },
        },
      },
    }),
  ]);

  const docsByTask = new Map<string, LinkedDoc[]>();
  for (const d of docs) {
    const m = documentMilestones({ ...d, sheetFormat: d.sheetFormat as SheetFormat | null });
    const [w] = weightDocuments([{ ...m, cancelled: false }]);
    const cur = [...d.revisions].sort((a, b) => b.sequence - a.sequence)[0];
    const progress = m.approvedAt ? 100 : m.issuedAt ? settings.issuedProgressPct : 0;
    const linked: LinkedDoc = {
      id: d.id, number: d.number, name: d.name, sheetFormat: d.sheetFormat as SheetFormat | null,
      sheetCount: d.sheetCount, responsibleId: d.responsibleId,
      a1: m.a1 ?? w.weightA1, hh: (m.a1 ?? w.weightA1) * settings.hhPerA1,
      progress, issuedAt: m.issuedAt, approvedAt: m.approvedAt, cancelled: m.cancelled,
      productionRevision: cur && cur.status === "DRAFT" && !cur.milestoneId ? { id: cur.id, name: cur.name, dueAt: cur.dueAt } : null,
      currentStatus: cur?.status ?? null,
    };
    const list = docsByTask.get(d.scheduleTaskId!) ?? [];
    list.push(linked);
    docsByTask.set(d.scheduleTaskId!, list);
  }

  const rowsRaw: GridRow[] = tasks.map((t, i) => ({
    id: t.id, ref: i + 1, name: t.name, parentId: t.parentId, kind: t.kind,
    mode: t.scheduleMode, durationDays: t.durationDays, durationFromHH: t.durationFromHH,
    hh: num(t.hh), crew: num(t.crew),
    start: t.kind === "MILESTONE" ? (t.forecastDate ?? t.plannedDate) : t.startDate,
    finish: t.forecastDate ?? t.plannedDate,
    constraint: t.constraintType, constraintDate: t.constraintDate, status: t.status,
    sortOrder: t.sortOrder || i,
  }));
  // Id = posição na EDT (como o Project).
  const ordered = wbsOrder(rowsRaw);
  const refs = new Map(ordered.map((r, i) => [r.id, i + 1]));
  const rows = rowsRaw.map((r) => ({ ...r, ref: refs.get(r.id) ?? r.ref }));

  return {
    projectId,
    organizationId,
    settings,
    projectStart: project.startsAt ?? project.createdAt,
    state: { rows, deps: deps.map((d) => ({ ...d })) },
    current: new Map(rows.map((r) => [r.id, { start: r.start, finish: r.finish }])),
    docsByTask,
    actual: new Map(tasks.map((t) => [t.id, { actualStart: t.actualStart, actualDate: t.actualDate }])),
  };
}

/** HH da atividade: soma dos documentos vinculados; sem documentos, o HH informado. */
export function activityHH(ctx: ScheduleContext, row: GridRow): number | null {
  const docs = (ctx.docsByTask.get(row.id) ?? []).filter((d) => !d.cancelled);
  if (docs.length) return docs.reduce((s, d) => s + d.hh, 0);
  return row.hh;
}

/** Pessoas: informado pelo gerente; vazio = sugestão pelos responsáveis distintos dos documentos. */
export function activityCrew(ctx: ScheduleContext, row: GridRow): { value: number; suggested: boolean } {
  if (row.crew && row.crew > 0) return { value: row.crew, suggested: false };
  const people = new Set((ctx.docsByTask.get(row.id) ?? []).map((d) => d.responsibleId).filter(Boolean));
  return { value: Math.max(1, people.size), suggested: true };
}

export function toEngineTasks(ctx: ScheduleContext, state: GridState): ScheduleTask[] {
  const cal = new WorkCalendar(ctx.settings.holidays);
  const parents = new Set(state.rows.map((r) => r.parentId).filter(Boolean));
  return state.rows.map((r) => {
    const isLeafMilestone = r.kind === "MILESTONE" && !parents.has(r.id);
    let duration = r.durationDays ?? (r.start && r.finish ? cal.span(r.start, r.finish) : 1);
    if (r.durationFromHH && !isLeafMilestone) {
      const hh = activityHH(ctx, r);
      if (hh && hh > 0) duration = durationFromHH(hh, activityCrew(ctx, r).value);
    }
    const act = ctx.actual.get(r.id);
    return {
      id: r.id,
      name: r.name,
      parentId: r.parentId,
      milestone: isLeafMilestone,
      mode: r.mode,
      durationDays: isLeafMilestone ? 0 : duration,
      start: r.start,
      finish: r.finish,
      constraint: r.constraint,
      constraintDate: r.constraintDate,
      done: r.status === "DONE",
      cancelled: r.status === "CANCELLED",
      actualStart: act?.actualStart ?? null,
      actualFinish: act?.actualDate ?? null,
    };
  });
}

/**
 * Linhas cujas datas o cálculo pode gravar: automáticas, a linha editada e
 * resumos com alguma automática abaixo. Projeto antigo (tudo manual) não muda.
 */
function writableIds(state: GridState, result: ScheduleResult, editedId: string | null): Set<string> {
  const out = new Set<string>();
  for (const r of state.rows) {
    const s = result.tasks.get(r.id);
    if (!s) continue;
    if (s.summary) {
      const below = descendantIds(state.rows, r.id);
      if (state.rows.some((x) => below.has(x.id) && (x.mode === "AUTO" || x.id === editedId))) out.add(r.id);
    } else if (r.mode === "AUTO" || r.id === editedId) {
      out.add(r.id);
    }
  }
  return out;
}

export interface SchedulePreview {
  state: GridState;
  result: ScheduleResult;
  changes: ScheduleChange[];
  notes: string[];
  warnings: string[];
  projectFinishFrom: Date | null;
  projectFinishTo: Date | null;
  error: string | null;
}

/** Calcula o cronograma (com uma edição opcional) sem gravar nada. */
export function previewSchedule(ctx: ScheduleContext, edit?: { rowId: string; edit: GridEdit }): SchedulePreview {
  let state = ctx.state;
  let notes: string[] = [];
  if (edit) {
    const o = applyGridEdit(ctx.state, edit.rowId, edit.edit, ctx.settings.holidays);
    if (o.error) {
      return {
        state: ctx.state, result: { tasks: new Map(), projectFinish: null, warnings: [] }, changes: [], notes: [],
        warnings: [], projectFinishFrom: null, projectFinishTo: null, error: o.error,
      };
    }
    state = o.state;
    notes = o.notes;
  }
  const engineTasks = toEngineTasks(ctx, state);
  const result = computeSchedule({
    tasks: engineTasks,
    dependencies: state.deps,
    projectStart: ctx.projectStart,
    statusDate: new Date(),
    holidays: ctx.settings.holidays,
  });
  const currentAsTasks = engineTasks.map((t) => ({ ...t, start: ctx.current.get(t.id)?.start ?? null, finish: ctx.current.get(t.id)?.finish ?? null }));
  const writable = writableIds(state, result, edit?.rowId ?? null);
  const changes = diffSchedule(currentAsTasks, result, ctx.settings.holidays).filter((c) => writable.has(c.id));
  const finishes = [...ctx.current.values()].map((c) => c.finish).filter((d): d is Date => !!d);
  return {
    state,
    result,
    changes,
    notes,
    warnings: result.warnings,
    projectFinishFrom: finishes.length ? new Date(Math.max(...finishes.map((d) => d.getTime()))) : null,
    projectFinishTo: result.projectFinish,
    error: null,
  };
}

/**
 * Grava o cronograma calculado: campos editados, datas, folga, caminho
 * crítico, dependências e histórico (origem MANUAL para a linha editada,
 * PROPAGATED para as que se moveram por causa dela). Depois desce o prazo
 * para os documentos em produção e sobe o avanço dos documentos.
 */
export async function applySchedule(
  ctx: ScheduleContext,
  preview: SchedulePreview,
  opts: { actorId: string; sourceTaskId?: string | null; reason?: string | null },
): Promise<void> {
  const now = new Date();
  const { state, result } = preview;
  const kindById = new Map(state.rows.map((r) => [r.id, r.kind]));
  const written = writableIds(state, result, opts.sourceTaskId ?? null);
  const ops = [];

  for (const r of state.rows) {
    const s = result.tasks.get(r.id);
    const isMarker = r.kind === "MILESTONE" && !s?.summary;
    // Atividade manual: as datas são as digitadas. Só grava datas se foi ela a
    // editada; as demais ficam como estão (o motor só preencheria lacunas).
    const writeDates = written.has(r.id);
    ops.push(
      prisma.milestone.update({
        where: { id: r.id },
        data: {
          name: r.name,
          kind: r.kind,
          parentId: r.parentId,
          sortOrder: r.sortOrder,
          scheduleMode: r.mode,
          durationDays: s && !s.summary && writeDates ? s.durationDays : r.durationDays,
          durationFromHH: r.durationFromHH,
          hh: r.hh,
          crew: r.crew,
          constraintType: r.constraint,
          constraintDate: r.constraintDate,
          ...(s && writeDates ? { startDate: isMarker ? null : s.start, forecastDate: s.finish } : {}),
          ...(s
            ? {
                lateStart: s.lateStart,
                lateFinish: s.lateFinish,
                totalFloat: s.totalFloat,
                critical: s.critical,
                scheduledAt: now,
              }
            : {}),
        },
      }),
    );
  }

  // Dependências: substitui as do projeto pelas do estado calculado.
  ops.push(prisma.taskDependency.deleteMany({ where: { successor: { projectId: ctx.projectId } } }));
  if (state.deps.length) {
    ops.push(
      prisma.taskDependency.createMany({
        data: state.deps.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId, type: d.type, lagDays: d.lagDays })),
        skipDuplicates: true,
      }),
    );
  }

  // Histórico de prazo (término).
  const effective = preview.changes.filter((c) => written.has(c.id));
  for (const c of effective) {
    if (!c.fromFinish || c.fromFinish.getTime() === c.toFinish.getTime()) continue;
    if (kindById.get(c.id) === undefined) continue;
    ops.push(
      prisma.deadlineChange.create({
        data: {
          milestoneId: c.id,
          fromDate: c.fromFinish,
          toDate: c.toFinish,
          reason: opts.reason || (c.id === opts.sourceTaskId ? "Alterado no cronograma." : "Recalculado pelo cronograma."),
          origin: c.id === opts.sourceTaskId ? "MANUAL" : "PROPAGATED",
          sourceTaskId: opts.sourceTaskId ?? null,
          changedById: opts.actorId,
        },
      }),
    );
  }

  // Prazo desce para os documentos em produção da atividade: só os que
  // acompanhavam a atividade (sem prazo, ou com o mesmo término de antes).
  for (const c of effective) {
    for (const d of ctx.docsByTask.get(c.id) ?? []) {
      const rev = d.productionRevision;
      if (!rev) continue;
      const followed = !rev.dueAt || (c.fromFinish && rev.dueAt.toISOString().slice(0, 10) === c.fromFinish.toISOString().slice(0, 10));
      if (!followed) continue;
      ops.push(prisma.documentRevision.update({ where: { id: rev.id }, data: { dueAt: c.toFinish } }));
      if (rev.dueAt) {
        ops.push(
          prisma.deadlineChange.create({
            data: {
              revisionId: rev.id,
              fromDate: rev.dueAt,
              toDate: c.toFinish,
              reason: `Acompanhou a atividade do cronograma.`,
              origin: "PROPAGATED",
              sourceTaskId: opts.sourceTaskId ?? c.id,
              changedById: opts.actorId,
            },
          }),
        );
      }
    }
  }

  await prisma.$transaction(ops);
  // Resumos (qualquer nível): status e avanço somados das filhas.
  const parentsOfLeaves = new Set(
    state.rows
      .filter((r) => r.parentId && !state.rows.some((c) => c.parentId === r.id))
      .map((r) => r.parentId as string),
  );
  for (const p of parentsOfLeaves) await recomputeRollup(p);
  await syncActivitiesFromDocuments(ctx.projectId, ctx.organizationId);
  await recalculateProjectDRI(ctx.projectId);
}

/**
 * Avanço sobe dos documentos para a atividade (decisão de 15/12/2026: avanço
 * real, calculado pelos documentos). Atividade com documentos vinculados:
 * avanço = Σ (A1 eq × avanço) ÷ Σ A1 eq; todos aprovados = concluída, com a
 * data real da última aprovação; início real = primeira emissão.
 */
export async function syncActivitiesFromDocuments(projectId: string, organizationId: string): Promise<void> {
  const ctx = await loadScheduleContext(projectId, organizationId);
  if (!ctx) return;
  const touchedParents = new Set<string>();
  for (const [taskId, docs] of ctx.docsByTask) {
    const row = ctx.state.rows.find((r) => r.id === taskId);
    if (!row || row.status === "CANCELLED") continue;
    const active = docs.filter((d) => !d.cancelled);
    if (!active.length) continue;
    const weighted = weightDocuments(
      active.map((d) => ({ id: d.id, a1: d.a1, issuedAt: d.issuedAt, approvedAt: d.approvedAt, cancelled: false })),
    );
    const s = progressSummary(weighted, new Date(), ctx.settings.issuedProgressPct, ctx.settings.hhPerA1);
    const progress = Math.round(s.pct);
    const allApproved = active.every((d) => d.approvedAt);
    const lastApproval = allApproved
      ? new Date(Math.max(...active.map((d) => d.approvedAt!.getTime())))
      : null;
    const firstIssue = active.map((d) => d.issuedAt).filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const status = allApproved ? "DONE" : progress > 0 && row.status === "NOT_STARTED" ? "IN_PROGRESS" : row.status === "DONE" ? "IN_PROGRESS" : row.status;
    const act = ctx.actual.get(taskId);
    await prisma.milestone.update({
      where: { id: taskId },
      data: {
        progress: allApproved ? 100 : Math.min(99, progress),
        status: status as never,
        actualDate: lastApproval,
        actualStart: act?.actualStart ?? firstIssue,
      },
    });
    if (row.parentId) touchedParents.add(row.parentId);
  }
  for (const p of touchedParents) await recomputeRollup(p);
}

/** Depois de um evento de documento (envio, parecer, cancelamento): atualiza a atividade dele. */
export async function syncActivityOfDocument(documentId: string): Promise<void> {
  if (typeof documentId !== "string" || !documentId) return;
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: { scheduleTaskId: true, projectId: true, project: { select: { organizationId: true } } },
  });
  if (!doc?.scheduleTaskId) return;
  await syncActivitiesFromDocuments(doc.projectId, doc.project.organizationId);
}
