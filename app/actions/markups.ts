"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/authz";
import { actorFor, currentRevisionOf, loadMarkup, loadMarkupRevision } from "@/lib/server/markups";
import { currentAnalystId } from "@/lib/delegation";
import {
  canAnswerMarkup,
  canEditMarkup,
  canRecheckMarkup,
  cleanComment,
  markingOrigin,
  parseAnswer,
  parseVerdict,
  statusAfterRecheck,
  isIssueColor,
  nextMarkupNumber,
  parseColor,
  parseLineStyle,
  parseStrokeWidth,
  parseGeometry,
  parseKind,
  type MarkupOrigin,
} from "@/lib/markups";

export interface MarkupState {
  ok?: boolean;
  error?: string;
  id?: string;
  number?: number | null;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function revalidate(documentId: string, projectId: string, fileId: string) {
  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${projectId}/files/${fileId}`);
}

const NOT_FOUND = "Marcação ou revisão não encontrada (ou o projeto está somente leitura).";

/** Nova marcação sobre o PDF da emissão da revisão. */
export async function createMarkup(formData: FormData): Promise<MarkupState> {
  const me = await requireWriter();
  const revision = await loadMarkupRevision(me, str(formData, "revisionId"));
  if (!revision) return { error: NOT_FOUND };
  // A origem sai da etapa: autorrevisão (P1), verificação (P2) ou análise do cliente.
  const origin = markingOrigin(revision, actorFor(me, revision));
  if (!origin) {
    return {
      error:
        "Marca quem está com a revisão agora: o projetista na autorrevisão, o verificador na verificação, o analista na análise do cliente (ou o gerente).",
    };
  }
  const kind = parseKind(str(formData, "kind"));
  if (!kind) return { error: "Ferramenta inválida." };
  const geometry = parseGeometry(kind, str(formData, "geometry"));
  if (!geometry) return { error: "Desenho inválido. Arraste para marcar a área." };
  const page = Number(str(formData, "page"));
  if (!Number.isInteger(page) || page < 1 || page > 10_000) return { error: "Página inválida." };
  // Cor = situação: vermelho/azul são pendência (número + comentário);
  // amarelo/verde são indicação (sem número; comentário só em texto/seta com texto).
  const color = parseColor(str(formData, "color")) ?? "RED";
  const strokeWidth = parseStrokeWidth(kind, str(formData, "strokeWidth"));
  const lineStyle = parseLineStyle(str(formData, "lineStyle")) ?? "SOLID";
  const issue = isIssueColor(color);
  const needsText = issue || kind === "TEXT" || kind === "CALLOUT";
  const comment = cleanComment(formData.get("comment")) ?? (needsText ? null : "");
  if (comment === null) return { error: "Escreva o comentário da marcação." };

  const file = await prisma.projectFile.findFirst({
    where: { revisionId: revision.id, revisionRole: "ISSUE", revisionRound: revision.fileVersion, organizationId: me.organizationId },
    select: { id: true },
  });
  if (!file) return { error: "Esta revisão não tem PDF anexado." };

  // Número sequencial; numa corrida rara, a unicidade recusa e tentamos de novo.
  for (let attempt = 0; attempt < 3; attempt++) {
    const used = await prisma.documentMarkup.findMany({ where: { revisionId: revision.id }, select: { number: true } });
    const number = issue ? nextMarkupNumber(used.map((u) => u.number)) : null;
    try {
      const created = await prisma.documentMarkup.create({
        data: {
          organizationId: me.organizationId,
          revisionId: revision.id,
          fileId: file.id,
          round: Math.max(1, revision.round),
          number,
          page,
          kind,
          color,
          strokeWidth,
          lineStyle,
          geometry,
          comment,
          authorId: me.id,
          authorName: me.name,
          origin,
          internalRound: revision.internalRound,
        },
        select: { id: true },
      });
      revalidate(revision.document.id, revision.document.projectId, file.id);
      return { ok: true, id: created.id, number };
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    }
  }
  return { error: "Não foi possível numerar a marcação. Tente de novo." };
}

/**
 * Ajusta a marcação (autor ou gerente, só antes do parecer). Atualiza apenas
 * os campos enviados: comentário, cor, espessura, tipo de linha e geometria
 * (mover; redimensionar a caixa do texto com seta). A cor muda só dentro da
 * mesma categoria (vermelho ↔ azul, amarelo ↔ verde): trocar pendência por
 * indicação exige apagar e marcar de novo, para a numeração não ter buracos.
 */
export async function updateMarkup(formData: FormData): Promise<MarkupState> {
  const me = await requireWriter();
  const found = await loadMarkup(me, str(formData, "markupId"));
  if (!found) return { error: NOT_FOUND };
  const { markup, revision } = found;
  if (!canEditMarkup(revision, { ...actorFor(me, revision), isAuthor: markup.authorId === me.id }, markup.origin as MarkupOrigin)) {
    return { error: "A marcação só muda enquanto a etapa em que foi feita está aberta, pelo autor ou pelo gerente." };
  }
  const data: Prisma.DocumentMarkupUpdateManyMutationInput = {};

  if (formData.has("color")) {
    const color = parseColor(str(formData, "color"));
    if (!color) return { error: "Cor inválida." };
    if (isIssueColor(color) !== isIssueColor(markup.color)) {
      return { error: "Pendência (vermelho/azul) e indicação (amarelo/verde) não se trocam: remova e marque de novo." };
    }
    data.color = color;
  }
  if (formData.has("comment")) {
    const color = (data.color as typeof markup.color | undefined) ?? markup.color;
    const needsText = isIssueColor(color) || markup.kind === "TEXT" || markup.kind === "CALLOUT";
    const comment = cleanComment(formData.get("comment")) ?? (needsText ? null : "");
    if (comment === null) return { error: "O comentário não pode ficar vazio." };
    data.comment = comment;
  }
  if (str(formData, "strokeWidth")) data.strokeWidth = parseStrokeWidth(markup.kind, str(formData, "strokeWidth"));
  if (formData.has("lineStyle")) {
    const ls = parseLineStyle(str(formData, "lineStyle"));
    if (!ls) return { error: "Tipo de linha inválido." };
    data.lineStyle = ls;
  }
  if (formData.has("geometry")) {
    const geometry = parseGeometry(markup.kind, str(formData, "geometry"));
    if (!geometry) return { error: "Posição inválida." };
    data.geometry = geometry;
  }
  if (Object.keys(data).length === 0) return { ok: true };

  await prisma.documentMarkup.updateMany({ where: { id: markup.id, organizationId: me.organizationId }, data });
  revalidate(revision.document.id, revision.document.projectId, markup.fileId);
  return { ok: true };
}

/** Remove a marcação (autor ou gerente, até o parecer). */
export async function deleteMarkup(formData: FormData): Promise<MarkupState> {
  const me = await requireWriter();
  const found = await loadMarkup(me, str(formData, "markupId"));
  if (!found) return { error: NOT_FOUND };
  const { markup, revision } = found;
  if (!canEditMarkup(revision, { ...actorFor(me, revision), isAuthor: markup.authorId === me.id }, markup.origin as MarkupOrigin)) {
    return { error: "Depois que a etapa fecha a marcação não pode ser removida." };
  }
  await prisma.documentMarkup.deleteMany({ where: { id: markup.id, organizationId: me.organizationId } });
  revalidate(revision.document.id, revision.document.projectId, markup.fileId);
  return { ok: true };
}

/**
 * Resposta do projetista (P1) à pendência: Em correção, ou Respondida
 * (implementada / não implementada, esta com justificativa). Responder não
 * encerra: quem achou confere (recheckMarkup).
 */
export async function answerMarkup(formData: FormData): Promise<MarkupState> {
  const me = await requireWriter();
  const found = await loadMarkup(me, str(formData, "markupId"));
  if (!found) return { error: NOT_FOUND };
  const { markup, revision } = found;
  if (!isIssueColor(markup.color)) return { error: "Indicação (amarelo/verde) não é pendência: não recebe resposta." };
  const m = { origin: markup.origin as MarkupOrigin, status: markup.status };
  if (!canAnswerMarkup(m, revision, actorFor(me, revision))) {
    return {
      error:
        "O projetista do documento (ou o gerente) responde: as pendências internas durante a autorrevisão; as do cliente depois do parecer.",
    };
  }
  const choice = parseAnswer(str(formData, "answer"));
  if (!choice) return { error: "Escolha: em correção, implementada ou não implementada." };
  const reply = cleanComment(formData.get("reply"));
  if (choice === "NOT_IMPLEMENTED" && !reply) return { error: "Justifique por que não foi implementada." };
  await prisma.documentMarkup.updateMany({
    where: { id: markup.id, organizationId: me.organizationId },
    data:
      choice === "IN_CORRECTION"
        ? { status: "IN_CORRECTION", answer: null, reply, repliedById: me.id, repliedByName: me.name, repliedAt: new Date() }
        : { status: "ANSWERED", answer: choice, reply, repliedById: me.id, repliedByName: me.name, repliedAt: new Date() },
  });
  revalidate(revision.document.id, revision.document.projectId, markup.fileId);
  return { ok: true };
}

/**
 * Conferência por quem achou: encerra (correção confirmada), reabre (volta ao
 * projetista) ou aceita como desvio (com justificativa; libera a emissão).
 */
export async function recheckMarkup(formData: FormData): Promise<MarkupState> {
  const me = await requireWriter();
  const found = await loadMarkup(me, str(formData, "markupId"));
  if (!found) return { error: NOT_FOUND };
  const { markup, revision } = found;
  if (!isIssueColor(markup.color)) return { error: "Indicação (amarelo/verde) não é pendência." };
  const verdict = parseVerdict(str(formData, "verdict"));
  if (!verdict) return { error: "Escolha: encerrar, reabrir ou aceitar como desvio." };
  const note = cleanComment(formData.get("note"));
  if (verdict !== "CLOSE" && !note) {
    return { error: verdict === "REOPEN" ? "Diga o que ainda falta corrigir." : "Justifique a aceitação como desvio." };
  }
  const current = await currentRevisionOf(revision.document.id);
  const actor = actorFor(me, revision);
  const allowed = canRecheckMarkup(
    { origin: markup.origin as MarkupOrigin, status: markup.status },
    revision,
    {
      status: current?.status ?? revision.status,
      internalStage: current?.internalStage ?? null,
      sameRevision: current?.id === revision.id,
      isCurrentAnalyst:
        current != null &&
        currentAnalystId({ specialistId: current.specialistId, responsibleId: revision.document.responsibleId }) === me.id,
    },
    actor,
  );
  if (!allowed) {
    return {
      error:
        "Confere quem achou a pendência: o projetista as da autorrevisão, o verificador as da verificação, o analista do cliente as do cliente (ou o gerente).",
    };
  }
  const next = statusAfterRecheck(markup.status, verdict);
  if (!next) return { error: "Só se encerra ou reabre uma pendência já respondida pelo projetista." };
  await prisma.documentMarkup.updateMany({
    where: { id: markup.id, organizationId: me.organizationId },
    data: { status: next, checkedById: me.id, checkedByName: me.name, checkedAt: new Date(), checkNote: note },
  });
  revalidate(revision.document.id, revision.document.projectId, markup.fileId);
  return { ok: true };
}
