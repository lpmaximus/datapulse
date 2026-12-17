import { prisma } from "@/lib/prisma";
import { projectVisibility } from "@/lib/visibility";
import type { MemberReportRevision } from "@/lib/member-report";

/**
 * Leitura do relatório por membro da equipe. Somente leitura.
 *
 * Traz a revisão vigente (maior sequência) de cada documento dos projetos que
 * o usuário enxerga (`projectVisibility`). O membro é o especialista designado
 * na revisão; sem designado, o responsável do documento.
 *
 * ADMIN e MANAGER veem todos os membros. Os demais papéis veem só as próprias
 * demandas: o projeto inteiro é visível a eles, mas a carga dos colegas não.
 */

type Viewer = { id: string; role: string; organizationId: string };

export async function loadMemberReportRevisions(
  user: Viewer,
  opts: { memberId?: string } = {},
): Promise<MemberReportRevision[]> {
  const docs = await prisma.document.findMany({
    where: { project: projectVisibility(user) },
    select: {
      id: true,
      number: true,
      name: true,
      discipline: { select: { tag: true } },
      responsible: { select: { id: true, name: true } },
      project: { select: { id: true, name: true, osNumber: true } },
      revisions: {
        orderBy: { sequence: "desc" },
        take: 1,
        select: {
          id: true,
          name: true,
          status: true,
          issuedAt: true,
          dueAt: true,
          analyzedAt: true,
          milestone: { select: { id: true, name: true } },
          specialist: { select: { id: true, name: true } },
        },
      },
    },
  });

  const seesAll = user.role === "ADMIN" || user.role === "MANAGER";
  const onlyMember = seesAll ? opts.memberId : user.id;

  const out: MemberReportRevision[] = [];
  for (const d of docs) {
    const rev = d.revisions[0];
    if (!rev) continue;
    const member = rev.specialist ?? d.responsible ?? null;
    if (onlyMember && member?.id !== onlyMember) continue;
    out.push({
      revisionId: rev.id,
      documentId: d.id,
      documentNumber: d.number,
      documentName: d.name,
      disciplineTag: d.discipline?.tag ?? null,
      revisionName: rev.name,
      status: rev.status,
      projectId: d.project.id,
      projectName: d.project.name,
      projectOsNumber: d.project.osNumber,
      packageId: rev.milestone?.id ?? null,
      packageName: rev.milestone?.name ?? null,
      memberId: member?.id ?? null,
      memberName: member?.name ?? null,
      issuedAt: rev.issuedAt,
      dueAt: rev.dueAt,
      analyzedAt: rev.analyzedAt,
    });
  }
  return out;
}
