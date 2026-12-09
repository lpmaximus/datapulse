import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { prisma } from "@/lib/prisma";
import { Card, SectionTitle, DRIBadge, Empty, Button } from "@/components/ui";
import { HumanSignalForm } from "@/components/human-signal-form";
import { DRITrendChart, type TrendPoint } from "@/components/dri-trend-chart";
import { MilestoneDemands } from "@/components/milestone-demands";
import {
  Avatar,
  DeadlineHistoryList,
  KindMark,
  PriorityCell,
  ProgressBar,
  ReadOnlyBanner,
  TaskStatusCell,
} from "@/components/task-ui";
import { ImpedimentForm, TaskEditForm } from "@/components/task-forms";
import { RequestCreateForm } from "@/components/request-forms";
import { RequestTable } from "@/components/request-table";
import { FormPanel } from "@/components/form-panel";
import { resolveImpediment } from "@/app/actions/tasks";
import { formatCurrency, formatDate, formatDateTime, toNumber } from "@/lib/format";
import { canManageProjects } from "@/lib/authz";
import type { SessionUser } from "@/lib/session";
import { DeleteButton } from "@/components/delete-button";
import { deleteTask } from "@/app/actions/tasks";
import {
  isProjectWritable,
  isTaskOverdue,
  slipDays,
  taskDueDate,
  TASK_KIND_LABEL,
  TASK_STATUS_LABEL,
  isPackageType,
} from "@/lib/tasks";
import { buildChargeMailto } from "@/lib/charge";
import { DocumentStatusChip } from "@/components/document-status";
import { isRequestOpen } from "@/lib/requests";
import type { MilestoneDetailRow, MilestoneRequestRow, UserOption } from "@/types/models";
import { projectVisibility } from "@/lib/visibility";

/**
 * Conteúdo do registro de tarefa/marco. Usado na tela completa
 * (`variant="page"`) e no pop-up da lista (`variant="modal"`).
 */
export async function TaskDetail({
  id,
  taskId,
  user,
  variant = "page",
}: {
  id: string;
  taskId: string;
  user: SessionUser;
  variant?: "page" | "modal";
}) {
  const modal = variant === "modal";

  const task: MilestoneDetailRow | null = await prisma.milestone.findFirst({
    where: { id: taskId, projectId: id, project: projectVisibility(user) },
    include: {
      project: { select: { id: true, name: true, currency: true, status: true } },
      assignee: { select: { id: true, name: true } },
      parent: { select: { id: true, name: true } },
      children: {
        orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }],
        include: {
          assignee: { select: { id: true, name: true } },
          driScores: { orderBy: { calculatedAt: "desc" }, take: 1 },
          _count: {
            select: {
              humanSignals: true,
              systemicSignals: true,
              impediments: { where: { resolvedAt: null } },
              requests: { where: { status: "PENDING" } },
            },
          },
        },
      },
      driScores: { orderBy: { calculatedAt: "asc" }, take: 60 },
      humanSignals: { orderBy: { createdAt: "desc" }, take: 20 },
      systemicSignals: { orderBy: { referenceDate: "desc" }, take: 10 },
      impediments: {
        orderBy: [{ resolvedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
        take: 30,
        select: {
          id: true,
          description: true,
          waitingOn: true,
          createdAt: true,
          resolvedAt: true,
          owner: { select: { id: true, name: true } },
        },
      },
      requests: {
        orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
        include: {
          owner: { select: { id: true, name: true } },
          milestone: { select: { id: true, name: true } },
          documents: { include: { document: { select: { id: true, number: true, name: true } } } },
        },
      },
      deadlineChanges: { orderBy: { createdAt: "desc" }, take: 30 },
    },
  });

  if (!task) return modal ? <Missing /> : notFound();

  const milestoneOptions =
    task.kind === "TASK"
      ? await prisma.milestone.findMany({
          where: { projectId: id, kind: "MILESTONE", parentId: null },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [];

  const isPackage = isPackageType(task.type);
  const packageRevisions = isPackage
    ? await prisma.documentRevision.findMany({
        where: { milestoneId: taskId },
        orderBy: [{ document: { number: "asc" } }, { document: { name: "asc" } }, { sequence: "asc" }],
        select: {
          id: true,
          name: true,
          status: true,
          dueAt: true,
          analysisCode: { select: { tag: true } },
          document: { select: { id: true, number: true, name: true } },
        },
      })
    : [];

  const [requests, candidates]: [MilestoneRequestRow[], UserOption[]] = await Promise.all([
    prisma.signalRequest.findMany({
      where: { milestoneId: taskId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        dueAt: true,
        createdAt: true,
        answeredAt: true,
        assignee: { select: { id: true, name: true, function: { select: { name: true } } } },
      },
    }),
    prisma.user.findMany({
      where: { isActive: true, organizationId: user.organizationId },
      select: { id: true, name: true, email: true, role: true, function: { select: { name: true } } },
      orderBy: { name: "asc" },
    }),
  ]);

  const now = new Date();
  const manage = canManageProjects(user);
  const writable = isProjectWritable(task.project.status);
  const isAssignee = task.assignee?.id === user.id;
  const canEdit = writable && (manage || isAssignee);
  // Executivo não opera; Terceirizado não acessa o sistema — nenhum dos dois
  // pode responder a Camada 2.
  const evaluators = candidates.filter((u) => u.role !== "EXECUTIVE" && u.role !== "EXTERNAL");

  const latest = task.driScores[task.driScores.length - 1];
  const breakdown = (latest?.breakdown ?? {}) as Record<string, unknown>;
  const confidence = typeof breakdown.confidence === "number" ? breakdown.confidence : null;
  const trend: TrendPoint[] = task.driScores.map((s) => ({
    date: formatDate(s.calculatedAt),
    score: Math.round(s.score * 10) / 10,
  }));

  const due = taskDueDate(task);
  const late = isTaskOverdue(task, now);
  const slip = slipDays(task);
  const openImpediments = task.impediments.filter((i) => !i.resolvedAt);
  const isGroup = task.children.length > 0;
  const openTaskRequests = task.requests.filter(isRequestOpen).length;

  // Responsável Terceirizado não acessa o sistema: a cobrança sai por e-mail.
  const assigneeInfo = task.assignee ? candidates.find((u) => u.id === task.assignee!.id) : undefined;
  const externalAssignee = assigneeInfo?.role === "EXTERNAL" ? assigneeInfo : null;
  const chargeHref =
    externalAssignee && writable && user.role !== "EXECUTIVE" && task.status !== "DONE" && task.status !== "CANCELLED"
      ? buildChargeMailto({
          to: externalAssignee.email,
          assigneeName: externalAssignee.name,
          senderName: user.name,
          task: {
            taskName: task.name,
            projectName: task.project.name,
            due,
            statusLabel: TASK_STATUS_LABEL[task.status],
            progress: task.kind === "MILESTONE" ? null : task.progress,
            late,
          },
        })
      : null;

  return (
    <div className="space-y-8">
      <section>
        {!modal ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
          <Link href={`/projects/${id}`} className="hover:text-ink-soft">
            ← {task.project.name}
          </Link>
          {task.parent ? (
            <>
              <span>/</span>
              <Link href={`/projects/${id}/tasks/${task.parent.id}`} className="hover:text-ink-soft">
                {task.parent.name}
              </Link>
            </>
          ) : null}
        </div>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <KindMark kind={task.kind} />
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{task.name}</h1>
            <TaskStatusCell status={task.status} />
            <PriorityCell value={task.criticality} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <DRIBadge score={latest?.score ?? 0} />
            {isPackage ? (
              <a href={`/api/reports/package/${task.id}`} target="_blank" rel="noreferrer">
                <Button variant="outline">Ficha PDF</Button>
              </a>
            ) : null}
            {manage && writable ? (
              <DeleteButton
                action={deleteTask}
                idField="taskId"
                id={task.id}
                confirm={
                  task.children.length > 0
                    ? "Excluir este marco? As tarefas dele ficam sem marco; impedimentos, avaliações e histórico do marco são apagados."
                    : "Excluir esta tarefa? Impedimentos, avaliações e histórico dela são apagados."
                }
                returnTo={modal ? undefined : `/projects/${id}`}
                label="Excluir"
              />
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-sm text-ink-soft">
          {TASK_KIND_LABEL[task.kind]}
          {task.type ? ` · ${task.type}` : ""}
          {confidence != null ? ` · confiança do cálculo ${Math.round(confidence * 100)}%` : ""}
        </p>
      </section>

      <ReadOnlyBanner status={task.project.status} projectId={id} canReactivate={manage} />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs uppercase tracking-wider text-ink-soft">Responsável</p>
          <div className="mt-3 flex items-center gap-2.5">
            <Avatar name={task.assignee?.name} size={32} />
            <span className="text-sm font-medium">{task.assignee?.name ?? "Sem responsável"}</span>
          </div>
          {externalAssignee ? (
            <p className="mt-2 text-xs text-ink-soft">Terceirizado · sem acesso ao sistema</p>
          ) : null}
          {chargeHref ? (
            <a href={chargeHref} className="mt-2 inline-block">
              <Button variant="outline" className="px-2 py-1 text-xs">
                {late ? "Cobrar atraso por e-mail" : "Cobrar por e-mail"}
              </Button>
            </a>
          ) : null}
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wider text-ink-soft">Prazo</p>
          <p className={clsx("mt-2 text-xl font-semibold tabular-nums", late && "text-st-stuck")}>
            {formatDate(task.actualDate ?? due)}
          </p>
          <p className="mt-1 text-xs text-ink-soft">
            {task.actualDate
              ? "Concluída nesta data"
              : `Base ${formatDate(task.plannedDate)}${slip && slip > 0 ? ` · deslize +${slip} dia(s)` : ""}${late ? " · atrasada" : ""}`}
          </p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wider text-ink-soft">Avanço</p>
          <div className="mt-4">
            {task.kind === "MILESTONE" ? (
              <span className="text-sm text-ink-soft">{task.status === "DONE" ? "Marco atingido" : "Marco pendente"}</span>
            ) : (
              <ProgressBar value={task.progress} />
            )}
          </div>
          {task.startDate ? <p className="mt-3 text-xs text-ink-soft">Início {formatDate(task.startDate)}</p> : null}
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wider text-ink-soft">Impacto econômico</p>
          <p className="mt-2 text-xl font-semibold tabular-nums">
            {formatCurrency(toNumber(task.economicImpact), task.project.currency)}
          </p>
          <p className="mt-1 text-xs text-ink-soft">Perda estimada se a tarefa falhar</p>
        </Card>
      </section>

      {canEdit ? (
        <section>
          <SectionTitle hint={manage ? "Gerente edita escopo e linha de base" : "Como responsável, você atualiza status, avanço e previsão"}>
            Atualizar tarefa
          </SectionTitle>
          <Card>
            <TaskEditForm
              fullEdit={manage}
              users={candidates}
              milestoneOptions={milestoneOptions}
              childCount={task.children.length}
              isPackage={isPackage}
              task={{
                id: task.id,
                name: task.name,
                kind: task.kind,
                type: task.type,
                criticality: task.criticality,
                status: task.status,
                progress: task.progress,
                startDate: task.startDate,
                plannedDate: task.plannedDate,
                forecastDate: task.forecastDate,
                actualDate: task.actualDate,
                assigneeId: task.assignee?.id ?? null,
                parentId: task.parentId,
              }}
            />
          </Card>
        </section>
      ) : null}

      {isGroup ? (
        <section>
          <SectionTitle hint={`${task.children.length} tarefa(s) — status e prazo deste marco vêm delas`}>
            Tarefas do marco
          </SectionTitle>
          <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
            <ul className="divide-y divide-line">
              {task.children.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={c.assignee?.name} size={26} />
                    <Link href={`/projects/${id}/tasks/${c.id}`} className="truncate text-sm text-ink hover:text-accent">
                      {c.name}
                    </Link>
                  </div>
                  <div className="flex items-center gap-2">
                    <ProgressBar value={c.progress} />
                    <TaskStatusCell status={c.status} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {isPackage ? (
        <section>
          <SectionTitle hint={`${packageRevisions.length} revisão(ões) — status e prazo deste pacote vêm delas`}>
            Documentos do pacote
          </SectionTitle>
          <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
            {packageRevisions.length === 0 ? (
              <p className="px-4 py-3 text-sm text-ink-faint">
                Nenhum documento neste pacote. Cadastre em Documentos escolhendo este pacote.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {packageRevisions.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                    <Link href={`/documents/${r.document.id}`} className="min-w-0 truncate text-sm text-ink hover:text-accent">
                      {r.document.number ? `${r.document.number} — ` : ""}
                      {r.document.name}
                    </Link>
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-xs font-semibold">
                        {r.name}
                      </span>
                      <DocumentStatusChip status={r.status} />
                      {r.analysisCode ? (
                        <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft">
                          {r.analysisCode.tag}
                        </span>
                      ) : null}
                      {r.dueAt ? <span className="text-xs text-ink-faint">prazo {formatDate(r.dueAt)}</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}

      <section className="space-y-4">
        <SectionTitle hint="Documento de referência, informação complementar — tudo que precisa ser cobrado até concluir">
          Solicitações{openTaskRequests > 0 ? ` (${openTaskRequests} em aberto)` : ""}
        </SectionTitle>
        <RequestTable
          requests={task.requests}
          now={now}
          projectId={id}
          writable={writable}
          manage={manage}
          currentUserId={user.id}
          showLink={false}
          openMode={modal ? "page" : "modal"}
          quickAdd={writable ? { milestoneId: task.id, users: candidates } : undefined}
        />
      </section>

      <section>
        <SectionTitle hint="Reprogramações desta tarefa/marco">Histórico de prazo</SectionTitle>
        <Card>
          <DeadlineHistoryList changes={task.deadlineChanges} />
        </Card>
      </section>

      <section>
        <SectionTitle hint={`${openImpediments.length} aberto(s)`}>Impedimentos</SectionTitle>
        <Card className="space-y-5">
          {task.impediments.length === 0 ? (
            <Empty>Nenhum impedimento registrado.</Empty>
          ) : (
            <ul className="divide-y divide-line rounded-md border border-line">
              {task.impediments.map((imp) => (
                <li key={imp.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className={clsx("text-sm", imp.resolvedAt ? "text-ink-faint line-through" : "font-medium text-ink")}>
                      {imp.description}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-faint">
                      {[
                        imp.waitingOn ? `depende de ${imp.waitingOn}` : null,
                        imp.owner ? `destrava: ${imp.owner.name}` : null,
                        `aberto em ${formatDate(imp.createdAt)}`,
                        imp.resolvedAt ? `resolvido em ${formatDate(imp.resolvedAt)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {!imp.resolvedAt && canEdit ? (
                    <form action={resolveImpediment}>
                      <input type="hidden" name="impedimentId" value={imp.id} />
                      <Button type="submit" variant="outline" className="px-2.5 py-1 text-xs">
                        Marcar resolvido
                      </Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canEdit ? (
            <div className="border-t border-line pt-5">
              <ImpedimentForm taskId={task.id} users={candidates} />
            </div>
          ) : null}
        </Card>
      </section>

      {manage ? (
        <section>
          <SectionTitle hint={`${requests.length} convocação(ões)`}>Demandas de avaliação</SectionTitle>
          <Card>
            <MilestoneDemands milestoneId={task.id} requests={requests} candidates={evaluators} readOnly={!writable} />
          </Card>
        </section>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle hint="Camada 2">Registrar avaliação</SectionTitle>
          <Card>
            {writable ? (
              <HumanSignalForm milestoneId={task.id} />
            ) : (
              <p className="text-sm text-ink-soft">Projeto somente leitura — avaliações encerradas.</p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <div>
            <SectionTitle>Tendência da tarefa</SectionTitle>
            <Card>
              <DRITrendChart data={trend} />
            </Card>
          </div>

          <div>
            <SectionTitle hint={`${task.humanSignals.length} registro(s)`}>Sinais humanos recentes</SectionTitle>
            {task.humanSignals.length === 0 ? (
              <Empty>Nenhuma avaliação ainda.</Empty>
            ) : (
              <ul className="space-y-2">
                {task.humanSignals.map((s) => (
                  <li key={s.id}>
                    <Card className="p-4">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-medium">
                          {s.failureProbability}% de falha · confiança {s.planConfidence}/5
                        </span>
                        <span className="text-xs text-ink-soft">{formatDateTime(s.createdAt)}</span>
                      </div>
                      {s.perceivedBottleneck ? (
                        <p className="mt-2 text-sm text-ink">&ldquo;{s.perceivedBottleneck}&rdquo;</p>
                      ) : null}
                      <p className="mt-2 text-xs text-ink-soft">
                        {s.respondentRole ?? "Papel não informado"}
                        {s.blockedDecision ? " · decisão travada" : ""}
                      </p>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <SectionTitle hint="Camada 1">Sinais sistêmicos recentes</SectionTitle>
            {task.systemicSignals.length === 0 ? (
              <Empty>Nenhum dado importado para esta tarefa.</Empty>
            ) : (
              <ul className="space-y-2">
                {task.systemicSignals.map((s) => (
                  <li key={s.id}>
                    <Card className="p-4 text-sm">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-medium">
                          {s.delayDays != null
                            ? `${s.delayDays > 0 ? "+" : ""}${s.delayDays} dia(s)`
                            : "Sem atraso apurado"}
                        </span>
                        <span className="text-xs text-ink-soft">
                          {s.source} · {formatDate(s.referenceDate)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink-soft">
                        Custo previsto {formatCurrency(toNumber(s.plannedCost), task.project.currency)} ·
                        realizado {formatCurrency(toNumber(s.actualCost), task.project.currency)}
                      </p>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function Missing() {
  return <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-faint">Registro não encontrado.</p>;
}
