import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canManageProjects } from "@/lib/authz";
import type { SessionUser } from "@/lib/session";
import { DeleteButton } from "@/components/delete-button";
import { deleteDocument } from "@/app/actions/documents";
import { isProjectWritable } from "@/lib/tasks";
import { DeadlineHistoryList, ReadOnlyBanner } from "@/components/task-ui";
import { Card, SectionTitle, Chip, Button, Field, inputClass } from "@/components/ui";
import { DocumentPassages } from "@/components/document-passages";
import { updateDocumentMetadata } from "@/app/actions/documents";
import { DocumentTimeline } from "@/components/document-timeline";
import { IssuerAssignForm, type IssuerOption } from "@/components/issuer-assign-form";
import { RevisionList } from "@/components/revision-list";
import {
  ProductionProgressBar,
  ProductionProgressForm,
  ProductionProgressHistory,
  type ProgressLogRow,
} from "@/components/production-progress";
import {
  SubmitRevisionForm,
  AnalysisForm,
  NewRevisionForm,
  DeliverRevisionForm,
  RevisionRescheduleForm,
} from "@/components/revision-actions";
import {
  applicableCodes,
  buildPassages,
  daysInReview,
  effectiveProgress,
  isActionAllowed,
  isInProduction,
  isRevisionOpen,
  requiresNewRevision,
  summarizeCycles,
  SHEET_FORMATS,
  SHEET_FORMAT_A1,
  a1Equivalent,
  formatA1,
  type AnalysisCodeLike,
  type DocumentStatus,
  primaryDocumentCode,
} from "@/lib/documents";
import { formatDate } from "@/lib/format";
import { clientReviewDue, reissueDue, rulesOf } from "@/lib/deadline-settings";
import { loadDeadlineSettings } from "@/lib/server/deadline-settings";
import { currentAnalystId } from "@/lib/delegation";
import { canAttachRevisionFile, canRemoveRevisionFile, type RevisionFileRole } from "@/lib/revision-files";
import { RevisionFileControl } from "@/components/revision-file-control";
import {
  blockersForRelease,
  blockersForVerification,
  summarizeMarkups,
  type MarkupColor,
  type MarkupOrigin,
  type MarkupStatus,
} from "@/lib/markups";
import type { FileState } from "@/components/revision-list";
import {
  RequestDelegationForm,
  RespondDelegationForm,
  WithdrawDelegationForm,
} from "@/components/delegation-forms";
import { IssueDateForm } from "@/components/issue-date-form";
import { loadPackageOptions } from "@/lib/server/package-options";
import type {
  DeadlineChangeRow,
  DocumentDetailRow,
  DocumentTransitionRow,
  UserOption,
} from "@/types/models";
import { canSeeProject } from "@/lib/server/project-access";
import {
  applicableIssueTypes,
  checklistFor,
  issueTypeLabel,
  nextRevisionModes,
  phaseOfName,
  readyForClient,
  STAGE_LABEL,
  suggestRevision,
  type InternalStage,
} from "@/lib/revision-lifecycle";
import { StartSelfReviewForm, SendToVerificationForm, VerifierOpinionForm, WaiveCycleForm } from "@/components/internal-review";
import { OriginBreakdown } from "@/components/origin-breakdown";

const REVISION_SELECT = {
  id: true,
  name: true,
  sequence: true,
  status: true,
  round: true,
  inReviewSince: true,
  issuedAt: true,
  dueAt: true,
  analyzedAt: true,
  externalUrl: true,
  notes: true,
  issueTypeCode: true,
  issueTypeName: true,
  specialist: { select: { id: true, name: true } },
  analysisCode: { select: { id: true, tag: true, name: true } },
  milestone: { select: { id: true, name: true, parent: { select: { name: true } } } },
  _count: { select: { transitions: true } },
  productionProgress: true,
  progressUpdatedAt: true,
  files: {
    where: { revisionRole: { not: null } },
    select: { id: true, fileName: true, sizeBytes: true, revisionRole: true, revisionRound: true },
  },
  markups: { select: { status: true, color: true, origin: true } },
  internalReview: true,
  internalStage: true,
  internalRound: true,
  fileVersion: true,
  verifierId: true,
  verifierName: true,
  selfReviewedById: true,
  selfReviewedByName: true,
  selfReviewedAt: true,
  selfReviewFileId: true,
  verifiedAt: true,
  directIssue: true,
  issueType: { select: { closesDocument: true } },
} as const;

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-ink-faint">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/**
 * Conteúdo do registro de documento — tela completa (`variant="page"`) ou
 * pop-up da lista (`variant="modal"`).
 */
export async function DocumentDetail({
  id,
  user,
  variant = "page",
  error,
}: {
  id: string;
  user: SessionUser;
  variant?: "page" | "modal";
  /** Mensagem vinda de uma ação que redirecionou para cá (?error=). */
  error?: string;
}) {
  const modal = variant === "modal";

  const doc: DocumentDetailRow | null = await prisma.document.findUnique({
    where: { id },
    select: {
      id: true,
      number: true,
      clientNumber: true,
      name: true,
      type: true,
      sheetFormat: true,
      sheetCount: true,
      notes: true,
      createdAt: true,
      project: { select: { id: true, name: true, status: true, organizationId: true, clientId: true } },
      discipline: { select: { id: true, tag: true, name: true } },
      designFirm: { select: { id: true, name: true } },
      responsible: { select: { id: true, name: true } },
      disciplineId: true,
      designFirmId: true,
      responsibleId: true,
      revisions: { orderBy: { sequence: "desc" }, select: REVISION_SELECT },
    },
  });

  // Documento não tem organizationId próprio — herda via projeto. Sem essa
  // checagem, o id de um documento de outra organização (adivinhado ou visto
  // em outro contexto) abriria a página normalmente.
  if (!doc || doc.project.organizationId !== user.organizationId || !(await canSeeProject(user, doc.project.id))) {
    return modal ? <Missing /> : notFound();
  }

  // Rastreamento consolidado: todos os eventos de todas as revisões.
  const transitions: DocumentTransitionRow[] = await prisma.documentTransition.findMany({
    where: { revision: { documentId: id } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      action: true,
      fromStatus: true,
      toStatus: true,
      analysisCodeTag: true,
      round: true,
      actorName: true,
      assignedToName: true,
      comment: true,
      dueAt: true,
      daysInPreviousStage: true,
      createdAt: true,
      revision: { select: { id: true, name: true, milestoneId: true } },
    },
  });

  // Reprogramações de prazo da revisão vigente (mais recente primeiro).
  const currentRevisionId = doc.revisions[0]?.id ?? null;
  const deadlineChanges: DeadlineChangeRow[] = currentRevisionId
    ? await prisma.deadlineChange.findMany({
        where: { revisionId: currentRevisionId },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, fromDate: true, toDate: true, reason: true, createdAt: true },
      })
    : [];

  const packages = await loadPackageOptions(user.organizationId, doc.project.id);
  const deadlineRules = rulesOf(await loadDeadlineSettings(user.organizationId, doc.project.id));

  // Avanço da produção: histórico da revisão vigente enquanto ela é elaborada.
  const inProduction = doc.revisions[0] ? isInProduction(doc.revisions[0]) : false;
  const progressLogs: ProgressLogRow[] =
    currentRevisionId && inProduction
      ? await prisma.revisionProgressLog.findMany({
          where: { revisionId: currentRevisionId },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            id: true,
            fromProgress: true,
            toProgress: true,
            note: true,
            actorName: true,
            createdAt: true,
          },
        })
      : [];

  // Correções da data de envio (todas as revisões do documento).
  const issueDateLogs = canManageProjects(user)
    ? await prisma.issueDateChange.findMany({
        where: { revision: { documentId: id } },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          field: true,
          fromDate: true,
          toDate: true,
          reason: true,
          changedByName: true,
          createdAt: true,
        },
      })
    : [];

  const [specialists, codes]: [UserOption[], AnalysisCodeLike[]] = await Promise.all([
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMIN", "MANAGER", "SPECIALIST"] },
        organizationId: user.organizationId,
      },
      select: { id: true, name: true, email: true, role: true, function: { select: { name: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.analysisCode.findMany({
      where: { isActive: true, organizationId: user.organizationId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, tag: true, name: true, effect: true },
    }),
  ]);

  // Cadastros para o formulário de edição dos dados — só para quem pode editar.
  const canEditData = canManageProjects(user) && isProjectWritable(doc.project.status);
  const [disciplines, firms, allUsers] = canEditData
    ? await Promise.all([
        prisma.discipline.findMany({
          where: { isActive: true, organizationId: user.organizationId },
          orderBy: { tag: "asc" },
          select: { id: true, tag: true, name: true },
        }),
        prisma.empresa.findMany({
          where: { isActive: true, organizationId: user.organizationId },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        }),
        prisma.user.findMany({
          where: { isActive: true, organizationId: user.organizationId },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        }),
      ])
    : [[], [], []];

  const now = new Date();
  const passages = buildPassages(transitions, now);
  const cycles = summarizeCycles(transitions);
  const current = doc.revisions[0] ?? null;
  const approved = doc.revisions.find((r) => r.status === "APPROVED") ?? null;

  // Retrabalho = revisões que voltaram comentadas ou reprovadas. Como cada
  // trâmite é uma revisão nova, contar revisões devolvidas é o indicador
  // direto de quantas idas e vindas o documento exigiu.
  const rework = doc.revisions.filter((r) =>
    requiresNewRevision(r.status as DocumentStatus),
  ).length;

  const openRevision = current && isRevisionOpen(current.status as DocumentStatus);

  // Projeto pausado/encerrado: o trâmite fica como histórico, sem novas ações.
  const writable = isProjectWritable(doc.project.status);

  const canAnalyze =
    writable &&
    current != null &&
    current.status === "IN_REVIEW" &&
    (canManageProjects(user) ||
      (current.specialist ? current.specialist.id === user.id : doc.responsibleId === user.id));

  // Avanço: informado pelo projetista do documento ou pelo gerente; visível a
  // todos que enxergam o documento (inclusive Executivo, só leitura).
  const canUpdateProgress =
    writable &&
    inProduction &&
    user.role !== "EXECUTIVE" &&
    (canManageProjects(user) || doc.responsibleId === user.id);

  const canSubmit =
    writable &&
    current != null &&
    isActionAllowed(current.status, "SUBMITTED") &&
    !current.directIssue &&
    readyForClient({
      status: current.status,
      internalReview: current.internalReview ?? false,
      internalStage: (current.internalStage ?? null) as InternalStage | null,
    }) &&
    (canManageProjects(user) || doc.responsibleId === user.id);

  // Tipos de emissão do cliente do projeto que valem para esta revisão
  // (fase lida do nome, tipo do documento). Lista vazia = escolha não exigida.
  // Emissão final direta pendente de entrega (após a aprovação do cliente).
  const deliverRev =
    current && current.directIssue && current.status === "DRAFT" && writable && user.role !== "EXECUTIVE" ? current : null;
  const canDeliver = deliverRev != null && (canManageProjects(user) || doc.responsibleId === user.id);
  const issueTypeOptions =
    (canSubmit || canDeliver) && current && doc.project.clientId
      ? applicableIssueTypes(
          await prisma.issueType.findMany({
            where: { clientId: doc.project.clientId, isActive: true },
            orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
            select: { id: true, code: true, description: true, closesDocument: true, phases: true, documentTypes: true, isActive: true },
          }),
          phaseOfName(current.name),
          doc.type,
        ).map((t) => ({ id: t.id, label: issueTypeLabel(t), closesDocument: t.closesDocument }))
      : [];

  // Projetista: designado pelo gerente ou repassado por quem está com ele.
  // Só enquanto o trabalho está com o emissor (em produção ou devolvido).
  const withIssuer = current == null || ["DRAFT", "COMMENTED", "REJECTED"].includes(current.status);
  const canAssignIssuer =
    writable &&
    withIssuer &&
    user.role !== "EXECUTIVE" &&
    (canManageProjects(user) || doc.responsibleId === user.id);
  const issuerCandidates: IssuerOption[] = canAssignIssuer
    ? await prisma.user.findMany({
        where: { isActive: true, organizationId: user.organizationId, role: { not: "EXECUTIVE" } },
        orderBy: { name: "asc" },
        select: { id: true, name: true, role: true, function: { select: { name: true } } },
      })
    : [];

  // Delegação da análise: um pedido pendente por revisão em análise.
  const pendingDelegation =
    current && current.status === "IN_REVIEW"
      ? await prisma.analysisDelegation.findFirst({
          where: { revisionId: current.id, status: "PENDING" },
          select: {
            id: true,
            fromUserId: true,
            toUserId: true,
            note: true,
            createdAt: true,
            from: { select: { name: true } },
            to: { select: { name: true } },
          },
        })
      : null;
  const analystId = current
    ? currentAnalystId({
        specialistId: current.specialist?.id ?? null,
        responsibleId: doc.responsibleId,
      })
    : null;
  const canRequestDelegation =
    writable &&
    current != null &&
    current.status === "IN_REVIEW" &&
    pendingDelegation == null &&
    analystId === user.id &&
    user.role !== "EXECUTIVE";
  // PDFs das revisões: o que existe e o que este usuário pode fazer com eles.
  const fileState = (
    r: (typeof doc.revisions)[number],
    role: RevisionFileRole,
    round: number,
    actionsAllowed = true,
  ): FileState => {
    const f = r.files?.find((x) => x.revisionRole === role && x.revisionRound === round) ?? null;
    const ctx = {
      role,
      status: r.status,
      internalStage: r.internalStage ?? null,
      isManager: canManageProjects(user),
      isResponsible: doc.responsibleId === user.id,
      isAnalyst:
        currentAnalystId({ specialistId: r.specialist?.id ?? null, responsibleId: doc.responsibleId }) === user.id,
    };
    const may = actionsAllowed && writable && user.role !== "EXECUTIVE";
    return {
      file: f ? { id: f.id, fileName: f.fileName, sizeBytes: f.sizeBytes } : null,
      canAttach: may && canAttachRevisionFile({ ...ctx, hasExisting: f != null }).ok,
      canRemove: may && f != null && canRemoveRevisionFile(ctx).ok,
    };
  };
  const issueFiles: Record<string, FileState> = Object.fromEntries(
    doc.revisions.map((r) => [
      r.id,
      {
        ...fileState(r, "ISSUE", r.fileVersion ?? 0),
        version: (r.fileVersion ?? 0) + 1,
        markups: summarizeMarkups((r.markups ?? []) as { status: MarkupStatus; color: MarkupColor; origin: MarkupOrigin }[]),
      },
    ]),
  );
  const originalFiles: Record<string, FileState> = Object.fromEntries(
    doc.revisions.map((r) => [r.id, fileState(r, "ORIGINAL", 0)]),
  );
  const currentIssue = current ? issueFiles[current.id]?.file ?? null : null;
  // Comentado na tabela de passagens: anexar depois do parecer (esqueceu),
  // só na última passagem da revisão; durante a análise fica no "Registrar parecer".
  const commentedFiles: Record<string, FileState> = {};
  for (const p of passages) {
    const r = doc.revisions.find((x) => x.id === p.revisionId);
    if (r) commentedFiles[`${p.revisionId}:${p.round}`] = fileState(r, "COMMENTED", p.round, p.outcome != null && p.round === r.round);
  }
  const currentCommented = current && current.status === "IN_REVIEW" ? fileState(current, "COMMENTED", Math.max(1, current.round)) : null;

  // Ciclo interno da revisão vigente (autorrevisão → verificação → pronta).
  const cycleRev =
    current && current.internalReview && current.status === "DRAFT" ? current : null;
  const allMarkups = doc.revisions.flatMap((r) =>
    (r.markups ?? []).map((m) => ({
      color: m.color as MarkupColor,
      status: m.status as MarkupStatus,
      origin: (m.origin ?? "CLIENT") as MarkupOrigin,
      revisionId: r.id,
    })),
  );
  const cycleStage = (cycleRev?.internalStage ?? null) as InternalStage | null;
  const isP1 = canManageProjects(user) || doc.responsibleId === user.id;
  const verificationBlockers = cycleRev ? blockersForVerification(allMarkups, cycleRev.id).length : 0;
  const releaseBlockers = cycleRev ? blockersForRelease(allMarkups, cycleRev.id).length : 0;
  const checklistItems =
    cycleRev && cycleStage === "SELF_REVIEW"
      ? checklistFor(
          await prisma.checklistTemplate.findMany({
            where: { organizationId: user.organizationId },
            select: { documentType: true, items: true },
          }),
          doc.type,
        )
      : [];
  const verifierOptions = specialists
    .filter((u) => u.id !== doc.responsibleId && u.id !== user.id)
    .map((u) => ({ id: u.id, name: u.name }));
  const cycleFile = cycleRev ? issueFiles[cycleRev.id]?.file ?? null : null;
  const canVerify =
    cycleRev != null &&
    cycleStage === "VERIFICATION" &&
    writable &&
    user.role !== "EXECUTIVE" &&
    (cycleRev.verifierId === user.id || canManageProjects(user)) &&
    user.id !== doc.responsibleId &&
    user.id !== cycleRev.selfReviewedById;

  const delegationCandidates = specialists.filter(
    (u) => u.id !== user.id && u.id !== (current?.specialist?.id ?? null),
  );

  return (
    <div className="space-y-8">
      <section>
        {!modal ? (
          <Link
            href={`/projects/${doc.project.id}/documents`}
            className="text-xs text-ink-faint hover:text-ink-soft"
          >
            ← Documentos de {doc.project.name}
          </Link>
        ) : (
          <p className="text-xs text-ink-faint">{doc.project.name}</p>
        )}

        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">
            {primaryDocumentCode(doc) ? (
              <span className="text-ink-faint">{primaryDocumentCode(doc)} · </span>
            ) : null}
            {doc.name}
          </h1>
          {canEditData ? (
            <DeleteButton
              action={deleteDocument}
              idField="documentId"
              id={doc.id}
              confirm={`Excluir este documento? ${doc.revisions.length} revisão(ões), as passagens e todo o histórico são apagados.`}
              returnTo={modal ? undefined : `/projects/${doc.project.id}/documents`}
            />
          ) : null}
        </div>

        {doc.clientNumber || doc.number ? (
          <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-ink-faint">
            <span>Nº do cliente: <span className="text-ink-soft">{doc.clientNumber ?? "—"}</span></span>
            <span>Nº da projetista: <span className="text-ink-soft">{doc.number ?? "—"}</span></span>
          </p>
        ) : null}

        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
          {doc.discipline ? (
            <span>
              {doc.discipline.tag} — {doc.discipline.name}
            </span>
          ) : null}
          {doc.type ? <span>· {doc.type}</span> : null}
          {doc.sheetFormat ? (
            <span>
              · formato {doc.sheetFormat}
              {doc.sheetCount > 1 ? ` × ${doc.sheetCount} folhas` : ""} (
              {formatA1(a1Equivalent(doc.sheetFormat, doc.sheetCount) ?? 0)} A1 eq.)
            </span>
          ) : null}
          {doc.designFirm ? <span>· empresa {doc.designFirm.name}</span> : null}
          {doc.responsible ? (
            <span>· projetista {doc.responsible.name}</span>
          ) : (
            <span className="text-ink-faint">· sem projetista designado</span>
          )}
        </p>
      </section>

      <ReadOnlyBanner status={doc.project.status} />
      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">{error}</p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-5">
        <Card>
          <Metric label="Passagens" value={String(passages.length)} />
        </Card>
        <Card>
          <Metric label="Revisões" value={String(doc.revisions.length)} />
        </Card>
        <Card>
          <Metric label="Devolvidas" value={String(rework)} />
        </Card>
        <Card>
          <Metric label="Dias em análise" value={String(daysInReview(passages))} />
        </Card>
        <Card>
          <Metric
            label="Aprovação final"
            value={approved?.analyzedAt ? formatDate(approved.analyzedAt) : "—"}
          />
        </Card>
      </section>

      {summarizeMarkups(allMarkups).total > 0 ? (
        <Card>
          <OriginBreakdown byOrigin={summarizeMarkups(allMarkups).byOrigin} />
        </Card>
      ) : null}

      {rework >= 2 ? (
        <p className="rounded-md border border-orange-200 bg-orange-50 px-4 py-2 text-sm text-orange-800">
          Este documento já voltou {rework} vezes para a empresa. Retrabalho
          repetido costuma anteceder o atraso formal da tarefa — vale investigar
          o que não está sendo resolvido de uma revisão para a outra.
        </p>
      ) : null}

      <section>
        <SectionTitle hint="Cada ida para análise e a volta, da primeira à aprovação">
          Passagens pelo sistema
        </SectionTitle>
        <Card>
          <DocumentPassages
            passages={passages}
            projectId={doc.project.id}
            commentedFiles={commentedFiles}
            currentStatus={(current?.status as DocumentStatus | undefined) ?? null}
            now={now}
          />
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <div>
            <SectionTitle hint={`${doc.revisions.length} revisão(ões)`}>
              Revisões
            </SectionTitle>
            <Card>
              <RevisionList
                revisions={doc.revisions}
                projectId={doc.project.id}
                issueFiles={issueFiles}
                originalFiles={originalFiles}
              />
            </Card>
          </div>

          <div>
            <SectionTitle hint={`${transitions.length} evento(s)`}>
              Rastreamento — da criação ao encerramento
            </SectionTitle>
            <Card>
              <DocumentTimeline transitions={transitions} />
            </Card>
          </div>
        </div>

        <div className="space-y-6">
          {cycleRev ? (
            <div>
              <SectionTitle hint={`revisão ${cycleRev.name} · ${STAGE_LABEL[cycleStage ?? "PRODUCTION"]}`}>
                Ciclo interno
              </SectionTitle>
              <Card className="space-y-3">
                <ol className="flex flex-wrap gap-1.5 text-[11px]">
                  {(["PRODUCTION", "SELF_REVIEW", "VERIFICATION", "VERIFIED"] as const).map((st, i, all) => {
                    const at = all.indexOf((cycleStage ?? "PRODUCTION") as (typeof all)[number]);
                    return (
                      <li
                        key={st}
                        className={
                          i === at
                            ? "rounded bg-accent px-2 py-0.5 font-medium text-white"
                            : i < at
                              ? "rounded bg-green-50 px-2 py-0.5 text-green-700"
                              : "rounded bg-canvas px-2 py-0.5 text-ink-faint"
                        }
                      >
                        {i + 1}. {STAGE_LABEL[st].split(" — ")[0]}
                      </li>
                    );
                  })}
                </ol>
                {(cycleRev.internalRound ?? 0) > 0 ? (
                  <p className="text-xs text-ink-faint">
                    {cycleRev.internalRound} passagem(ns) pela verificação
                    {cycleRev.verifierName ? ` · verificador ${cycleRev.verifierName}` : ""}
                  </p>
                ) : null}
                {cycleFile ? (
                  <a
                    href={`/projects/${doc.project.id}/files/${cycleFile.id}`}
                    className="flex items-center justify-between rounded-md border border-line bg-canvas px-3 py-2 text-sm font-medium text-ink hover:bg-accent-subtle"
                  >
                    {cycleStage === "SELF_REVIEW"
                      ? "Autorrevisar no PDF"
                      : cycleStage === "VERIFICATION"
                        ? "Verificar no PDF"
                        : "Abrir o PDF da revisão"}
                    <span className="text-xs font-normal text-ink-soft">
                      versão {(cycleRev.fileVersion ?? 0) + 1}
                    </span>
                  </a>
                ) : null}

                {!cycleStage ? (
                  isP1 && writable ? (
                    <>
                      <p className="text-sm text-ink-soft">
                        Quando terminar a elaboração, anexe o PDF e inicie a autorrevisão: confira o documento contra o checklist e
                        marque por cores o que precisa corrigir.
                      </p>
                      <StartSelfReviewForm revisionId={cycleRev.id} hasFile={cycleFile != null} />
                    </>
                  ) : (
                    <p className="text-sm text-ink-soft">Em elaboração pelo projetista.</p>
                  )
                ) : null}

                {cycleStage === "SELF_REVIEW" ? (
                  isP1 && writable && user.role !== "EXECUTIVE" ? (
                    <SendToVerificationForm
                      revisionId={cycleRev.id}
                      checklist={checklistItems}
                      verifiers={verifierOptions}
                      blockers={verificationBlockers}
                      needsNewFile={
                        (cycleRev.internalRound ?? 0) > 0 && cycleFile != null && cycleRev.selfReviewFileId === cycleFile.id
                      }
                    />
                  ) : (
                    <p className="text-sm text-ink-soft">Em autorrevisão pelo projetista.</p>
                  )
                ) : null}

                {cycleStage === "VERIFICATION" ? (
                  canVerify ? (
                    <VerifierOpinionForm revisionId={cycleRev.id} blockers={releaseBlockers} />
                  ) : (
                    <p className="text-sm text-ink-soft">
                      Com {cycleRev.verifierName ?? "o verificador"} para a verificação independente.
                    </p>
                  )
                ) : null}

                {canManageProjects(user) && writable && user.role !== "EXECUTIVE" && cycleStage !== "VERIFIED" ? (
                  <WaiveCycleForm revisionId={cycleRev.id} />
                ) : null}

                {cycleStage === "VERIFIED" ? (
                  <p className="text-sm text-green-700">
                    Verificada{cycleRev.verifierName ? ` por ${cycleRev.verifierName}` : ""}
                    {cycleRev.verifiedAt ? ` em ${formatDate(cycleRev.verifiedAt)}` : ""}. Pronta para enviar ao cliente (abaixo).
                  </p>
                ) : null}
              </Card>
            </div>
          ) : null}

          {deliverRev ? (
            <div>
              <SectionTitle hint={`revisão ${deliverRev.name} · sem verificação e sem trava`}>
                Emissão final ao cliente
              </SectionTitle>
              <Card className="space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-ink-soft">PDF da emissão</p>
                  <RevisionFileControl
                    projectId={doc.project.id}
                    revisionId={deliverRev.id}
                    role="ISSUE"
                    file={issueFiles[deliverRev.id]?.file ?? null}
                    canAttach={canDeliver && (issueFiles[deliverRev.id]?.canAttach ?? false)}
                    canRemove={canDeliver && (issueFiles[deliverRev.id]?.canRemove ?? false)}
                  />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-ink-soft">Arquivo original (DWG ou outro)</p>
                  <RevisionFileControl
                    projectId={doc.project.id}
                    revisionId={deliverRev.id}
                    role="ORIGINAL"
                    file={originalFiles[deliverRev.id]?.file ?? null}
                    canAttach={canDeliver && (originalFiles[deliverRev.id]?.canAttach ?? false)}
                    canRemove={canDeliver && (originalFiles[deliverRev.id]?.canRemove ?? false)}
                  />
                </div>
                {canDeliver ? (
                  <DeliverRevisionForm
                    revisionId={deliverRev.id}
                    issueTypes={issueTypeOptions}
                    ready={issueFiles[deliverRev.id]?.file != null && originalFiles[deliverRev.id]?.file != null}
                  />
                ) : (
                  <p className="text-sm text-ink-soft">Aguardando o projetista entregar a emissão final.</p>
                )}
              </Card>
            </div>
          ) : null}

          {canAnalyze && current ? (
            <div>
              <SectionTitle hint={`revisão ${current.name}`}>
                Registrar parecer
              </SectionTitle>
              <Card className="space-y-4">
                {currentIssue ? (
                  <a
                    href={`/projects/${doc.project.id}/files/${currentIssue.id}`}
                    className="flex items-center justify-between rounded-md border border-red-200 bg-red-50/50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
                  >
                    Marcar no PDF da revisão
                    <span className="text-xs font-normal text-red-600">
                      {issueFiles[current.id].markups?.total ?? 0} pendência(s)
                    </span>
                  </a>
                ) : null}
                {currentCommented ? (
                  <div className="rounded-md border border-line bg-canvas px-3 py-2">
                    <p className="mb-1 text-xs font-medium text-ink-soft">PDF comentado (opcional)</p>
                    <RevisionFileControl
                      projectId={doc.project.id}
                      revisionId={current.id}
                      role="COMMENTED"
                      file={currentCommented.file}
                      canAttach={currentCommented.canAttach}
                      canRemove={currentCommented.canRemove}
                    />
                  </div>
                ) : null}
                <AnalysisForm
                  revisionId={current.id}
                  codes={applicableCodes(current.status, codes)}
                />
              </Card>
            </div>
          ) : null}

          {pendingDelegation && current ? (
            <div>
              <SectionTitle hint={`revisão ${current.name}`}>Delegação da análise</SectionTitle>
              <Card className="space-y-3">
                <p className="text-sm text-ink">
                  <span className="font-medium">{pendingDelegation.from.name}</span> pediu que{" "}
                  <span className="font-medium">{pendingDelegation.to.name}</span> assuma a
                  análise, em {formatDate(pendingDelegation.createdAt)}. Aguardando a resposta.
                </p>
                {pendingDelegation.note ? (
                  <p className="rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink-soft">
                    {pendingDelegation.note}
                  </p>
                ) : null}
                {writable && pendingDelegation.toUserId === user.id ? (
                  <RespondDelegationForm delegationId={pendingDelegation.id} />
                ) : null}
                {writable && pendingDelegation.fromUserId === user.id ? (
                  <WithdrawDelegationForm delegationId={pendingDelegation.id} />
                ) : null}
              </Card>
            </div>
          ) : null}

          {canRequestDelegation && current ? (
            <div>
              <SectionTitle hint={`revisão ${current.name}`}>Delegar a análise</SectionTitle>
              <Card>
                <RequestDelegationForm
                  revisionId={current.id}
                  candidates={delegationCandidates}
                />
              </Card>
            </div>
          ) : null}

          {current && inProduction ? (
            <div>
              <SectionTitle
                hint={doc.responsible ? `revisão ${current.name} · ${doc.responsible.name}` : `revisão ${current.name}`}
              >
                Avanço da produção
              </SectionTitle>
              <Card className="space-y-4">
                <ProductionProgressBar
                  progress={effectiveProgress(current)}
                  updatedAt={current.progressUpdatedAt ?? null}
                  now={now}
                />
                {canUpdateProgress ? (
                  <div className="border-t border-line pt-3">
                    <ProductionProgressForm
                      revisionId={current.id}
                      current={effectiveProgress(current)}
                    />
                  </div>
                ) : null}
                {progressLogs.length > 0 ? (
                  <div className="border-t border-line pt-3">
                    <p className="mb-1.5 text-xs uppercase tracking-wider text-ink-faint">Atualizações</p>
                    <ProductionProgressHistory logs={progressLogs} />
                  </div>
                ) : null}
              </Card>
            </div>
          ) : null}

          {canEditData ? (
            <div>
              <SectionTitle hint="o envio alimenta o BM; o retorno, os dias em análise">
                Datas do trâmite
              </SectionTitle>
              <Card>
                <IssueDateForm
                  disabled={!writable}
                  revisions={doc.revisions.map((r) => ({
                    id: r.id,
                    name: r.name,
                    issuedAt: r.issuedAt ? r.issuedAt.toISOString() : null,
                    analyzedAt: r.analyzedAt ? r.analyzedAt.toISOString() : null,
                  }))}
                  logs={issueDateLogs.map((l) => ({
                    id: l.id,
                    field: l.field,
                    fromDate: l.fromDate ? l.fromDate.toISOString() : null,
                    toDate: l.toDate.toISOString(),
                    reason: l.reason,
                    changedByName: l.changedByName,
                    createdAt: l.createdAt.toISOString(),
                  }))}
                />
              </Card>
            </div>
          ) : null}

          {current ? (
            <div>
              <SectionTitle hint={`revisão ${current.name}`}>
                {current.status === "IN_REVIEW"
                  ? "Prazo da análise"
                  : current.status === "DRAFT" && !current.milestone
                    ? "Prazo de produção"
                    : "Prazo"}
              </SectionTitle>
              <Card className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xl font-semibold tabular-nums">
                    {current.dueAt ? formatDate(current.dueAt) : "sem prazo"}
                  </span>
                  {canEditData && (current.status === "DRAFT" || current.status === "IN_REVIEW") ? (
                    <RevisionRescheduleForm
                      revisionId={current.id}
                      currentDueAt={current.dueAt ? new Date(current.dueAt).toISOString().slice(0, 10) : null}
                    />
                  ) : null}
                </div>
                {deadlineChanges.length > 0 ? (
                  <div className="border-t border-line pt-2">
                    <p className="mb-1.5 text-xs uppercase tracking-wider text-ink-faint">Reprogramações</p>
                    <DeadlineHistoryList changes={deadlineChanges} />
                  </div>
                ) : null}
              </Card>
            </div>
          ) : null}

          {canAssignIssuer ? (
            <div>
              <SectionTitle hint={doc.responsible ? `hoje com ${doc.responsible.name}` : "ninguém designado"}>
                Projetista responsável
              </SectionTitle>
              <Card>
                <IssuerAssignForm
                  documentId={doc.id}
                  currentId={doc.responsibleId}
                  candidates={issuerCandidates}
                  canClear={canManageProjects(user)}
                />
              </Card>
            </div>
          ) : null}

          {canSubmit && current ? (
            <div>
              <SectionTitle hint={`revisão ${current.name}`}>
                Emitir para análise
              </SectionTitle>
              <Card>
                <SubmitRevisionForm
                  revisionId={current.id}
                  specialists={specialists}
                  defaultDueAt={(
                    current.milestone
                      ? current.dueAt ?? clientReviewDue(current.issuedAt ?? new Date(), deadlineRules)
                      : clientReviewDue(new Date(), deadlineRules)
                  )
                    .toISOString()
                    .slice(0, 10)}
                  canEditDueAt={canManageProjects(user)}
                  packages={current.milestone ? undefined : packages}
                  issueTypes={issueTypeOptions}
                  rules={deadlineRules}
                />
              </Card>
            </div>
          ) : null}

          {writable && canManageProjects(user) ? (
            <div>
              <SectionTitle
                hint={openRevision ? `${current?.name} ainda em curso` : undefined}
              >
                Nova revisão
              </SectionTitle>
              <Card>
                {openRevision ? (
                  <p className="text-sm text-ink-faint">
                    A revisão {current?.name} ainda não teve desfecho. Cada
                    trâmite é uma revisão nova — conclua a análise antes de
                    registrar a próxima.
                  </p>
                ) : (
                  <NewRevisionForm
                    documentId={doc.id}
                    suggestedName={suggestRevision([...doc.revisions].reverse()).name}
                    packages={packages}
                    defaultProductionDueAt={
                      reissueDue(current?.analyzedAt ?? null, deadlineRules)?.toISOString().slice(0, 10)
                    }
                    modes={nextRevisionModes(
                      current
                        ? {
                            status: current.status,
                            directIssue: current.directIssue ?? false,
                            closesDocument: current.issueType?.closesDocument ?? false,
                          }
                        : null,
                    )}
                  />
                )}
              </Card>
            </div>
          ) : null}

          <div>
            <SectionTitle>Dados</SectionTitle>
            <Card className="space-y-2 text-sm">
              <p className="flex justify-between gap-3">
                <span className="text-ink-faint">Criado em</span>
                <span>{formatDate(doc.createdAt)}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-ink-faint">Revisão atual</span>
                <span>{current?.name ?? "—"}</span>
              </p>
              {doc.notes ? (
                <p className="border-t border-line pt-2 text-ink-soft">{doc.notes}</p>
              ) : null}
              {canEditData ? (
                <details className="border-t border-line pt-2">
                  <summary className="cursor-pointer text-sm text-accent hover:underline">
                    Editar dados do documento
                  </summary>
                  <form action={updateDocumentMetadata} className="mt-3 space-y-3">
                    <input type="hidden" name="documentId" value={doc.id} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Nº do cliente">
                        <input name="clientNumber" defaultValue={doc.clientNumber ?? ""} className={inputClass} />
                      </Field>
                      <Field label="Nº da projetista">
                        <input name="number" defaultValue={doc.number ?? ""} className={inputClass} />
                      </Field>
                    </div>
                    <Field label="Nome">
                      <input name="name" defaultValue={doc.name} required className={inputClass} />
                    </Field>
                    <Field label="Tipo">
                      <input name="type" defaultValue={doc.type ?? ""} className={inputClass} />
                    </Field>
                    <Field label="Formato × folhas" hint="A1 equivalente = peso do formato × quantidade de folhas.">
                      <div className="flex items-center gap-2">
                        <select
                          name="sheetFormat"
                          defaultValue={doc.sheetFormat ?? ""}
                          className={inputClass + " min-w-[9rem] flex-1"}
                        >
                          <option value="">Não definir</option>
                          {SHEET_FORMATS.map((f) => (
                            <option key={f} value={f}>
                              {f} — {formatA1(SHEET_FORMAT_A1[f])} A1 eq.
                            </option>
                          ))}
                        </select>
                        <span className="text-sm text-ink-faint" aria-hidden>
                          ×
                        </span>
                        <input
                          type="number"
                          name="sheetCount"
                          min={1}
                          step={1}
                          defaultValue={doc.sheetCount}
                          aria-label="Quantidade de folhas"
                          className={inputClass + " w-20! shrink-0 text-center tabular-nums"}
                        />
                      </div>
                    </Field>
                    <Field label="Disciplina">
                      <select name="disciplineId" defaultValue={doc.disciplineId ?? ""} className={inputClass}>
                        <option value="">Não definir</option>
                        {disciplines.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.tag} — {d.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Empresa">
                      <select name="designFirmId" defaultValue={doc.designFirmId ?? ""} className={inputClass}>
                        <option value="">Não definir</option>
                        {firms.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Projetista responsável">
                      <select name="responsibleId" defaultValue={doc.responsibleId ?? ""} className={inputClass}>
                        <option value="">Não definir</option>
                        {allUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Observações">
                      <textarea name="notes" rows={3} defaultValue={doc.notes ?? ""} className={inputClass} />
                    </Field>
                    <Button type="submit">Salvar dados</Button>
                  </form>
                </details>
              ) : null}
              <p className="border-t border-line pt-2 text-xs text-ink-faint">
                O DataPulse registra apenas a informação sobre o documento.{" "}
                <Chip>o arquivo permanece no sistema do cliente</Chip>
              </p>
            </Card>
          </div>
        </div>
      </section>
    </div>
  );
}

function Missing() {
  return <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-faint">Registro não encontrado.</p>;
}
