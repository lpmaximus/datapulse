import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getCurrentUser } from "@/lib/session";
import { canManageProjects } from "@/lib/authz";
import { projectIsWritable, READONLY_MESSAGE } from "@/lib/server/project-guard";
import { remainingFor } from "@/lib/server/files";
import { ALLOWED_CONTENT_TYPES, MAX_FILE_BYTES, isBlobPathnameFor, quotaMessage } from "@/lib/files";
import { REVISION_FILE_CONTENT_TYPE } from "@/lib/revision-files";
import { parseRole, revisionFileGate } from "@/lib/server/revision-files";

/**
 * Emite o token para o navegador enviar o arquivo direto ao Blob (sem passar
 * pelo limite de 4,5 MB do corpo de uma função). Toda a autorização acontece
 * aqui, antes do token: sessão, papel, projeto da organização e gravável,
 * prefixo do caminho, tipo, tamanho e cota. O registro no banco é feito
 * depois, pela action registerProjectFile — não dependemos do callback
 * onUploadCompleted (que não alcança localhost).
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = (await request.json()) as HandleUploadBody;
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const user = await getCurrentUser();
        if (!user || user.mustChangePassword || user.needsLegalAcceptance) throw new Error("Sessão expirada.");

        let payload: { projectId?: unknown; revisionId?: unknown; role?: unknown } = {};
        try {
          payload = JSON.parse(clientPayload ?? "{}");
        } catch {
          /* payload inválido cai nas checagens abaixo */
        }
        let projectId = String(payload.projectId ?? "");
        let allowed = ALLOWED_CONTENT_TYPES;

        if (payload.revisionId) {
          // PDF de revisão: quem pode é decidido pela revisão (projetista,
          // analista ou gerente), não pelo papel de gerente.
          const role = parseRole(payload.role);
          if (!role) throw new Error("Tipo de arquivo da revisão inválido.");
          const gate = await revisionFileGate(user, String(payload.revisionId), role, "attach");
          if (!gate.decision.ok) throw new Error(gate.decision.error);
          projectId = gate.revision!.document.projectId;
          allowed = [REVISION_FILE_CONTENT_TYPE];
        } else {
          if (!canManageProjects(user)) throw new Error("Sem permissão para enviar arquivos.");
          if (!projectId || !isBlobPathnameFor(projectId, pathname)) throw new Error("Destino do arquivo inválido.");
          if (!(await projectIsWritable(projectId, user.organizationId))) throw new Error(READONLY_MESSAGE);
        }
        if (!projectId || !isBlobPathnameFor(projectId, pathname)) {
          throw new Error("Destino do arquivo inválido.");
        }

        const remaining = await remainingFor(user.organizationId);
        if (remaining.bytes <= 0) throw new Error(quotaMessage(remaining.scope));

        return {
          allowedContentTypes: allowed,
          maximumSizeInBytes: Math.min(MAX_FILE_BYTES, remaining.bytes),
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ userId: user.id, projectId }),
        };
      },
      // O registro é feito pela action após o envio; nada a fazer aqui.
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
