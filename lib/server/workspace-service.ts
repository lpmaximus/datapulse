import { prisma } from "@/lib/prisma";
import {
  linkedWorkspaceIds,
  resolveWorkspaceRole,
  type WorkspaceAccess,
  type WorkspaceRole,
} from "@/lib/workspaces";

export interface WorkspaceOption {
  id: string;
  name: string;
  /// Papel do usuário nesse workspace.
  role: WorkspaceRole;
  isHome: boolean;
}

/**
 * Workspaces que o usuário pode abrir: origem + memberships, só os ativos.
 * Exclui onde o papel é EXTERNAL (sem acesso). O administrador da plataforma
 * não abre nenhum.
 */
export async function listAccessibleWorkspaces(userId: string): Promise<WorkspaceOption[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      organizationId: true,
      role: true,
      isPlatformAdmin: true,
      workspaceMemberships: { select: { organizationId: true, role: true } },
    },
  });
  if (!user) return [];

  const access: WorkspaceAccess = {
    homeOrganizationId: user.organizationId,
    homeRole: user.role,
    isPlatformAdmin: user.isPlatformAdmin,
    memberships: user.workspaceMemberships,
  };

  const ids = linkedWorkspaceIds(access);
  if (ids.length === 0) return [];

  const orgs = await prisma.organization.findMany({
    where: { isActive: true, id: { in: ids } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  const out: WorkspaceOption[] = [];
  for (const org of orgs) {
    const role = resolveWorkspaceRole(access, org.id);
    if (!role || role === "EXTERNAL") continue;
    out.push({ id: org.id, name: org.name, role, isHome: org.id === user.organizationId });
  }
  return out;
}
