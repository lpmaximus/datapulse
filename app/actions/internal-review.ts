"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { canManageProjects, requireRole, requireWriter } from "@/lib/authz";
import type { SessionUser } from "@/lib/session";
import { isProjectWritable, READONLY_MESSAGE } from "@/lib/tasks";
import { canSeeProject } from "@/lib/server/project-access";
import { resolveActionDate } from "@/lib/documents";
import { recalculateProjectDRI } from "@/lib/server/dri-service";
import { blockersForRelease, blockersForVerification } from "@/lib/markups";
import {
  checklistComplete,
  checklistFor,
  parseChecklistItems,
  selfReviewStartError,
  sendToVerificationError,
  verifierOpinionError,
  waiveCycleError,
  type CycleActor,
  type InternalStage,
} from "@/lib/revision-lifecycle";

/**
 * Ciclo interno da revisão (fluxo de 12/12): autorrevisão do projetista (P1),
 * verificação independente (P2, outra pessoa) e parecer do revisor. Regras
 * puras em lib/revision-lifecycle.ts; travas por pendência em lib/markups.ts.
 */

export interface CycleState {
  error?: string;
  ok?: boolean;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

const SELECT = {
  id: true,
  name: true,
  status: true,
  internalReview: true,
  internalStage: true,
  internalRound: true,
  fileVersion: true,
  selfReviewedById: true,
  selfReviewFileId: true,
  verifierId: true,
  document: {
    select: {
      id: true,
      type: true,
      responsibleId: true,
      projectId: true,
      project: { select: { status: true, organizationId: true } },
    },
  },
} as const;

async function load(user: SessionUser, revisionId: string) {
  if (!revisionId) return null;
  const r = await prisma.documentRevision.findFirst({
    where: { id: revisionId, document: { project: { organizationId: user.organizationId } } },
    select: SELECT,
  });
  if (!r || !(await canSeeProject(user, r.document.projectId))) return null;
  return r;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

function actorOf(user: SessionUser, r: Loaded): CycleActor {
  return {
    userId: user.id,
    isManager: canManageProjects(user),
    isResponsible: r.document.responsibleId === user.id,
    isExecutive: user.role === "EXECUTIVE",
  };
}

function cycle(r: Loaded) {
  return {
    status: r.status,
    internalReview: r.internalReview,
    internalStage: r.internalStage as InternalStage | null,
    selfReviewedById: r.selfReviewedById,
    verifierId: r.verifierId,
  };
}

async function currentIssueFile(r: Loaded) {
  return prisma.projectFile.findFirst({
    where: { revisionId: r.id, revisionRole: "ISSUE", revisionRound: r.fileVersion },
    select: { id: true },
  });
}

async function documentMarkups(documentId: string) {
  return prisma.documentMarkup.findMany({
    where: { revision: { documentId } },
    select: { color: true, status: true, origin: true, revisionId: true },
  });
}

function done(r: Loaded) {
  revalidatePath(`/documents/${r.document.id}`);
  revalidatePath(`/projects/${r.document.projectId}/documents`);
  revalidatePath("/my-work");
}

/** P1 inicia a autorrevisão: exige o PDF da revisão anexado. */
export async function startSelfReview(_prev: CycleState, fd: FormData): Promise<CycleState> {
  const me = await requireWriter();
  const r = await load(me, str(fd, "revisionId"));
  if (!r) return { error: "Revisão não encontrada." };
  if (!isProjectWritable(r.document.project.status)) return { error: READONLY_MESSAGE };
  const file = await currentIssueFile(r);
  const err = selfReviewStartError(cycle(r), actorOf(me, r), file != null);
  if (err) return { error: err };
  const now = new Date();
  await prisma.$transaction([
    prisma.documentRevision.update({ where: { id: r.id }, data: { internalStage: "SELF_REVIEW" } }),
    prisma.documentTransition.create({
      data: {
        revisionId: r.id,
        action: "SELF_REVIEW_STARTED",
        fromStatus: "DRAFT",
        toStatus: "DRAFT",
        round: r.internalRound,
        actorId: me.id,
        actorName: me.name,
        createdAt: now,
      },
    }),
  ]);
  done(r);
  return { ok: true };
}

/**
 * P1 conclui a autorrevisão (checklist + confirmação) e envia ao verificador.
 * Trava: nenhuma pendência com o projetista e as da autorrevisão encerradas.
 * Depois de uma reprovação, exige uma versão nova do PDF.
 */
export async function sendToVerification(_prev: CycleState, fd: FormData): Promise<CycleState> {
  const me = await requireWriter();
  const r = await load(me, str(fd, "revisionId"));
  if (!r) return { error: "Revisão não encontrada." };
  if (!isProjectWritable(r.document.project.status)) return { error: READONLY_MESSAGE };

  const [file, templates, markups] = await Promise.all([
    currentIssueFile(r),
    prisma.checklistTemplate.findMany({
      where: { organizationId: me.organizationId },
      select: { documentType: true, items: true },
    }),
    documentMarkups(r.document.id),
  ]);
  if (!file) return { error: "A revisão está sem o PDF." };
  const items = checklistFor(templates, r.document.type);
  const checked = fd.getAll("checklist");

  const verifierId = str(fd, "verifierId") || null;
  const verifier = verifierId
    ? await prisma.user.findFirst({
        where: {
          id: verifierId,
          organizationId: me.organizationId,
          isActive: true,
          role: { in: ["ADMIN", "MANAGER", "SPECIALIST"] },
        },
        select: { id: true, name: true },
      })
    : null;
  if (verifierId && !verifier) return { error: "Verificador inválido." };

  const err = sendToVerificationError(cycle(r), actorOf(me, r), {
    verifierId,
    p1Ids: [r.document.responsibleId, me.id],
    checklistOk: checklistComplete(items, checked),
    confirmed: fd.get("confirm") === "on",
    blockers: blockersForVerification(markups, r.id).length,
    // Reprovada: o PDF verificado da última vez não pode voltar igual.
    needsNewFile: r.internalRound > 0 && r.selfReviewFileId === file.id,
  });
  if (err) return { error: err };

  const now = new Date();
  const round = r.internalRound + 1;
  await prisma.$transaction([
    prisma.documentRevision.update({
      where: { id: r.id },
      data: {
        internalStage: "VERIFICATION",
        internalRound: round,
        verifierId: verifier!.id,
        verifierName: verifier!.name,
        selfReviewedAt: now,
        selfReviewedById: me.id,
        selfReviewedByName: me.name,
        selfReviewChecklist: { items, checked: items.map((_, i) => checked.map(String).includes(String(i))) },
        selfReviewFileId: file.id,
        verifiedAt: null,
        verifiedFileId: null,
      },
    }),
    prisma.documentTransition.create({
      data: {
        revisionId: r.id,
        action: "SENT_TO_VERIFICATION",
        fromStatus: "DRAFT",
        toStatus: "DRAFT",
        round,
        actorId: me.id,
        actorName: me.name,
        assignedToId: verifier!.id,
        assignedToName: verifier!.name,
        comment: str(fd, "comment") || null,
        createdAt: now,
      },
    }),
    // Pendências da verificação já respondidas voltam ao verificador.
    prisma.documentMarkup.updateMany({
      where: { revisionId: r.id, origin: "VERIFICATION", status: "ANSWERED" },
      data: { status: "AWAITING_RECHECK" },
    }),
  ]);
  done(r);
  return { ok: true };
}

/**
 * Parecer do revisor (P2): aprova (revisão pronta para o cliente; trava se
 * houver pendência interna não resolvida) ou reprova (volta à autorrevisão).
 */
export async function giveVerifierOpinion(_prev: CycleState, fd: FormData): Promise<CycleState> {
  const me = await requireWriter();
  const r = await load(me, str(fd, "revisionId"));
  if (!r) return { error: "Revisão não encontrada." };
  if (!isProjectWritable(r.document.project.status)) return { error: READONLY_MESSAGE };
  const decision = str(fd, "decision");
  if (decision !== "APPROVE" && decision !== "REJECT") return { error: "Escolha aprovar ou reprovar." };
  const approve = decision === "APPROVE";
  const comment = str(fd, "comment");

  const [markups, file] = await Promise.all([documentMarkups(r.document.id), currentIssueFile(r)]);
  const err = verifierOpinionError(cycle(r), actorOf(me, r), {
    approve,
    blockers: blockersForRelease(markups, r.id).length,
    p1Ids: [r.document.responsibleId, r.selfReviewedById],
    comment,
  });
  if (err) return { error: err };

  const now = new Date();
  await prisma.$transaction([
    prisma.documentRevision.update({
      where: { id: r.id },
      data: approve
        ? { internalStage: "VERIFIED", verifiedAt: now, verifiedFileId: file?.id ?? null }
        : { internalStage: "SELF_REVIEW" },
    }),
    prisma.documentTransition.create({
      data: {
        revisionId: r.id,
        action: approve ? "VERIFICATION_APPROVED" : "VERIFICATION_REJECTED",
        fromStatus: "DRAFT",
        toStatus: "DRAFT",
        round: r.internalRound,
        actorId: me.id,
        actorName: me.name,
        comment: comment || null,
        createdAt: now,
      },
    }),
  ]);
  await recalculateProjectDRI(r.document.projectId);
  done(r);
  return { ok: true };
}

/**
 * Gerente dispensa o ciclo interno de uma revisão que já está nele (ex.: projeto
 * em andamento lançado depois da revisão criada). A revisão passa a seguir sem
 * autorrevisão/verificação e pode ser enviada ao cliente. Fica no histórico.
 */
export async function waiveInternalCycle(_prev: CycleState, fd: FormData): Promise<CycleState> {
  const me = await requireWriter();
  const r = await load(me, str(fd, "revisionId"));
  if (!r) return { error: "Revisão não encontrada." };
  if (!isProjectWritable(r.document.project.status)) return { error: READONLY_MESSAGE };
  const reason = str(fd, "reason");
  const err = waiveCycleError(cycle(r), actorOf(me, r), reason);
  if (err) return { error: err };
  // Data da dispensa: hoje, ou uma data passada informada (projeto lançado em andamento).
  const when = resolveActionDate(str(fd, "occurredAt"), new Date(), null);
  if ("error" in when) return { error: when.error };
  await prisma.$transaction([
    prisma.documentRevision.update({
      where: { id: r.id },
      data: { internalReview: false, internalStage: null },
    }),
    prisma.documentTransition.create({
      data: {
        revisionId: r.id,
        action: "INTERNAL_CYCLE_WAIVED",
        fromStatus: "DRAFT",
        toStatus: "DRAFT",
        round: r.internalRound,
        actorId: me.id,
        actorName: me.name,
        comment: reason.slice(0, 500),
        createdAt: when.at,
      },
    }),
  ]);
  await recalculateProjectDRI(r.document.projectId);
  done(r);
  return { ok: true };
}

/* ---------------------- checklist da autorrevisão ---------------------- */

/** Grava (ou apaga, com a lista vazia) o checklist de um tipo de documento. */
export async function saveChecklistTemplate(_prev: CycleState, fd: FormData): Promise<CycleState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const documentType = str(fd, "documentType").slice(0, 120);
  const items = parseChecklistItems(fd.get("items"));
  const key = { organizationId_documentType: { organizationId: me.organizationId, documentType } };
  if (items.length === 0) {
    await prisma.checklistTemplate.deleteMany({ where: { organizationId: me.organizationId, documentType } });
  } else {
    await prisma.checklistTemplate.upsert({
      where: key,
      create: { organizationId: me.organizationId, documentType, items },
      update: { items },
    });
  }
  revalidatePath("/settings/registers/checklists");
  return { ok: true };
}
