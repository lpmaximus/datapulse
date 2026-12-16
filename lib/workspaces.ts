/**
 * Regras puras de acesso a workspaces (organizações). Sem Prisma/Next — testável.
 *
 * Um usuário chega a um workspace por dois caminhos:
 *   1. é a organização de origem dele (`User.organizationId`, papel `User.role`);
 *   2. tem um `OrganizationMember` nela (papel próprio daquele workspace).
 *
 * O administrador da plataforma não entra em NENHUM workspace: o trabalho dele
 * é em /admin (contas e manutenção). Não existe mais acesso implícito a todos.
 */

export type WorkspaceRole = "ADMIN" | "MANAGER" | "SPECIALIST" | "EXECUTIVE" | "PLANNING" | "EXTERNAL";

export interface WorkspaceAccess {
  /** Nulo para quem ainda não tem organização de origem. */
  homeOrganizationId: string | null;
  homeRole: WorkspaceRole;
  isPlatformAdmin: boolean;
  memberships: { organizationId: string; role: WorkspaceRole }[];
}

/** Papel do usuário no workspace, ou null se não tem acesso. */
export function resolveWorkspaceRole(
  access: WorkspaceAccess,
  organizationId: string,
): WorkspaceRole | null {
  if (access.isPlatformAdmin) return null;
  const member = access.memberships.find((m) => m.organizationId === organizationId);
  if (member) return member.role;
  if (access.homeOrganizationId && access.homeOrganizationId === organizationId) {
    return access.homeRole;
  }
  return null;
}

/** Ids dos workspaces a que o usuário tem algum vínculo (origem + memberships). */
export function linkedWorkspaceIds(access: WorkspaceAccess): string[] {
  if (access.isPlatformAdmin) return [];
  const ids = access.memberships.map((m) => m.organizationId);
  if (access.homeOrganizationId) ids.unshift(access.homeOrganizationId);
  return [...new Set(ids)];
}

/**
 * Workspace usado quando a sessão não tem um escolhido (sessões antigas, criadas
 * antes de existir seleção). Quem tem uma única opção segue direto; quem tem
 * mais de uma — ou nenhuma — precisa passar pela tela (retorna null).
 */
export function defaultWorkspaceId(access: WorkspaceAccess): string | null {
  const ids = linkedWorkspaceIds(access);
  return ids.length === 1 ? ids[0] : null;
}

/**
 * Para onde o login leva.
 * - administrador da plataforma → /admin (nunca escolhe workspace);
 * - exatamente um workspace → direto nele;
 * - vários → tela de escolha;
 * - nenhum, mas pode criar → tela de escolha (onde cria o primeiro);
 * - nenhum e não pode criar → sem acesso.
 */
export type LoginDestination =
  | { kind: "admin" }
  | { kind: "direct"; organizationId: string }
  | { kind: "choose" }
  | { kind: "denied" };

export function loginDestination(input: {
  isPlatformAdmin: boolean;
  canCreateWorkspace: boolean;
  accessibleIds: string[];
}): LoginDestination {
  if (input.isPlatformAdmin) return { kind: "admin" };
  if (input.accessibleIds.length === 1) {
    return { kind: "direct", organizationId: input.accessibleIds[0] };
  }
  if (input.accessibleIds.length > 1) return { kind: "choose" };
  return input.canCreateWorkspace ? { kind: "choose" } : { kind: "denied" };
}

/** Só aceita caminho interno ("/x") como destino pós-login — evita open redirect. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}
