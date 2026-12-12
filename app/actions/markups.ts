"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/authz";
import { actorFor, loadMarkup, loadMarkupRevision } from "@/lib/server/markups";
import {
  canCreateMarkup,
  canEditMarkup,
  canReplyMarkup,
  cleanComment,
  isIssueColor,
  nextMarkupNumber,
  parseColor,
  parseLineStyle,
  parseStrokeWidth,
  parseGeometry,
  parseKind,
  parseReplyStatus,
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
  if (!canCreateMarkup(revision.status, actorFor(me, revision))) {
    return { error: "Só o analista da revisão ou o gerente marcam, e só enquanto a revisão está em análise." };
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
    where: { revisionId: revision.id, revisionRole: "ISSUE", revisionRound: 0, organizationId: me.organizationId },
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
  if (!canEditMarkup(revision.status, { ...actorFor(me, revision), isAuthor: markup.authorId === me.id })) {
    return { error: "Depois do parecer a marcação não muda; só o autor ou o gerente ajustam antes disso." };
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
  if (!canEditMarkup(revision.status, { ...actorFor(me, revision), isAuthor: markup.authorId === me.id })) {
    return { error: "Depois do parecer a marcação não pode ser removida." };
  }
  await prisma.documentMarkup.deleteMany({ where: { id: markup.id, organizationId: me.organizationId } });
  revalidate(revision.document.id, revision.document.projectId, markup.fileId);
  return { ok: true };
}

/** Resposta da projetista: Atendida / Não atendida + texto (depois do parecer). */
export async function replyMarkup(formData: FormData): Promise<MarkupState> {
  const me = await requireWriter();
  const found = await loadMarkup(me, str(formData, "markupId"));
  if (!found) return { error: NOT_FOUND };
  const { markup, revision } = found;
  if (!isIssueColor(markup.color)) return { error: "Indicação (amarelo/verde) não é pendência: não recebe resposta." };
  if (!canReplyMarkup(revision.status, actorFor(me, revision))) {
    return { error: "A projetista do documento (ou o gerente) responde depois do parecer." };
  }
  const status = parseReplyStatus(str(formData, "status"));
  if (!status) return { error: "Escolha Atendida ou Não atendida." };
  const reply = cleanComment(formData.get("reply"));
  if (status === "NOT_ADDRESSED" && !reply) return { error: "Explique por que não foi atendida." };
  await prisma.documentMarkup.updateMany({
    where: { id: markup.id, organizationId: me.organizationId },
    data:
      status === "OPEN"
        ? { status, reply: null, repliedById: null, repliedByName: null, repliedAt: null }
        : { status, reply, repliedById: me.id, repliedByName: me.name, repliedAt: new Date() },
  });
  revalidate(revision.document.id, revision.document.projectId, markup.fileId);
  return { ok: true };
}
