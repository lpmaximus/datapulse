import { prisma } from "@/lib/prisma";
import { canManageProjects } from "@/lib/authz";
import type { SessionUser } from "@/lib/session";
import { isProjectWritable } from "@/lib/tasks";
import { canSeeProject } from "@/lib/server/project-access";
import { currentAnalystId } from "@/lib/delegation";
import type { Actor } from "@/lib/markups";

const REVISION_SELECT = {
  id: true,
  status: true,
  round: true,
  specialistId: true,
  internalStage: true,
  internalRound: true,
  fileVersion: true,
  verifierId: true,
  document: { select: { id: true, responsibleId: true, projectId: true, project: { select: { status: true } } } },
} as const;

export type MarkupRevision = {
  id: string;
  status: string;
  round: number;
  specialistId: string | null;
  internalStage: string | null;
  internalRound: number;
  fileVersion: number;
  verifierId: string | null;
  document: { id: string; responsibleId: string | null; projectId: string; project: { status: string } };
};

/** Papel do usuário diante desta revisão (para as regras de lib/markups.ts). */
export function actorFor(
  user: SessionUser,
  r: Pick<MarkupRevision, "specialistId" | "document"> & { verifierId?: string | null },
): Actor {
  return {
    isManager: canManageProjects(user),
    isAnalyst:
      currentAnalystId({ specialistId: r.specialistId, responsibleId: r.document.responsibleId }) === user.id,
    isResponsible: r.document.responsibleId === user.id,
    isVerifier: r.verifierId != null && r.verifierId === user.id,
    isExecutive: user.role === "EXECUTIVE",
  };
}

/** Revisão do workspace do usuário, que ele enxerga e em projeto gravável; senão null. */
export async function loadMarkupRevision(user: SessionUser, revisionId: string): Promise<MarkupRevision | null> {
  const r = await prisma.documentRevision.findFirst({
    where: { id: revisionId, document: { project: { organizationId: user.organizationId } } },
    select: REVISION_SELECT,
  });
  if (!r || !(await canSeeProject(user, r.document.projectId))) return null;
  if (!isProjectWritable(r.document.project.status)) return null;
  return r;
}

/** Marcação do workspace do usuário, com a revisão dela (mesmas checagens). */
export async function loadMarkup(user: SessionUser, markupId: string) {
  const m = await prisma.documentMarkup.findFirst({
    where: { id: markupId, organizationId: user.organizationId },
    select: { id: true, authorId: true, revisionId: true, fileId: true, kind: true, color: true, origin: true, status: true },
  });
  if (!m) return null;
  const revision = await loadMarkupRevision(user, m.revisionId);
  if (!revision) return null;
  return { markup: m, revision };
}

/** Revisão vigente (mais recente) do documento: decide quem reconfere as pendências do cliente. */
export async function currentRevisionOf(documentId: string) {
  return prisma.documentRevision.findFirst({
    where: { documentId },
    orderBy: { sequence: "desc" },
    select: { id: true, status: true, internalStage: true, specialistId: true },
  });
}
