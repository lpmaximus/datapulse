import { prisma } from "@/lib/prisma";
import { canManageProjects } from "@/lib/authz";
import type { SessionUser } from "@/lib/session";
import { isProjectWritable, READONLY_MESSAGE } from "@/lib/tasks";
import { canSeeProject } from "@/lib/server/project-access";
import { currentAnalystId } from "@/lib/delegation";
import {
  canAttachRevisionFile,
  canRemoveRevisionFile,
  fileRound,
  type Decision,
  type RevisionFileRole,
} from "@/lib/revision-files";

export function parseRole(value: unknown): RevisionFileRole | null {
  return value === "ISSUE" || value === "COMMENTED" ? value : null;
}

/**
 * Carrega a revisão já filtrada pela organização e visibilidade do usuário e
 * decide se ele pode anexar (ou remover) o arquivo do papel pedido. Revisão
 * de outra organização ou de projeto que ele não vê = "não encontrada".
 */
export async function revisionFileGate(
  user: SessionUser,
  revisionId: string,
  role: RevisionFileRole,
  intent: "attach" | "remove",
) {
  const revision = await prisma.documentRevision.findFirst({
    where: { id: revisionId, document: { project: { organizationId: user.organizationId } } },
    select: {
      id: true,
      name: true,
      status: true,
      round: true,
      specialistId: true,
      document: {
        select: {
          id: true,
          number: true,
          name: true,
          responsibleId: true,
          projectId: true,
          project: { select: { status: true } },
        },
      },
    },
  });
  if (!revision || !(await canSeeProject(user, revision.document.projectId))) {
    return { revision: null, round: 0, existing: null, decision: { ok: false, error: "Revisão não encontrada." } as Decision };
  }
  if (!isProjectWritable(revision.document.project.status)) {
    return { revision, round: 0, existing: null, decision: { ok: false, error: READONLY_MESSAGE } as Decision };
  }
  const round = fileRound(role, revision.round);
  const existing = await prisma.projectFile.findFirst({
    where: { revisionId: revision.id, revisionRole: role, revisionRound: round, organizationId: user.organizationId },
    select: { id: true, pathname: true },
  });
  const ctx = {
    role,
    status: revision.status,
    isManager: canManageProjects(user),
    isResponsible: revision.document.responsibleId === user.id,
    isAnalyst:
      currentAnalystId({ specialistId: revision.specialistId, responsibleId: revision.document.responsibleId }) === user.id,
  };
  const decision =
    user.role === "EXECUTIVE"
      ? ({ ok: false, error: "Executivo só consulta." } as Decision)
      : intent === "attach"
        ? canAttachRevisionFile({ ...ctx, hasExisting: existing != null })
        : existing
          ? canRemoveRevisionFile(ctx)
          : ({ ok: false, error: "Arquivo não encontrado." } as Decision);
  return { revision, round, existing, decision };
}
