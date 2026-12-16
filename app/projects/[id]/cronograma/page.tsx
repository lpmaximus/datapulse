import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, canManageSchedule, canManageProjects } from "@/lib/authz";
import { isProjectWritable } from "@/lib/tasks";
import { projectVisibility } from "@/lib/visibility";
import { ReadOnlyBanner } from "@/components/task-ui";
import { GanttChart } from "@/components/gantt";
import { GanttDateNav } from "@/components/gantt-date-nav";
import { ScheduleGrid, type ScheduleGridRow, type UnlinkedDoc } from "@/components/schedule-grid";
import {
  activityCrew,
  activityHH,
  loadScheduleContext,
  previewSchedule,
} from "@/lib/server/schedule-service";
import { predecessorText, wbsCodes, wbsOrder } from "@/lib/schedule-grid";
import { depthOf } from "@/lib/tasks";
import { a1Equivalent, type SheetFormat } from "@/lib/documents";

export const dynamic = "force-dynamic";

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

const GANTT_WEEKS = 20;

export default async function SchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ganttFrom?: string }>;
}) {
  const { id } = await params;
  const { ganttFrom } = await searchParams;
  const parsedAnchor = ganttFrom ? new Date(`${ganttFrom}T00:00:00.000Z`) : null;
  const ganttAnchor = parsedAnchor && !Number.isNaN(parsedAnchor.getTime()) ? parsedAnchor : undefined;
  const user = await requireUser(`/projects/${id}/cronograma`);
  const project = await prisma.project.findFirst({
    where: { id, ...projectVisibility(user) },
    select: { id: true, name: true, status: true },
  });
  if (!project) notFound();
  const ctx = await loadScheduleContext(id, user.organizationId);
  if (!ctx) notFound();
  const canEdit = canManageSchedule(user) && isProjectWritable(project.status);

  const preview = previewSchedule(ctx);
  const progress = await prisma.milestone.findMany({
    where: { projectId: id },
    select: { id: true, progress: true, status: true, plannedDate: true },
  });
  const progById = new Map(progress.map((p) => [p.id, p]));
  const codes = wbsCodes(ctx.state.rows);
  const parents = new Set(ctx.state.rows.map((r) => r.parentId).filter(Boolean));

  const rows: ScheduleGridRow[] = wbsOrder(ctx.state.rows).map((r) => {
    const s = preview.result.tasks.get(r.id);
    const crew = activityCrew(ctx, r);
    const docs = ctx.docsByTask.get(r.id) ?? [];
    return {
      id: r.id,
      ref: r.ref,
      wbs: codes.get(r.id) ?? "",
      depth: depthOf(ctx.state.rows, r.id) - 1,
      name: r.name,
      kind: r.kind,
      summary: parents.has(r.id),
      mode: r.mode,
      durationDays: s ? s.durationDays : r.durationDays,
      start: day(s?.start ?? r.start),
      finish: day(s?.finish ?? r.finish),
      currentStart: day(r.start),
      currentFinish: day(r.finish),
      baselineFinish: day(progById.get(r.id)?.plannedDate),
      predecessors: predecessorText(r.id, ctx.state),
      constraint: r.constraint,
      constraintDate: day(r.constraintDate),
      crew: r.crew,
      crewSuggested: crew.suggested ? crew.value : null,
      hh: activityHH(ctx, r),
      hhFromDocs: docs.length > 0,
      durationFromHH: r.durationFromHH,
      totalFloat: s?.totalFloat ?? null,
      critical: s?.critical ?? false,
      progress: progById.get(r.id)?.progress ?? 0,
      status: r.status,
      docs: docs.map((d) => ({
        id: d.id,
        label: `${d.number ? d.number + " — " : ""}${d.name}`,
        a1: d.a1,
        hh: d.hh,
        progress: d.progress,
        status: d.currentStatus,
        productionDue: day(d.productionRevision?.dueAt),
      })),
    };
  });

  const unlinked: UnlinkedDoc[] = canEdit
    ? (
        await prisma.document.findMany({
          where: { projectId: id, scheduleTaskId: null },
          orderBy: [{ number: "asc" }, { name: "asc" }],
          select: { id: true, number: true, name: true, sheetFormat: true, sheetCount: true },
        })
      ).map((d) => ({
        id: d.id,
        label: `${d.number ? d.number + " — " : ""}${d.name}`,
        a1: a1Equivalent(d.sheetFormat as SheetFormat | null, d.sheetCount),
      }))
    : [];

  const pending = preview.changes.length;
  const now = new Date();

  return (
    <div className="space-y-6">
      <section>
        <Link href={`/projects/${id}`} className="text-xs text-ink-faint hover:text-ink-soft">
          ← {project.name}
        </Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Cronograma</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Edite direto na grade, como no Project: duração, início, término, predecessoras pelo código EDT (ex.: 1.5.1.1, 1.5.1.1TI+2, 1.5.2II), pessoas e
          HH. Atividade automática é posicionada pelas predecessoras; manual fica nas datas digitadas. Antes de gravar, o
          sistema mostra o que se move. Calendário e HH por A1:{" "}
          <Link href={`/projects/${id}/prazos`} className="text-accent hover:underline">Prazos e avanço</Link>. Curva S e
          linha de base: <Link href={`/projects/${id}/controle`} className="text-accent hover:underline">Controle de prazos</Link>.
          {canEdit ? (
            <>
              {" "}Importar/exportar XML:{" "}
              <Link href={`/projects/${id}/cronograma/msproject`} className="text-accent hover:underline">MS Project</Link>.
            </>
          ) : null}
        </p>
      </section>
      <ReadOnlyBanner status={project.status} />
      <ScheduleGrid
        projectId={id}
        rows={rows}
        unlinked={unlinked}
        canEdit={canEdit}
        canDeleteAll={canEdit && canManageProjects(user)}
        pendingChanges={pending}
        warnings={preview.warnings}
        projectFinish={day(preview.result.projectFinish)}
        hhPerA1={ctx.settings.hhPerA1}
      />
      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">Gantt</h2>
          <GanttDateNav weeks={GANTT_WEEKS} />
        </div>
        <GanttChart
          id="gantt-cronograma"
          now={now}
          anchor={ganttAnchor}
          weeks={GANTT_WEEKS}
          rows={rows.map((r) => ({
            id: r.id,
            label: `${r.wbs} ${r.name}`,
            start: r.start ? new Date(r.start + "T00:00:00Z") : null,
            end: r.finish ? new Date(r.finish + "T00:00:00Z") : null,
            milestone: r.kind === "MILESTONE" && !r.summary,
            baselineEnd: r.baselineFinish ? new Date(r.baselineFinish + "T00:00:00Z") : null,
            progress: r.progress,
            tone: r.summary ? "bg-navy" : r.critical ? "bg-st-stuck" : "bg-st-working",
            depth: Math.min(r.depth, 3),
          }))}
        />
      </section>
    </div>
  );
}
