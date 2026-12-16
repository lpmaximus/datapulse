"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { del } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWriter, canManageProjects } from "@/lib/authz";
import { isProjectWritable, READONLY_MESSAGE } from "@/lib/tasks";
import { assertPackageUsable, packageStartDate, recomputePackages } from "@/lib/server/package-service";
import { recalculateProjectDRI } from "@/lib/server/dri-service";
import {
  actionForEffect,
  daysBetween,
  isActionAllowed,
  isInProduction,
  isOutcomeAction,
  isRegistrationEvent,
  isRevisionOpen,
  nextRound,
  parseProgress,
  parseSheetCount,
  parseSheetFormat,
  resolveActionDate,
  resolveIssueDate,
  storedDay,
  statusAfter,
  submissionFloor,
  type AnalysisEffect,
  type DocumentAction,
  type DocumentStatus,
} from "@/lib/documents";
import { canSeeProject } from "@/lib/server/project-access";
import { clientReviewDue, reissueDue, rulesOf } from "@/lib/deadline-settings";
import { loadDeadlineSettings } from "@/lib/server/deadline-settings";
import { syncActivityOfDocument } from "@/lib/server/schedule-service";
import {
  applicableIssueTypes,
  deliverError,
  FIRST_REVISION_NAME,
  modeNeedsReason,
  nextRevisionModes,
  phaseOfName,
  readyForClient,
  suggestRevision,
  type NewRevisionMode,
} from "@/lib/revision-lifecycle";
import { blockersForRelease } from "@/lib/markups";
import type { SessionUser } from "@/lib/session";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function optDate(fd: FormData, key: string): Date | null {
  const v = str(fd, key);
  if (!v) return null;
  const d = new Date(v + "T00:00:00.000Z");
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Pacote mudou de estado: quadro do projeto, painel e "minhas demandas" também. */
function revalidatePackages(projectId: string) {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/");
  revalidatePath("/my-work");
}

export interface DocumentFormState {
  error?: string;
  /** Rótulo do último documento cadastrado, para confirmar sem sair da tela. */
  created?: string;
  /** Muda a cada sucesso — é o gatilho para o formulário se limpar. */
  at?: number;
}

/**
 * Cria o documento já com a revisão inicial e o primeiro evento do histórico.
 *
 * O documento nunca existe "sem revisão": todo documento nasce com uma, para
 * o rastreamento começar na origem e não haver estado intermediário inválido.
 *
 * Devolve estado em vez de redirecionar: a lista documental é digitada em
 * série, então a tela precisa confirmar o cadastro e ficar pronta para o
 * próximo documento — não navegar para outro lugar a cada linha.
 */
export async function createDocument(
  _prev: DocumentFormState,
  formData: FormData,
): Promise<DocumentFormState> {
  const user = await requireRole(["ADMIN", "MANAGER"]);

  const projectId = str(formData, "projectId");
  const name = str(formData, "name");
  const number = str(formData, "number");
  const clientNumber = str(formData, "clientNumber");

  if (!projectId) return { error: "Selecione o projeto." };
  if (!name) return { error: "Informe ao menos o nome do documento." };
  if (!number && !clientNumber) {
    return { error: "Informe o nº do cliente ou o nº da projetista (ao menos um)." };
  }

  // Documento/revisão não têm organizationId próprio — herdam o escopo do
  // projeto. Por isso o projeto precisa ser confirmado como da organização
  // de quem está criando antes de qualquer outra checagem.
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: user.organizationId },
    select: { id: true, status: true, internalReview: true },
  });
  if (!project) return { error: "Projeto não encontrado." };
  if (!isProjectWritable(project.status)) return { error: READONLY_MESSAGE };

  const disciplineId = str(formData, "disciplineId") || null;
  const designFirmId = str(formData, "designFirmId") || null;
  const responsibleId = str(formData, "responsibleId") || null;

  // Disciplina, empresa e responsável são cadastros da organização — evita
  // vincular o documento a um registro de outro tenant via id trocado.
  const [discipline, designFirm, responsible] = await Promise.all([
    disciplineId
      ? prisma.discipline.findFirst({
          where: { id: disciplineId, organizationId: user.organizationId },
          select: { id: true },
        })
      : Promise.resolve(null),
    designFirmId
      ? prisma.empresa.findFirst({
          where: { id: designFirmId, organizationId: user.organizationId },
          select: { id: true },
        })
      : Promise.resolve(null),
    responsibleId
      ? prisma.user.findFirst({
          where: { id: responsibleId, organizationId: user.organizationId },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);
  if (disciplineId && !discipline) return { error: "Disciplina inválida." };
  if (designFirmId && !designFirm) return { error: "Empresa inválida." };
  if (responsibleId && !responsible) return { error: "Responsável inválido." };

  // Cadastrar o mesmo documento duas vezes quebraria o rastreamento: dois
  // registros para a mesma coisa, cada um com metade do histórico.
  //
  // O que identifica é o par número + nome, não o número sozinho: o mesmo
  // código costuma existir em mais de um arquivo (.dwg, .pdf, .ifc) e cada um
  // tem seu próprio trâmite — é assim no controle que os clientes já mantêm.
  // Com dois códigos, basta um deles coincidir (com o mesmo nome).
  const clash = await prisma.document.findFirst({
    where: {
      projectId,
      name: { equals: name, mode: "insensitive" },
      OR: [
        ...(number ? [{ number: { equals: number, mode: "insensitive" as const } }] : []),
        ...(clientNumber ? [{ clientNumber: { equals: clientNumber, mode: "insensitive" as const } }] : []),
      ],
    },
    select: { id: true },
  });
  if (clash) {
    return { error: `Já existe um documento "${name}" neste projeto.` };
  }

  // Pacote é a emissão para o cliente. Documento ainda em produção nasce sem
  // pacote, com o prazo de produção; o pacote é escolhido no envio.
  const packageId = str(formData, "packageId") || null;
  if (packageId) {
    const packageError = await assertPackageUsable(packageId, projectId, user.organizationId);
    if (packageError) return { error: packageError };
  }

  const revisionName = str(formData, "revisionName") || FIRST_REVISION_NAME;

  // Vencimento padrão: entrada (envio da projetista) + 5 dias úteis. O prazo
  // digitado é a exceção do gerente. Sem data de envio, o prazo nasce quando a
  // revisão for emitida para análise.
  // Sem pacote, o prazo digitado é o de produção (não se calcula nada).
  // Sem data digitada, a emissão é a data do pacote (o pacote é o envio ao
  // contratante). Nunca o instante do cadastro: o documento costuma ser
  // lançado dias depois de entregue.
  const issuedAt =
    optDate(formData, "issuedAt") ?? (packageId ? await packageStartDate(packageId) : null);
  const typedDueAt = optDate(formData, "dueAt");
  const rules = rulesOf(await loadDeadlineSettings(user.organizationId, projectId));
  const dueAt = packageId
    ? typedDueAt ?? (issuedAt ? clientReviewDue(issuedAt, rules) : null)
    : typedDueAt;

  await prisma.document.create({
    data: {
      projectId,
      name,
      number: number || null,
      clientNumber: clientNumber || null,
      type: str(formData, "type") || null,
      sheetFormat: parseSheetFormat(str(formData, "sheetFormat")),
      sheetCount: parseSheetCount(str(formData, "sheetCount")),
      disciplineId,
      designFirmId,
      responsibleId,
      notes: str(formData, "notes") || null,
      revisions: {
        create: {
          name: revisionName,
          milestoneId: packageId,
          // Ciclo interno só para o que ainda vai ser emitido: documento
          // cadastrado já num pacote foi entregue antes do cadastro.
          internalReview: project.internalReview && !packageId,
          sequence: 0,
          status: "DRAFT",
          round: 0,
          issuedAt,
          dueAt,
          externalUrl: str(formData, "externalUrl") || null,
          transitions: {
            create: {
              action: "CREATED",
              fromStatus: null,
              toStatus: "DRAFT",
              round: 0,
              actorId: user.id,
              actorName: user.name,
              comment: str(formData, "notes") || null,
              // Em produção: guarda o prazo de produção no histórico, porque
              // o prazo da revisão será trocado pelo de análise no envio.
              dueAt: packageId ? null : dueAt,
            },
          },
        },
      },
    },
  });

  await recomputePackages([packageId]);

  revalidatePath(`/projects/${projectId}/documents`);
  revalidatePath("/documents");
  revalidatePackages(projectId);

  return { created: number ? `${number} — ${name}` : name, at: Date.now() };
}

/**
 * Tipo de emissão escolhido no envio. Exigido só quando o cliente do projeto
 * tem códigos ativos que valem para a fase (lida do nome da revisão) e o tipo
 * do documento; o código e a descrição são copiados para a revisão.
 */
async function resolveIssueType(
  clientId: string | null,
  revisionName: string,
  documentType: string | null,
  chosenId: string,
): Promise<{ value: { id: string; code: string; description: string } | null } | { error: string }> {
  if (!clientId) return { value: null };
  const types = applicableIssueTypes(
    await prisma.issueType.findMany({
      where: { clientId, isActive: true },
      select: { id: true, code: true, description: true, closesDocument: true, phases: true, documentTypes: true, isActive: true },
    }),
    phaseOfName(revisionName),
    documentType,
  );
  if (types.length === 0) return { value: null };
  if (!chosenId) return { error: "Escolha o tipo de emissão do cliente." };
  const t = types.find((x) => x.id === chosenId);
  if (!t) return { error: "Tipo de emissão inválido para esta revisão. Recarregue a tela." };
  return { value: { id: t.id, code: t.code, description: t.description } };
}

export interface TransitionState {
  error?: string;
  ok?: boolean;
}

/**
 * Emite a revisão para análise.
 *
 * Separado do registro de parecer porque são atos de papéis diferentes: quem
 * emite é o projetista/emissor; quem dá parecer é o especialista.
 */
export async function submitRevision(
  _prev: TransitionState,
  formData: FormData,
): Promise<TransitionState> {
  const user = await requireWriter();

  const revisionId = str(formData, "revisionId");
  if (!revisionId) return { error: "Revisão não identificada." };

  const revision = await prisma.documentRevision.findUnique({
    where: { id: revisionId },
    select: {
      id: true,
      status: true,
      round: true,
      updatedAt: true,
      inReviewSince: true,
      issuedAt: true,
      dueAt: true,
      milestoneId: true,
      sequence: true,
      productionProgress: true,
      name: true,
      internalReview: true,
      internalStage: true,
      directIssue: true,
      document: {
        select: {
          id: true,
          projectId: true,
          responsibleId: true,
          type: true,
          project: { select: { status: true, organizationId: true, clientId: true } },
        },
      },
    },
  });
  if (!revision) return { error: "Revisão não encontrada." };
  if (
    revision.document.project.organizationId !== user.organizationId ||
    !(await canSeeProject(user, revision.document.projectId))
  ) {
    return { error: "Revisão não encontrada." };
  }
  if (!isProjectWritable(revision.document.project.status)) return { error: READONLY_MESSAGE };
  // Especialista enxerga o projeto todo, mas só emite documento que é dele.
  if (!canManageProjects(user) && revision.document.responsibleId !== user.id) {
    return { error: "Só o gerente ou o responsável pelo documento podem emiti-lo." };
  }

  const fromStatus = revision.status as DocumentStatus;
  if (!isActionAllowed(fromStatus, "SUBMITTED")) {
    return { error: "Esta revisão não pode ser emitida para análise agora." };
  }
  if (revision.directIssue) {
    return { error: "Emissão final direta: use \"Entregar ao cliente\" (sem análise)." };
  }
  // Ciclo interno: só vai ao cliente a revisão verificada (parecer do revisor
  // aprovado), sem pendência interna aberta.
  if (!readyForClient({ status: revision.status, internalReview: revision.internalReview, internalStage: revision.internalStage })) {
    return { error: "Conclua a autorrevisão e a verificação interna antes de enviar ao cliente." };
  }
  const docMarkups = await prisma.documentMarkup.findMany({
    where: { revision: { documentId: revision.document.id } },
    select: { color: true, status: true, origin: true, revisionId: true },
  });
  const releaseBlockers = revision.internalReview ? blockersForRelease(docMarkups, revision.id) : [];
  if (releaseBlockers.length > 0) {
    return { error: `Há ${releaseBlockers.length} pendência(s) não resolvida(s): a revisão não pode ir ao cliente.` };
  }

  // Revisão em produção (sem pacote) entra num pacote no envio: o pacote é a
  // emissão para o cliente. Quem já está num pacote mantém o seu.
  let packageId = revision.milestoneId;
  const enteringPackage = !packageId;
  if (enteringPackage) {
    packageId = str(formData, "packageId") || null;
    if (!packageId) return { error: "Escolha o pacote em que o documento será enviado." };
    const packageError = await assertPackageUsable(
      packageId,
      revision.document.projectId,
      user.organizationId,
    );
    if (packageError) return { error: packageError };
  }

  // Tipo de emissão do cliente: obrigatório quando o cliente do projeto tem
  // códigos que valem para esta fase e este tipo de documento.
  const issueType = await resolveIssueType(
    revision.document.project.clientId,
    revision.name,
    revision.document.type,
    str(formData, "issueTypeId"),
  );
  if ("error" in issueType) return { error: issueType.error };

  const specialistId = str(formData, "specialistId") || null;
  let specialistName: string | null = null;
  if (specialistId) {
    const s = await prisma.user.findFirst({
      where: { id: specialistId, organizationId: user.organizationId },
      select: { name: true },
    });
    if (!s) return { error: "Especialista inválido." };
    specialistName = s.name;
  }

  // Data do envio informada no formulário (padrão: agora). Pode ser passada:
  // documento já feito e enviado antes de ser cadastrado no DataPulse entra
  // com a data real. O piso é só o que de fato aconteceu — o desfecho da
  // revisão anterior e eventos de trâmite desta —, nunca a data do cadastro.
  const [events, predecessor] = await Promise.all([
    prisma.documentTransition.findMany({
      where: { revisionId: revision.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, action: true, createdAt: true },
    }),
    revision.sequence > 0
      ? prisma.documentRevision.findFirst({
          where: { documentId: revision.document.id, sequence: { lt: revision.sequence } },
          orderBy: { sequence: "desc" },
          select: { analyzedAt: true },
        })
      : Promise.resolve(null),
  ]);
  const floor = submissionFloor(
    events.map((e) => ({ action: e.action as DocumentAction, createdAt: e.createdAt })),
    predecessor?.analyzedAt,
  );
  // Sem data digitada, entrar num pacote vale como enviado na data do pacote.
  const typedWhen = str(formData, "occurredAt");
  const packageDay =
    !typedWhen && enteringPackage && packageId ? await packageStartDate(packageId) : null;
  const when = resolveActionDate(
    packageDay ? storedDay(packageDay) : typedWhen,
    new Date(),
    floor,
    predecessor?.analyzedAt && floor?.getTime() === predecessor.analyzedAt.getTime()
      ? "o parecer da revisão anterior"
      : "o último evento do trâmite",
  );
  if ("error" in when) return { error: when.error };
  const now = when.at;

  // Cadastro retroativo: o evento de cadastro (criado / nova revisão) foi
  // gravado depois do envio informado. Ele passa para logo antes do envio,
  // para o rastreamento seguir a ordem real e a contagem de dias não inverter.
  const backdated = events
    .filter((e) => isRegistrationEvent(e.action as DocumentAction) && e.createdAt.getTime() >= now.getTime())
    .map((e) => e.id);
  const registrationAt = new Date(now.getTime() - 1000);
  const lastEvent = events.at(-1);
  const lastEventAt =
    lastEvent && backdated.includes(lastEvent.id) ? registrationAt : lastEvent?.createdAt;
  // "Emitido em" posterior ao envio informado também era data de cadastro.
  const issuedAt =
    revision.issuedAt && revision.issuedAt.getTime() > now.getTime() ? now : revision.issuedAt;
  const round = nextRound(revision.round, "SUBMITTED");
  // Vencimento: o gerente pode fixar uma exceção; senão vale o prazo que a
  // revisão já tem (entrada + 5 dias úteis desde o cadastro) ou, em revisão
  // sem prazo (legado), entrada + 5 dias úteis calculado agora. O emissor que
  // não é gerente não altera o prazo: o formulário chega desabilitado e o
  // servidor ignora o campo de qualquer forma.
  const managerDueAt = canManageProjects(user) ? optDate(formData, "dueAt") : null;
  // Saindo da produção, o prazo que a revisão tinha era o de produção (fica
  // registrado no evento de criação); o de análise conta da data de envio.
  const rules = rulesOf(await loadDeadlineSettings(user.organizationId, revision.document.projectId));
  const dueAt =
    managerDueAt ??
    (enteringPackage || issuedAt !== revision.issuedAt
      ? clientReviewDue(now, rules)
      : revision.dueAt ?? clientReviewDue(issuedAt ?? now, rules));

  await prisma.$transaction([
    prisma.documentTransition.create({
      data: {
        revisionId: revision.id,
        action: "SUBMITTED",
        fromStatus,
        toStatus: "IN_REVIEW",
        round,
        actorId: user.id,
        actorName: user.name,
        assignedToId: specialistId,
        assignedToName: specialistName,
        comment: str(formData, "comment") || null,
        dueAt,
        daysInPreviousStage: daysBetween(now, lastEventAt ?? revision.updatedAt),
        createdAt: now,
      },
    }),
    ...(backdated.length
      ? [
          prisma.documentTransition.updateMany({
            where: { id: { in: backdated } },
            data: { createdAt: registrationAt },
          }),
        ]
      : []),
    prisma.documentRevision.update({
      where: { id: revision.id },
      data: {
        status: "IN_REVIEW",
        round,
        inReviewSince: now,
        specialistId,
        dueAt,
        issuedAt: issuedAt ?? (enteringPackage ? now : null),
        // Saindo da produção, a elaboração terminou: o avanço vai a 100.
        ...(enteringPackage
          ? { milestoneId: packageId, productionProgress: 100, progressUpdatedAt: now }
          : {}),
        analysisCodeId: null,
        analyzedAt: null,
        ...(issueType.value
          ? {
              issueTypeId: issueType.value.id,
              issueTypeCode: issueType.value.code,
              issueTypeName: issueType.value.description,
            }
          : {}),
      },
    }),
    ...(enteringPackage && revision.productionProgress !== 100
      ? [
          prisma.revisionProgressLog.create({
            data: {
              revisionId: revision.id,
              fromProgress: revision.productionProgress,
              toProgress: 100,
              note: "Enviado ao pacote",
              actorId: user.id,
              actorName: user.name,
              createdAt: now,
            },
          }),
        ]
      : []),
  ]);

  // Pendências do cliente já respondidas voltam ao cliente para reconferência.
  await prisma.documentMarkup.updateMany({
    where: { revision: { documentId: revision.document.id }, origin: "CLIENT", status: "ANSWERED" },
    data: { status: "AWAITING_RECHECK" },
  });

  await recomputePackages([packageId]);
  await syncActivityOfDocument(revision.document.id).catch(() => undefined);
  await recalculateProjectDRI(revision.document.projectId);

  revalidatePath(`/documents/${revision.document.id}`);
  revalidatePath(`/projects/${revision.document.projectId}/documents`);
  revalidatePath("/documents");
  revalidatePackages(revision.document.projectId);

  return { ok: true };
}

type AnalysisCodeRow = { id: string; tag: string; name: string; effect: string; isActive: boolean };

type AppliedAnalysis =
  | { error: string }
  | { ok: true; documentId: string; projectId: string; milestoneId: string | null };

/**
 * Núcleo do parecer: valida e grava uma revisão. Não recalcula pacotes, DRI
 * nem cronograma — quem chama faz isso uma vez só (no lote, ao final).
 */
async function applyAnalysis(
  user: SessionUser,
  revisionId: string,
  code: AnalysisCodeRow | null,
  comment: string,
  occurredAt: string,
): Promise<AppliedAnalysis> {
  const revision = await prisma.documentRevision.findUnique({
    where: { id: revisionId },
    select: {
      id: true,
      status: true,
      round: true,
      inReviewSince: true,
      specialistId: true,
      milestoneId: true,
      document: {
        select: {
          id: true,
          projectId: true,
          responsibleId: true,
          project: { select: { status: true, organizationId: true } },
        },
      },
    },
  });

  if (!revision) return { error: "Revisão não encontrada." };
  if (
    revision.document.project.organizationId !== user.organizationId ||
    !(await canSeeProject(user, revision.document.projectId))
  ) {
    return { error: "Revisão não encontrada." };
  }
  if (!isProjectWritable(revision.document.project.status)) return { error: READONLY_MESSAGE };
  if (!code || !code.isActive) return { error: "Código de análise inválido." };

  // Só o especialista designado ou quem gerencia o projeto pode dar parecer.
  // Sem designado, vale o responsável pelo documento; nunca "qualquer especialista".
  if (!canManageProjects(user)) {
    const allowed = revision.specialistId
      ? revision.specialistId === user.id
      : revision.document.responsibleId === user.id;
    if (!allowed) {
      return { error: "Você não é o especialista designado para esta revisão." };
    }
  }

  const fromStatus = revision.status as DocumentStatus;
  const action: DocumentAction = actionForEffect(code.effect as AnalysisEffect);

  if (!isActionAllowed(fromStatus, action)) {
    return {
      error: `O parecer "${code.tag}" não se aplica a uma revisão em "${fromStatus}". Recarregue a tela.`,
    };
  }
  if (action === "CANCELLED" && !comment) {
    return { error: "Informe o motivo do cancelamento." };
  }

  // Data do retorno informada no formulário (padrão: agora). Não pode ser
  // anterior ao envio para análise nem futura.
  const when = resolveActionDate(occurredAt, new Date(), revision.inReviewSince, "o envio para análise");
  if ("error" in when) return { error: when.error };
  const at = when.at;
  const now = new Date();
  const toStatus = statusAfter(action);

  await prisma.$transaction([
    prisma.documentTransition.create({
      data: {
        revisionId: revision.id,
        action,
        fromStatus,
        toStatus,
        round: revision.round,
        analysisCodeId: code.id,
        analysisCodeTag: code.tag,
        actorId: user.id,
        actorName: user.name,
        comment: comment || null,
        daysInPreviousStage: daysBetween(at, revision.inReviewSince),
        createdAt: at,
      },
    }),
    prisma.documentRevision.update({
      where: { id: revision.id },
      data: {
        status: toStatus,
        analysisCodeId: code.id,
        analyzedAt: at,
        inReviewSince: null,
      },
    }),
    // Parecer dado com delegação ainda pendente: o pedido perde o sentido.
    prisma.analysisDelegation.updateMany({
      where: { revisionId: revision.id, status: "PENDING" },
      data: {
        status: "CANCELLED",
        respondedAt: now,
        responseNote: "Revisão analisada antes da resposta.",
      },
    }),
  ]);

  return {
    ok: true,
    documentId: revision.document.id,
    projectId: revision.document.projectId,
    milestoneId: revision.milestoneId,
  };
}

function loadAnalysisCode(user: SessionUser, analysisCodeId: string) {
  return prisma.analysisCode.findFirst({
    where: { id: analysisCodeId, organizationId: user.organizationId },
    select: { id: true, tag: true, name: true, effect: true, isActive: true },
  });
}

/** Recalcula o que depende do parecer, uma vez por pacote, documento e projeto. */
async function afterAnalysis(applied: { documentId: string; projectId: string; milestoneId: string | null }[]) {
  if (!applied.length) return;
  await recomputePackages([...new Set(applied.map((a) => a.milestoneId))]);
  for (const documentId of new Set(applied.map((a) => a.documentId))) {
    await syncActivityOfDocument(documentId).catch(() => undefined);
    revalidatePath(`/documents/${documentId}`);
  }
  for (const projectId of new Set(applied.map((a) => a.projectId))) {
    await recalculateProjectDRI(projectId);
    revalidatePath(`/projects/${projectId}/documents`);
    revalidatePackages(projectId);
  }
  revalidatePath("/documents");
}

/**
 * Registra o parecer do especialista.
 *
 * O que a ação faz é determinado pelo EFEITO do código escolhido, não pelo
 * código em si — é o que permite ao cliente cadastrar códigos próprios sem
 * alterar o código-fonte.
 */
export async function recordAnalysis(
  _prev: TransitionState,
  formData: FormData,
): Promise<TransitionState> {
  const user = await requireWriter();

  const revisionId = str(formData, "revisionId");
  const analysisCodeId = str(formData, "analysisCodeId");
  if (!revisionId || !analysisCodeId) return { error: "Dados incompletos." };

  const code = await loadAnalysisCode(user, analysisCodeId);
  const result = await applyAnalysis(
    user,
    revisionId,
    code,
    str(formData, "comment"),
    str(formData, "occurredAt"),
  );
  if ("error" in result) return { error: result.error };
  await afterAnalysis([result]);
  return { ok: true };
}

/**
 * Emite uma nova revisão do documento.
 *
 * A revisão anterior é marcada como substituída — nunca apagada. O histórico
 * completo do documento é a leitura das revisões em sequência.
 */
export async function createRevision(
  _prev: TransitionState,
  formData: FormData,
): Promise<TransitionState> {
  const user = await requireRole(["ADMIN", "MANAGER"]);

  const documentId = str(formData, "documentId");
  if (!documentId) return { error: "Documento não identificado." };

  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      projectId: true,
      project: { select: { status: true, organizationId: true, internalReview: true } },
      revisions: {
        orderBy: { sequence: "desc" },
        take: 1,
        select: {
          id: true,
          name: true,
          sequence: true,
          status: true,
          milestoneId: true,
          directIssue: true,
          analyzedAt: true,
          issueType: { select: { closesDocument: true } },
        },
      },
    },
  });
  if (!document) return { error: "Documento não encontrado." };
  if (document.project.organizationId !== user.organizationId) {
    return { error: "Documento não encontrado." };
  }
  if (!isProjectWritable(document.project.status)) return { error: READONLY_MESSAGE };

  const last = document.revisions[0];

  // Só existe uma revisão em curso por vez: a projetista não envia o pacote
  // seguinte enquanto o anterior não teve desfecho.
  if (last && isRevisionOpen(last.status as DocumentStatus)) {
    return {
      error:
        last.status === "IN_REVIEW"
          ? `A revisão ${last.name} ainda está em análise. Conclua o parecer antes de emitir a próxima.`
          : `A revisão ${last.name} ainda não foi enviada para análise.`,
    };
  }

  // A nova revisão é enviada num pacote (normalmente um pacote novo, como no
  // ACC: cada emissão é uma tarefa). Sem pacote, ela fica em produção e o
  // pacote é escolhido no envio para análise.
  const packageId = str(formData, "packageId") || null;
  if (packageId) {
    const packageError = await assertPackageUsable(
      packageId,
      document.projectId,
      user.organizationId,
    );
    if (packageError) return { error: packageError };
  }

  // Como nasce: depois da aprovação, emissão final direta (ou reabertura);
  // depois de cancelado, reativação. Reabrir e reativar pedem o motivo.
  const modes = nextRevisionModes(
    last ? { status: last.status, directIssue: last.directIssue, closesDocument: last.issueType?.closesDocument ?? false } : null,
  );
  const askedMode = str(formData, "mode") as NewRevisionMode;
  const mode: NewRevisionMode = modes.includes(askedMode) ? askedMode : modes[0];
  const reason = str(formData, "reason");
  if (modeNeedsReason(mode) && !reason) {
    return { error: mode === "REOPEN" ? "Informe o motivo da reabertura." : "Informe o motivo da reativação." };
  }
  const direct = mode === "DIRECT";

  const history = await prisma.documentRevision.findMany({
    where: { documentId },
    orderBy: { sequence: "asc" },
    select: { name: true, status: true },
  });
  const name = str(formData, "name") || suggestRevision(history).name;

  const duplicate = await prisma.documentRevision.findFirst({
    where: { documentId, name },
    select: { id: true },
  });
  if (duplicate) return { error: `Já existe a revisão "${name}" neste documento.` };

  const now = new Date();
  // Em produção a revisão ainda não foi emitida: a data nasce no envio. Com
  // pacote, vale a data do pacote (a emissão), não a do cadastro.
  const issuedAt =
    optDate(formData, "issuedAt") ??
    (packageId ? (await packageStartDate(packageId)) ?? now : null);
  // Com pacote: novo ciclo, novo prazo de análise (entrada + 5 dias úteis).
  // Em produção: o prazo digitado é o de produção.
  // Sem prazo digitado, a sugestão é a devolução + prazo de reemissão do
  // projeto (estratégico do cliente; configurável em Prazos e avanço).
  const rules = rulesOf(await loadDeadlineSettings(user.organizationId, document.projectId));
  const productionDueAt = packageId
    ? null
    : optDate(formData, "dueAt") ?? reissueDue(last?.analyzedAt ?? null, rules);

  // Só uma revisão APROVADA é marcada como substituída ao ser sucedida.
  // Comentada ou reprovada mantém seu desfecho: sobrescrever com SUPERSEDED
  // apagaria justamente o motivo pelo qual houve outra revisão.
  const supersedePrevious = last?.status === "APPROVED";

  await prisma.$transaction([
    ...(last && supersedePrevious
      ? [
          prisma.documentRevision.update({
            where: { id: last.id },
            data: { status: "SUPERSEDED" },
          }),
          prisma.documentTransition.create({
            data: {
              revisionId: last.id,
              action: "SUPERSEDED",
              fromStatus: last.status,
              toStatus: "SUPERSEDED",
              round: 0,
              actorId: user.id,
              actorName: user.name,
              comment: `Substituída pela revisão ${name}.`,
            },
          }),
        ]
      : []),
    prisma.documentRevision.create({
      data: {
        documentId,
        name,
        milestoneId: packageId,
        // Emissão final direta: sem ciclo interno e sem trava (fluxo de 12/12).
        directIssue: direct,
        internalReview: !direct && document.project.internalReview && !packageId,
        sequence: (last?.sequence ?? -1) + 1,
        status: "DRAFT",
        round: 0,
        issuedAt,
        dueAt: packageId && issuedAt ? clientReviewDue(issuedAt, rules) : productionDueAt,
        externalUrl: str(formData, "externalUrl") || null,
        notes: str(formData, "notes") || null,
        transitions: {
          create: {
            action: mode === "REOPEN" || mode === "REACTIVATE" ? "REOPENED" : "REVISED",
            fromStatus: null,
            toStatus: "DRAFT",
            round: 0,
            actorId: user.id,
            actorName: user.name,
            comment:
              [
                mode === "REOPEN" ? `Reaberta pelo cliente: ${reason}` : mode === "REACTIVATE" ? `Reativação: ${reason}` : null,
                direct ? "Emissão final direta ao cliente (após a aprovação)." : null,
                str(formData, "notes") || null,
              ]
                .filter(Boolean)
                .join(" ") || null,
            dueAt: productionDueAt,
          },
        },
      },
    }),
  ]);

  // Emitir a sucessora fecha o trabalho da revisão anterior no pacote dela
  // (comentada/reprovada deixa de estar "com o emissor"), e abre trabalho no novo.
  await recomputePackages([last?.milestoneId, packageId]);
  await recalculateProjectDRI(document.projectId);

  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${document.projectId}/documents`);
  revalidatePackages(document.projectId);

  return { ok: true };
}

/**
 * Designa (ou troca) o projetista responsável por elaborar e emitir o
 * documento — típico de documento em produção, cadastrado por quem gerencia e
 * repassado a quem vai desenhar. O gerente designa qualquer pessoa da
 * organização (inclusive Terceirizado/Projetista sem login); o projetista
 * designado pode repassar o documento a outra pessoa.
 */
export async function assignDocumentIssuer(
  _prev: TransitionState,
  formData: FormData,
): Promise<TransitionState> {
  const user = await requireWriter();

  const documentId = str(formData, "documentId");
  if (!documentId) return { error: "Documento não identificado." };
  const responsibleId = str(formData, "responsibleId") || null;

  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      responsibleId: true,
      projectId: true,
      project: { select: { status: true, organizationId: true } },
    },
  });
  if (
    !doc ||
    doc.project.organizationId !== user.organizationId ||
    !(await canSeeProject(user, doc.projectId))
  ) {
    return { error: "Documento não encontrado." };
  }
  if (!isProjectWritable(doc.project.status)) return { error: READONLY_MESSAGE };
  if (!canManageProjects(user) && doc.responsibleId !== user.id) {
    return { error: "Só o gerente ou o projetista atual podem repassar o documento." };
  }
  // Quem não gerencia só repassa a alguém; não deixa o documento sem dono.
  if (!responsibleId && !canManageProjects(user)) {
    return { error: "Escolha para quem repassar o documento." };
  }
  if (responsibleId === doc.responsibleId) return { ok: true };

  if (responsibleId) {
    const target = await prisma.user.findFirst({
      where: { id: responsibleId, organizationId: user.organizationId, isActive: true },
      select: { id: true },
    });
    if (!target) return { error: "Pessoa inválida." };
  }

  await prisma.document.update({
    where: { id: documentId },
    data: { responsibleId },
  });

  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${doc.projectId}/documents`);
  revalidatePath("/documents");
  revalidatePath("/my-work");
  return { ok: true };
}

/**
 * Atualiza o avanço da elaboração de uma revisão em produção (0–99%).
 *
 * Só o gerente ou o projetista do documento. O 100% não é aceito aqui: ele é
 * gravado no envio ao pacote. Repetir o mesmo número é permitido — confirma
 * que o avanço continua valendo e zera o "atualizado há N dias".
 */
export async function updateRevisionProgress(
  _prev: TransitionState,
  formData: FormData,
): Promise<TransitionState> {
  const user = await requireWriter();

  const revisionId = str(formData, "revisionId");
  if (!revisionId) return { error: "Revisão não identificada." };

  const parsed = parseProgress(formData.get("progress"));
  if ("error" in parsed) return { error: parsed.error };
  const note = str(formData, "note").slice(0, 500) || null;

  const revision = await prisma.documentRevision.findUnique({
    where: { id: revisionId },
    select: {
      id: true,
      status: true,
      milestoneId: true,
      productionProgress: true,
      document: {
        select: {
          id: true,
          projectId: true,
          responsibleId: true,
          project: { select: { status: true, organizationId: true } },
        },
      },
    },
  });
  if (
    !revision ||
    revision.document.project.organizationId !== user.organizationId ||
    !(await canSeeProject(user, revision.document.projectId))
  ) {
    return { error: "Revisão não encontrada." };
  }
  if (!isProjectWritable(revision.document.project.status)) return { error: READONLY_MESSAGE };
  if (!canManageProjects(user) && revision.document.responsibleId !== user.id) {
    return { error: "Só o gerente ou o projetista do documento podem informar o avanço." };
  }
  if (!isInProduction({ status: revision.status as DocumentStatus, milestoneId: revision.milestoneId })) {
    return { error: "O avanço só é informado enquanto o documento está em produção." };
  }

  // Recuo sem explicação deixa quem acompanha sem entender o que houve.
  if (parsed.value < revision.productionProgress && !note) {
    return { error: "O avanço diminuiu — explique o motivo na observação." };
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.revisionProgressLog.create({
      data: {
        revisionId: revision.id,
        fromProgress: revision.productionProgress,
        toProgress: parsed.value,
        note,
        actorId: user.id,
        actorName: user.name,
        createdAt: now,
      },
    }),
    prisma.documentRevision.update({
      where: { id: revision.id },
      data: { productionProgress: parsed.value, progressUpdatedAt: now },
    }),
  ]);

  revalidatePath(`/documents/${revision.document.id}`);
  revalidatePath(`/projects/${revision.document.projectId}/documents`);
  revalidatePath("/documents");
  revalidatePath("/my-work");
  return { ok: true };
}

/** Edita apenas os metadados do documento. Não toca status nem histórico. */
export async function updateDocumentMetadata(formData: FormData): Promise<void> {
  const user = await requireRole(["ADMIN", "MANAGER"]);

  const documentId = str(formData, "documentId");
  if (!documentId) return;

  const current = await prisma.document.findUnique({
    where: { id: documentId },
    select: { project: { select: { status: true, organizationId: true } } },
  });
  if (!current || current.project.organizationId !== user.organizationId) return;
  if (!isProjectWritable(current.project.status)) return;

  const disciplineId = str(formData, "disciplineId") || null;
  const designFirmId = str(formData, "designFirmId") || null;
  const responsibleId = str(formData, "responsibleId") || null;

  const [discipline, designFirm, responsible] = await Promise.all([
    disciplineId
      ? prisma.discipline.findFirst({
          where: { id: disciplineId, organizationId: user.organizationId },
          select: { id: true },
        })
      : Promise.resolve(null),
    designFirmId
      ? prisma.empresa.findFirst({
          where: { id: designFirmId, organizationId: user.organizationId },
          select: { id: true },
        })
      : Promise.resolve(null),
    responsibleId
      ? prisma.user.findFirst({
          where: { id: responsibleId, organizationId: user.organizationId },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);
  if (disciplineId && !discipline) return;
  if (designFirmId && !designFirm) return;
  if (responsibleId && !responsible) return;

  const doc = await prisma.document.update({
    where: { id: documentId },
    data: {
      name: str(formData, "name") || undefined,
      // Ao menos um código fica: apagar os dois de uma vez é ignorado.
      ...(str(formData, "number") || str(formData, "clientNumber")
        ? {
            number: str(formData, "number") || null,
            clientNumber: str(formData, "clientNumber") || null,
          }
        : {}),
      type: str(formData, "type") || null,
      sheetFormat: parseSheetFormat(str(formData, "sheetFormat")),
      sheetCount: parseSheetCount(str(formData, "sheetCount")),
      disciplineId,
      designFirmId,
      responsibleId,
      notes: str(formData, "notes") || null,
    },
    select: { projectId: true },
  });

  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${doc.projectId}/documents`);
}

/**
 * Campos do cadastro que dá para editar direto na lista de documentos. Cada
 * célula grava só o seu campo — diferente de `updateDocumentMetadata`, que
 * grava o formulário inteiro e apagaria o que não veio junto.
 */
const DOCUMENT_CELL_FIELDS = [
  "name",
  "clientNumber",
  "number",
  "type",
  "disciplineId",
  "designFirmId",
  "responsibleId",
  "sheetFormat",
  "sheetCount",
] as const;

export type DocumentCellField = (typeof DOCUMENT_CELL_FIELDS)[number];

export interface DocumentCellState {
  error?: string;
  /** Gravou: a célula sai do estado "salvando" e mostra o valor novo. */
  at?: number;
}

/** O vínculo escolhido existe e é da mesma organização? */
async function cellLinkExists(
  field: "disciplineId" | "designFirmId" | "responsibleId",
  id: string,
  organizationId: string,
): Promise<boolean> {
  const where = { id, organizationId };
  const select = { id: true };
  if (field === "disciplineId") return !!(await prisma.discipline.findFirst({ where, select }));
  if (field === "designFirmId") return !!(await prisma.empresa.findFirst({ where, select }));
  return !!(await prisma.user.findFirst({ where, select }));
}

/** Grava um campo do documento, editado na própria linha da lista. */
export async function updateDocumentCell(formData: FormData): Promise<DocumentCellState> {
  const user = await requireRole(["ADMIN", "MANAGER"]);

  const documentId = str(formData, "documentId");
  const field = str(formData, "field") as DocumentCellField;
  const value = str(formData, "value");
  if (!documentId) return { error: "Documento não identificado." };
  if (!DOCUMENT_CELL_FIELDS.includes(field)) return { error: "Este campo não é editável na lista." };

  // Documento não tem organizationId próprio — herda via projeto.
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      number: true,
      clientNumber: true,
      projectId: true,
      project: { select: { status: true, organizationId: true } },
    },
  });
  if (!doc || doc.project.organizationId !== user.organizationId) {
    return { error: "Documento não encontrado." };
  }
  if (!isProjectWritable(doc.project.status)) return { error: READONLY_MESSAGE };

  const data: {
    name?: string;
    number?: string | null;
    clientNumber?: string | null;
    type?: string | null;
    disciplineId?: string | null;
    designFirmId?: string | null;
    responsibleId?: string | null;
    sheetFormat?: ReturnType<typeof parseSheetFormat>;
    sheetCount?: number;
  } = {};

  switch (field) {
    case "name": {
      if (!value) return { error: "O nome não pode ficar vazio." };
      data.name = value;
      break;
    }
    case "number":
    case "clientNumber": {
      // Ao menos um código identifica o documento: apagar o último é recusado.
      const other = field === "number" ? doc.clientNumber : doc.number;
      if (!value && !other) return { error: "Mantenha ao menos um dos dois códigos." };
      if (field === "number") data.number = value || null;
      else data.clientNumber = value || null;
      break;
    }
    case "type":
      data.type = value || null;
      break;
    case "disciplineId":
    case "designFirmId":
    case "responsibleId": {
      if (value && !(await cellLinkExists(field, value, user.organizationId))) {
        return { error: "Registro inválido." };
      }
      if (field === "disciplineId") data.disciplineId = value || null;
      else if (field === "designFirmId") data.designFirmId = value || null;
      else data.responsibleId = value || null;
      break;
    }
    case "sheetFormat":
      data.sheetFormat = parseSheetFormat(value);
      break;
    case "sheetCount":
      data.sheetCount = parseSheetCount(value);
      break;
  }

  await prisma.document.update({ where: { id: documentId }, data });

  revalidatePath("/documents");
  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${doc.projectId}/documents`);
  return { at: Date.now() };
}

export interface RescheduleRevisionState {
  error?: string;
  ok?: boolean;
  /** Muda a cada sucesso — gatilho para o formulário fechar. */
  at?: number;
}

/**
 * Reprograma o prazo da revisão vigente (de produção ou de análise). Só gerente.
 *
 * Grava "era X, passou para Y" no histórico (DeadlineChange), no mesmo padrão
 * da reprogramação de solicitação. Também acerta o prazo do evento que abriu
 * a etapa atual (envio para análise ou cadastro em produção), para a tabela
 * de passagens mostrar o prazo vigente; o original fica no histórico.
 */
export async function rescheduleRevision(
  _prev: RescheduleRevisionState,
  formData: FormData,
): Promise<RescheduleRevisionState> {
  const user = await requireRole(["ADMIN", "MANAGER"]);
  const revisionId = str(formData, "revisionId");
  if (!revisionId) return { error: "Revisão não identificada." };

  const revision = await prisma.documentRevision.findUnique({
    where: { id: revisionId },
    select: {
      id: true,
      status: true,
      dueAt: true,
      milestoneId: true,
      document: {
        select: {
          id: true,
          projectId: true,
          project: { select: { status: true, organizationId: true } },
          revisions: { orderBy: { sequence: "desc" }, take: 1, select: { id: true } },
        },
      },
    },
  });
  if (!revision || revision.document.project.organizationId !== user.organizationId) {
    return { error: "Revisão não encontrada." };
  }
  if (!isProjectWritable(revision.document.project.status)) return { error: READONLY_MESSAGE };
  if (revision.document.revisions[0]?.id !== revision.id) {
    return { error: "Só a revisão vigente pode ter o prazo alterado." };
  }
  if (revision.status !== "DRAFT" && revision.status !== "IN_REVIEW") {
    return { error: "O prazo só pode ser alterado em produção ou em análise." };
  }

  const nextDueAt = optDate(formData, "dueAt");
  if (!nextDueAt) return { error: "Informe o novo prazo." };
  if (revision.dueAt && revision.dueAt.getTime() === nextDueAt.getTime()) {
    return { error: "O novo prazo é igual ao atual." };
  }

  // Evento que abriu a etapa atual: o envio, em análise; o cadastro, em produção.
  // Revisão já num pacote mas ainda não enviada não guarda prazo no cadastro.
  const touchesStageEvent = revision.status === "IN_REVIEW" || !revision.milestoneId;
  const stageEvent = !touchesStageEvent ? null : await prisma.documentTransition.findFirst({
    where: {
      revisionId: revision.id,
      action: { in: revision.status === "IN_REVIEW" ? ["SUBMITTED"] : ["CREATED", "REVISED"] },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  await prisma.$transaction([
    prisma.documentRevision.update({ where: { id: revision.id }, data: { dueAt: nextDueAt } }),
    prisma.deadlineChange.create({
      data: {
        revisionId: revision.id,
        fromDate: revision.dueAt,
        toDate: nextDueAt,
        reason: str(formData, "reason") || null,
        changedById: user.id,
      },
    }),
    ...(stageEvent
      ? [prisma.documentTransition.update({ where: { id: stageEvent.id }, data: { dueAt: nextDueAt } })]
      : []),
  ]);

  if (revision.milestoneId) await recomputePackages([revision.milestoneId]);
  await recalculateProjectDRI(revision.document.projectId);

  revalidatePath(`/documents/${revision.document.id}`);
  revalidatePath(`/projects/${revision.document.projectId}/documents`);
  revalidatePath("/documents");
  revalidatePackages(revision.document.projectId);

  return { ok: true, at: Date.now() };
}

export interface DeleteResult {
  ok?: boolean;
  error?: string;
}

/**
 * Exclui o documento inteiro: revisões, passagens e histórico vão junto, e os
 * vínculos com solicitações se desfazem (as solicitações ficam). É a única
 * forma de remover um documento cadastrado por engano.
 */
export async function deleteDocument(formData: FormData): Promise<DeleteResult> {
  const user = await requireRole(["ADMIN", "MANAGER"]);
  const documentId = str(formData, "documentId");
  if (!documentId) return { error: "Documento não identificado." };

  const result = await removeDocument(user, documentId);
  if ("error" in result) return { error: result.error };
  await afterRemoval([result]);
  return { ok: true };
}

type RemovedDocument = { error: string } | { ok: true; projectId: string; milestoneIds: string[] };

/** Núcleo da exclusão: valida, apaga o documento e os PDFs. Sem recálculo. */
async function removeDocument(user: SessionUser, documentId: string): Promise<RemovedDocument> {
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      projectId: true,
      project: { select: { status: true, organizationId: true } },
      revisions: { select: { milestoneId: true } },
    },
  });
  if (!doc || doc.project.organizationId !== user.organizationId) {
    return { error: "Documento não encontrado." };
  }
  if (!isProjectWritable(doc.project.status)) return { error: READONLY_MESSAGE };

  // PDFs das revisões: o registro some em cascata; o blob é apagado aqui.
  const files = await prisma.projectFile.findMany({
    where: { revision: { documentId }, organizationId: user.organizationId },
    select: { pathname: true },
  });
  await prisma.document.delete({ where: { id: documentId } });
  if (files.length) {
    try {
      await del(files.map((f) => f.pathname));
    } catch {
      /* melhor esforço: sobra aparece na rotina de órfãos do /admin */
    }
  }
  return {
    ok: true,
    projectId: doc.projectId,
    milestoneIds: doc.revisions.map((r) => r.milestoneId).filter((m): m is string => m != null),
  };
}

async function afterRemoval(removed: { projectId: string; milestoneIds: string[] }[]) {
  if (!removed.length) return;
  await recomputePackages([...new Set(removed.flatMap((r) => r.milestoneIds))]);
  for (const projectId of new Set(removed.map((r) => r.projectId))) {
    revalidatePackages(projectId);
    revalidatePath(`/projects/${projectId}/documents`);
  }
  revalidatePath("/documents");
  revalidatePath("/my-work");
}

/** Limite por lote: uma ação de servidor não deve passar do tempo da Vercel. */
const BATCH_LIMIT = 200;

export interface BatchState {
  error?: string;
  /** Quantos documentos a ação alcançou. */
  done?: number;
  /** Documentos recusados, com o motivo — os outros seguem. */
  skipped?: { label: string; reason: string }[];
  /** Muda a cada execução: gatilho para a tela limpar a seleção. */
  at?: number;
}

/**
 * Ação em lote sobre os documentos selecionados na lista: parecer (aprova,
 * comenta, reprova, cancela — pelo código escolhido) na revisão vigente, ou
 * exclusão. Cada documento passa pelas MESMAS regras da ação individual; o
 * que não puder receber a ação é pulado e listado, os demais seguem.
 */
export async function batchDocuments(_prev: BatchState, formData: FormData): Promise<BatchState> {
  const op = str(formData, "op");
  const ids = [...new Set(formData.getAll("documentId").map((v) => String(v).trim()).filter(Boolean))];
  if (!ids.length) return { error: "Nenhum documento selecionado." };
  if (ids.length > BATCH_LIMIT) return { error: `Selecione no máximo ${BATCH_LIMIT} documentos por vez.` };

  const user = op === "delete" ? await requireRole(["ADMIN", "MANAGER"]) : await requireWriter();

  // Rótulos para o relatório do que foi pulado (só da própria organização).
  const docs = await prisma.document.findMany({
    where: { id: { in: ids }, project: { organizationId: user.organizationId } },
    select: {
      id: true,
      number: true,
      clientNumber: true,
      name: true,
      revisions: { orderBy: { sequence: "desc" }, take: 1, select: { id: true, name: true, status: true } },
    },
  });
  const byId = new Map(docs.map((d) => [d.id, { ...d, label: d.clientNumber || d.number || d.name }]));
  const skipped: { label: string; reason: string }[] = [];

  if (op === "delete") {
    if (str(formData, "confirm") !== "EXCLUIR") return { error: "Confirme a exclusão." };
    const removed: { projectId: string; milestoneIds: string[] }[] = [];
    for (const id of ids) {
      const d = byId.get(id);
      if (!d) {
        skipped.push({ label: id, reason: "Documento não encontrado." });
        continue;
      }
      const r = await removeDocument(user, id);
      if ("error" in r) skipped.push({ label: d.label, reason: r.error });
      else removed.push(r);
    }
    await afterRemoval(removed);
    return { done: removed.length, skipped, at: Date.now() };
  }

  if (op === "analysis") {
    const analysisCodeId = str(formData, "analysisCodeId");
    if (!analysisCodeId) return { error: "Escolha o parecer." };
    const code = await loadAnalysisCode(user, analysisCodeId);
    if (!code || !code.isActive) return { error: "Código de análise inválido." };
    const comment = str(formData, "comment");
    const occurredAt = str(formData, "occurredAt");

    const applied: { documentId: string; projectId: string; milestoneId: string | null }[] = [];
    for (const id of ids) {
      const d = byId.get(id);
      const rev = d?.revisions[0];
      if (!d || !rev) {
        skipped.push({ label: d?.label ?? id, reason: "Documento sem revisão." });
        continue;
      }
      if (rev.status !== "IN_REVIEW") {
        skipped.push({ label: `${d.label} ${rev.name}`, reason: "Revisão vigente não está em análise." });
        continue;
      }
      const r = await applyAnalysis(user, rev.id, code, comment, occurredAt);
      if ("error" in r) skipped.push({ label: `${d.label} ${rev.name}`, reason: r.error });
      else applied.push(r);
    }
    await afterAnalysis(applied);
    return { done: applied.length, skipped, at: Date.now() };
  }

  return { error: "Ação desconhecida." };
}

/**
 * Corrige as datas de uma revisão: o envio ao contratante ("Emitida em") e o
 * retorno da análise. Só gerente.
 *
 * Existe porque o documento costuma ser cadastrado depois de todo o trâmite
 * ter acontecido: as datas reais vão para o rastreamento e para o Boletim de
 * Medição, e até aqui só podiam ser informadas no momento de cada evento.
 * Toda correção fica registrada em `IssueDateChange` — data vira dinheiro
 * no BM e prazo no painel.
 *
 * Os eventos do trâmite acompanham a correção (envio e parecer), senão as
 * Passagens mostrariam datas diferentes das da revisão.
 */
export async function updateRevisionDates(formData: FormData): Promise<void> {
  const user = await requireRole(["ADMIN", "MANAGER"]);

  const revisionId = str(formData, "revisionId");
  if (!revisionId) return;

  const revision = await prisma.documentRevision.findFirst({
    where: { id: revisionId, document: { project: { organizationId: user.organizationId } } },
    select: {
      id: true,
      status: true,
      issuedAt: true,
      analyzedAt: true,
      inReviewSince: true,
      milestoneId: true,
      documentId: true,
      document: { select: { projectId: true, project: { select: { status: true } } } },
      transitions: {
        orderBy: { createdAt: "asc" },
        select: { id: true, action: true, createdAt: true },
      },
    },
  });
  if (!revision) return;

  const documentId = revision.documentId;
  const back = (error?: string): never =>
    redirect(`/documents/${documentId}${error ? `?error=${encodeURIComponent(error)}` : ""}`);

  if (!isProjectWritable(revision.document.project.status)) back(READONLY_MESSAGE);

  const now = new Date();
  const submitted = revision.transitions.filter((t) => t.action === "SUBMITTED");
  const firstSubmitted = submitted[0] ?? null;
  // Último parecer: é ele que marca o retorno desta revisão.
  const outcome = [...revision.transitions].reverse().find((t) => isOutcomeAction(t.action as DocumentAction)) ?? null;

  /* ----------------------------- envio ----------------------------- */
  const issuedInput = str(formData, "issuedAt");
  let issuedAt = revision.issuedAt;
  if (issuedInput) {
    // Teto: o envio não pode ser posterior ao parecer que a revisão recebeu.
    const ceiling = outcome?.createdAt ?? revision.analyzedAt ?? null;
    const resolved = resolveIssueDate(issuedInput, now, ceiling);
    if ("error" in resolved) back(resolved.error);
    issuedAt = (resolved as { at: Date }).at;
  }

  /* ---------------------------- retorno ---------------------------- */
  const returnInput = str(formData, "analyzedAt");
  let analyzedAt = revision.analyzedAt;
  if (returnInput && revision.analyzedAt) {
    const resolved = resolveActionDate(returnInput, now, issuedAt, "o envio ao contratante");
    if ("error" in resolved) back(resolved.error);
    analyzedAt = (resolved as { at: Date }).at;
  }

  const issuedChanged = issuedAt?.getTime() !== revision.issuedAt?.getTime();
  const returnChanged = analyzedAt?.getTime() !== revision.analyzedAt?.getTime();
  if (!issuedChanged && !returnChanged) back();

  const reason = str(formData, "reason") || null;
  const ops: Prisma.PrismaPromise<unknown>[] = [];

  ops.push(
    prisma.documentRevision.update({
      where: { id: revision.id },
      data: {
        ...(issuedChanged ? { issuedAt } : {}),
        ...(returnChanged ? { analyzedAt } : {}),
        // Uma única análise aberta: ela começou nesse envio.
        ...(issuedChanged && revision.status === "IN_REVIEW" && submitted.length === 1
          ? { inReviewSince: issuedAt }
          : {}),
      },
    }),
  );

  if (issuedChanged && issuedAt) {
    ops.push(
      prisma.issueDateChange.create({
        data: {
          revisionId: revision.id,
          field: "ISSUE",
          fromDate: revision.issuedAt,
          toDate: issuedAt,
          reason,
          changedById: user.id,
          changedByName: user.name,
        },
      }),
    );
    if (firstSubmitted) {
      ops.push(
        prisma.documentTransition.update({ where: { id: firstSubmitted.id }, data: { createdAt: issuedAt } }),
      );
    }
    // Cadastro gravado depois do envio informado recua para antes dele, para
    // a ordem do histórico não inverter.
    const backdated = revision.transitions
      .filter((t) => isRegistrationEvent(t.action as DocumentAction) && t.createdAt.getTime() >= issuedAt.getTime())
      .map((t) => t.id);
    if (backdated.length) {
      ops.push(
        prisma.documentTransition.updateMany({
          where: { id: { in: backdated } },
          data: { createdAt: new Date(issuedAt.getTime() - 1000) },
        }),
      );
    }
  }

  if (returnChanged && analyzedAt) {
    ops.push(
      prisma.issueDateChange.create({
        data: {
          revisionId: revision.id,
          field: "ANALYSIS",
          fromDate: revision.analyzedAt,
          toDate: analyzedAt,
          reason,
          changedById: user.id,
          changedByName: user.name,
        },
      }),
    );
    if (outcome) {
      ops.push(
        prisma.documentTransition.update({
          where: { id: outcome.id },
          data: { createdAt: analyzedAt, daysInPreviousStage: daysBetween(analyzedAt, issuedAt) },
        }),
      );
    }
  }

  await prisma.$transaction(ops);
  await recomputePackages([revision.milestoneId]);
  await syncActivityOfDocument(revision.documentId).catch(() => undefined);
  await recalculateProjectDRI(revision.document.projectId);

  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${revision.document.projectId}/documents`);
  revalidatePath("/documents");
  revalidatePath("/measurements");
  revalidatePath("/measurements/documents");
}


/**
 * Entrega a emissão final direta ao cliente (R00 ou numérica depois da
 * aprovação): sem análise, sem ciclo interno e sem trava; exige o PDF e o
 * arquivo original e o tipo de emissão do cliente. Nada por e-mail: o cliente
 * recebe no sistema. A revisão fica como aprovada (versão final).
 */
export async function deliverRevision(_prev: TransitionState, formData: FormData): Promise<TransitionState> {
  const user = await requireWriter();
  const revisionId = str(formData, "revisionId");
  const revision = revisionId
    ? await prisma.documentRevision.findFirst({
        where: { id: revisionId, document: { project: { organizationId: user.organizationId } } },
        select: {
          id: true,
          name: true,
          status: true,
          round: true,
          directIssue: true,
          fileVersion: true,
          milestoneId: true,
          updatedAt: true,
          productionProgress: true,
          document: {
            select: {
              id: true,
              type: true,
              responsibleId: true,
              projectId: true,
              project: { select: { status: true, clientId: true } },
            },
          },
        },
      })
    : null;
  if (!revision || !(await canSeeProject(user, revision.document.projectId))) return { error: "Revisão não encontrada." };
  if (!isProjectWritable(revision.document.project.status)) return { error: READONLY_MESSAGE };

  const files = await prisma.projectFile.findMany({
    where: { revisionId: revision.id, revisionRole: { in: ["ISSUE", "ORIGINAL"] } },
    select: { revisionRole: true, revisionRound: true },
  });
  const err = deliverError(
    { status: revision.status, directIssue: revision.directIssue },
    {
      userId: user.id,
      isManager: canManageProjects(user),
      isResponsible: revision.document.responsibleId === user.id,
      isExecutive: user.role === "EXECUTIVE",
    },
    {
      hasPdf: files.some((f) => f.revisionRole === "ISSUE" && f.revisionRound === revision.fileVersion),
      hasOriginal: files.some((f) => f.revisionRole === "ORIGINAL"),
    },
  );
  if (err) return { error: err };

  const issueType = await resolveIssueType(
    revision.document.project.clientId,
    revision.name,
    revision.document.type,
    str(formData, "issueTypeId"),
  );
  if ("error" in issueType) return { error: issueType.error };

  const when = resolveActionDate(str(formData, "occurredAt"), new Date(), null, "o cadastro");
  if ("error" in when) return { error: when.error };
  const at = when.at;

  await prisma.$transaction([
    prisma.documentTransition.create({
      data: {
        revisionId: revision.id,
        action: "DELIVERED",
        fromStatus: "DRAFT",
        toStatus: "APPROVED",
        round: revision.round,
        actorId: user.id,
        actorName: user.name,
        comment: str(formData, "comment") || null,
        daysInPreviousStage: daysBetween(at, revision.updatedAt),
        createdAt: at,
      },
    }),
    prisma.documentRevision.update({
      where: { id: revision.id },
      data: {
        status: "APPROVED",
        issuedAt: at,
        analyzedAt: at,
        inReviewSince: null,
        productionProgress: 100,
        progressUpdatedAt: at,
        ...(issueType.value
          ? { issueTypeId: issueType.value.id, issueTypeCode: issueType.value.code, issueTypeName: issueType.value.description }
          : {}),
      },
    }),
  ]);

  await recomputePackages([revision.milestoneId]);
  await syncActivityOfDocument(revision.document.id).catch(() => undefined);
  await recalculateProjectDRI(revision.document.projectId);
  revalidatePath(`/documents/${revision.document.id}`);
  revalidatePath(`/projects/${revision.document.projectId}/documents`);
  revalidatePath("/documents");
  revalidatePackages(revision.document.projectId);
  return { ok: true };
}
