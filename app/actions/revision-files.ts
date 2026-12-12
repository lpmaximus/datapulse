"use server";

import { revalidatePath } from "next/cache";
import { del, head } from "@vercel/blob";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/authz";
import { remainingFor, sha256OfBlob } from "@/lib/server/files";
import { parseRole, revisionFileGate } from "@/lib/server/revision-files";
import { MAX_FILE_BYTES, baseContentType, formatBytes, isBlobPathnameFor, quotaMessage } from "@/lib/files";
import {
  REVISION_FILE_CONTENT_TYPE,
  contentTypeFor,
  revisionBlobName,
  revisionFileKind,
  revisionFileTitle,
} from "@/lib/revision-files";

export interface RevisionFileState {
  ok?: boolean;
  error?: string;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

async function tryDel(pathname: string) {
  try {
    await del(pathname);
  } catch {
    /* melhor esforço: o arquivo órfão aparece na rotina de órfãos do /admin */
  }
}

function revalidateDocument(documentId: string, projectId: string) {
  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/projects/${projectId}/documents`);
}

/**
 * Registra o PDF que o navegador acabou de enviar ao Blob como PDF da revisão
 * (ISSUE) ou PDF comentado da passagem atual (COMMENTED). Tamanho, tipo e hash
 * vêm do próprio blob. Troca (revisão em produção / análise em curso) apaga o
 * anterior só depois de o novo estar registrado.
 */
export async function registerRevisionFile(formData: FormData): Promise<RevisionFileState> {
  const me = await requireWriter();
  const role = parseRole(str(formData, "role"));
  const revisionId = str(formData, "revisionId");
  const pathname = str(formData, "pathname");
  if (!role || !revisionId || !pathname) return { error: "Envio incompleto." };

  const gate = await revisionFileGate(me, revisionId, role, "attach");
  if (!gate.decision.ok || !gate.revision) return { error: gate.decision.ok ? "Revisão não encontrada." : gate.decision.error };
  const { revision, round, existing, newVersion } = gate;
  const projectId = revision.document.projectId;

  // Só caminhos deste projeto e com o nome reservado a esta revisão.
  const expectedStart = `projetos/${projectId}/${revisionBlobName(revision.id, role, "")}`;
  if (!isBlobPathnameFor(projectId, pathname) || !pathname.startsWith(expectedStart)) {
    return { error: "Destino do arquivo inválido." };
  }
  if (await prisma.projectFile.findUnique({ where: { pathname }, select: { id: true } })) {
    return { error: "Este arquivo já foi registrado." };
  }

  const discard = async (error: string): Promise<RevisionFileState> => {
    await tryDel(pathname);
    return { error };
  };

  let blob;
  try {
    blob = await head(pathname);
  } catch {
    return { error: "Arquivo não encontrado no armazenamento. Tente enviar de novo." };
  }
  if (blob.size > MAX_FILE_BYTES) return discard(`Arquivo acima de ${formatBytes(MAX_FILE_BYTES)}.`);
  if (role !== "ORIGINAL" && baseContentType(blob.contentType) !== REVISION_FILE_CONTENT_TYPE) {
    return discard("Envie um arquivo PDF.");
  }
  const remaining = await remainingFor(me.organizationId);
  if (blob.size > remaining.bytes) return discard(quotaMessage(remaining.scope));

  let sha256: string | null = null;
  try {
    sha256 = await sha256OfBlob(pathname);
  } catch {
    sha256 = null;
  }
  if (!sha256) return { error: "Não foi possível ler o arquivo enviado. Tente de novo." };

  const fileName = (str(formData, "fileName") || pathname.split("/").pop() || "arquivo").slice(0, 200);
  try {
    await prisma.$transaction([
      ...(existing ? [prisma.projectFile.delete({ where: { id: existing.id } })] : []),
      prisma.projectFile.create({
        data: {
          organizationId: me.organizationId,
          projectId,
          title: revisionFileTitle(revision.document, revision.name, role, round),
          kind: revisionFileKind(role),
          pathname,
          fileName,
          contentType: contentTypeFor(role),
          sizeBytes: blob.size,
          sha256,
          uploadedById: me.id,
          revisionId: revision.id,
          revisionRole: role,
          revisionRound: round,
        },
      }),
      ...(newVersion
        ? [prisma.documentRevision.update({ where: { id: revision.id }, data: { fileVersion: round } })]
        : []),
    ]);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return discard("Outro arquivo acabou de ser anexado a esta revisão. Recarregue a tela.");
    }
    return discard("Não foi possível registrar o arquivo.");
  }
  if (existing) await tryDel(existing.pathname);

  revalidateDocument(revision.document.id, projectId);
  return { ok: true };
}

/** Remove o PDF da revisão (só em produção) ou o comentado (só antes do parecer). */
export async function removeRevisionFile(formData: FormData): Promise<RevisionFileState> {
  const me = await requireWriter();
  const role = parseRole(str(formData, "role"));
  const revisionId = str(formData, "revisionId");
  if (!role || !revisionId) return { error: "Arquivo não identificado." };

  const gate = await revisionFileGate(me, revisionId, role, "remove");
  if (!gate.decision.ok || !gate.revision || !gate.existing) {
    return { error: gate.decision.ok ? "Arquivo não encontrado." : gate.decision.error };
  }
  // Blob primeiro: se falhar, o registro continua e dá para repetir.
  try {
    await del(gate.existing.pathname);
  } catch {
    return { error: "Não foi possível excluir o arquivo do armazenamento. Tente de novo." };
  }
  await prisma.projectFile.deleteMany({ where: { id: gate.existing.id, organizationId: me.organizationId } });
  revalidateDocument(gate.revision.document.id, gate.revision.document.projectId);
  return { ok: true };
}
