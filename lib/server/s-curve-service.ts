import { prisma } from "@/lib/prisma";
import { WorkCalendar } from "@/lib/schedule";
import { buildSCurve, type CurveActivity, type CurveIndicators, type CurvePointS } from "@/lib/s-curve";
import { activityHH, loadScheduleContext, type ScheduleContext } from "@/lib/server/schedule-service";

/** HH da atividade para a curva; sem HH, estimado pela duração (dias úteis × 8 h). */
function weightOf(ctx: ScheduleContext, rowId: string): { hh: number; fromDuration: boolean } {
  const row = ctx.state.rows.find((r) => r.id === rowId)!;
  const hh = activityHH(ctx, row);
  if (hh && hh > 0) return { hh, fromDuration: false };
  const cal = new WorkCalendar(ctx.settings.holidays);
  const cur = ctx.current.get(rowId);
  const days = row.kind === "MILESTONE" ? 0 : row.durationDays ?? (cur?.start && cur.finish ? cal.span(cur.start, cur.finish) : 1);
  return { hh: days * 8, fromDuration: true };
}

function leafRows(ctx: ScheduleContext) {
  const parents = new Set(ctx.state.rows.map((r) => r.parentId).filter(Boolean));
  return ctx.state.rows.filter((r) => !parents.has(r.id) && r.status !== "CANCELLED");
}

/**
 * Congela a linha de base: datas e HH de cada atividade. A anterior fica
 * guardada (inativa). O término planejado das tarefas passa a ser o da nova
 * linha de base (é o que o Gantt e o atraso comparam).
 */
export async function saveBaseline(
  projectId: string,
  organizationId: string,
  actor: { id: string; name: string },
  reason: string | null,
): Promise<{ error?: string; number?: number }> {
  const ctx = await loadScheduleContext(projectId, organizationId);
  if (!ctx) return { error: "Projeto não encontrado." };
  const rows = leafRows(ctx).filter((r) => {
    const c = ctx.current.get(r.id);
    return c?.finish || c?.start;
  });
  if (!rows.length) return { error: "Nenhuma atividade com datas: monte o cronograma antes de salvar a linha de base." };
  const last = await prisma.scheduleBaseline.findFirst({
    where: { projectId: ctx.projectId },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  const number = last ? last.number + 1 : 0;
  if (number > 0 && !reason?.trim()) return { error: "Informe o motivo da nova linha de base." };

  const items = rows.map((r) => {
    const c = ctx.current.get(r.id)!;
    const start = (c.start ?? c.finish)!;
    const finish = (c.finish ?? c.start)!;
    const w = weightOf(ctx, r.id);
    return { milestoneId: r.id, name: r.name, start, finish: finish < start ? start : finish, hh: w.hh, hhFromDuration: w.fromDuration };
  });

  await prisma.$transaction([
    prisma.scheduleBaseline.updateMany({ where: { projectId: ctx.projectId, active: true }, data: { active: false } }),
    prisma.scheduleBaseline.create({
      data: {
        projectId: ctx.projectId,
        number,
        reason: reason?.trim() || (number === 0 ? "Linha de base inicial" : null),
        createdById: actor.id,
        createdByName: actor.name,
        items: { create: items },
      },
    }),
    ...items.map((i) => prisma.milestone.update({ where: { id: i.milestoneId }, data: { plannedDate: i.finish } })),
  ]);
  return { number };
}

export interface SCurveView {
  points: CurvePointS[];
  indicators: CurveIndicators;
  baselines: { id: string; number: number; reason: string | null; active: boolean; createdAt: Date; createdByName: string | null; items: number }[];
  activeBaseline: number | null;
  unlinkedDocs: number;
  estimatedWeights: number;
  issuedPct: number;
  hhPerA1: number;
}

export async function loadSCurve(projectId: string, organizationId: string): Promise<SCurveView | null> {
  const ctx = await loadScheduleContext(projectId, organizationId);
  if (!ctx) return null;
  const [baselines, tasks, entries, dri, unlinkedDocs] = await Promise.all([
    prisma.scheduleBaseline.findMany({
      where: { projectId: ctx.projectId },
      orderBy: { number: "desc" },
      select: {
        id: true, number: true, reason: true, active: true, createdAt: true, createdByName: true,
        items: { select: { milestoneId: true, start: true, finish: true, hh: true, hhFromDuration: true } },
      },
    }),
    prisma.milestone.findMany({ where: { projectId: ctx.projectId }, select: { id: true, progress: true } }),
    prisma.timeEntry.findMany({
      where: { projectId: ctx.projectId },
      select: { date: true, plannedHours: true, actualHours: true },
    }),
    prisma.dRIScore.findMany({
      where: { projectId: ctx.projectId, milestoneId: null },
      orderBy: { calculatedAt: "asc" },
      select: { calculatedAt: true, score: true },
    }),
    prisma.document.count({ where: { projectId: ctx.projectId, scheduleTaskId: null } }),
  ]);
  const active = baselines.find((b) => b.active) ?? null;
  const blItem = new Map((active?.items ?? []).map((i) => [i.milestoneId, i]));
  const progressById = new Map(tasks.map((t) => [t.id, t.progress]));

  let estimated = 0;
  const activities: CurveActivity[] = leafRows(ctx).map((r) => {
    const w = weightOf(ctx, r.id);
    if (w.fromDuration) estimated += 1;
    const bl = blItem.get(r.id);
    const cur = ctx.current.get(r.id);
    return {
      id: r.id,
      name: r.name,
      hh: w.hh,
      baseline: bl ? { start: bl.start, finish: bl.finish, hh: Number(bl.hh) } : null,
      current: { start: cur?.start ?? null, finish: cur?.finish ?? null },
      progress: progressById.get(r.id) ?? 0,
      done: r.status === "DONE",
      actualFinish: ctx.actual.get(r.id)?.actualDate ?? null,
      docs: (ctx.docsByTask.get(r.id) ?? []).filter((d) => !d.cancelled).map((d) => ({ hh: d.hh, issuedAt: d.issuedAt, approvedAt: d.approvedAt })),
    };
  });

  const { points, indicators } = buildSCurve({
    activities,
    timeEntries: entries.map((e) => ({ date: e.date, hours: Number(e.actualHours ?? e.plannedHours) })),
    issuedPct: ctx.settings.issuedProgressPct,
    today: new Date(),
    holidays: ctx.settings.holidays,
    dri: dri.map((d) => ({ date: d.calculatedAt, score: d.score })),
  });

  return {
    points,
    indicators,
    baselines: baselines.map((b) => ({
      id: b.id, number: b.number, reason: b.reason, active: b.active, createdAt: b.createdAt,
      createdByName: b.createdByName, items: b.items.length,
    })),
    activeBaseline: active?.number ?? null,
    unlinkedDocs,
    estimatedWeights: estimated,
    issuedPct: ctx.settings.issuedProgressPct,
    hhPerA1: ctx.settings.hhPerA1,
  };
}
