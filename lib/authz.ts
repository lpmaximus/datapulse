import { redirect } from "next/navigation";
import {
  getCurrentUser,
  getSessionIdentity,
  type SessionIdentity,
  type SessionUser,
} from "@/lib/session";
import { isMaintenanceMode } from "@/lib/server/system-settings";

/** Papéis que entram no sistema (os únicos que uma sessão pode ter). */
export type Role = SessionUser["role"];

/**
 * Todos os papéis cadastráveis, incluindo `EXTERNAL` (Terceirizado /
 * Projetista), que existe como pessoa responsável por tarefas mas nunca faz
 * login. Usado nas telas de administração; permissão continua em `Role`.
 */
export type AccountRole = Role | "EXTERNAL";

export const ACCOUNT_ROLES: AccountRole[] = [
  "ADMIN",
  "MANAGER",
  "SPECIALIST",
  "EXECUTIVE",
  "PLANNING",
  "EXTERNAL",
];

/** Papel sem acesso ao sistema — só é cobrado. */
export function isExternalRole(role: string | null | undefined): boolean {
  return role === "EXTERNAL";
}

/** Hierarquia de capacidades. ADMIN faz tudo que MANAGER faz, e assim por diante. */
export const ROLE_LABEL: Record<AccountRole, string> = {
  ADMIN: "Administrador",
  MANAGER: "Gerente",
  SPECIALIST: "Especialista",
  EXECUTIVE: "Executivo",
  PLANNING: "Planejamento",
  EXTERNAL: "Terceirizado / Projetista",
};

/**
 * Descrição padrão de cada papel — usada como valor inicial do cadastro
 * `RoleProfile` (Settings > Cadastros > Papéis de acesso) e como texto de
 * apoio onde não houver override gravado no banco.
 */
export const ROLE_DESCRIPTION: Record<AccountRole, string> = {
  ADMIN: "Administra usuários e configurações da plataforma.",
  MANAGER: "Gerencia projetos, cria marcos e convoca avaliações.",
  SPECIALIST: "Responde a Camada 2 nos marcos em que foi convocado.",
  EXECUTIVE: "Visualiza painéis e relatórios; não opera nem responde.",
  PLANNING:
    "Controle de prazos: edita cronograma e linha de base nos projetos em que foi alocado. Não vê documentos, orçamento nem cadastros; não convoca nem responde Camada 2.",
  EXTERNAL: "Representante de empresa projetista. Não acessa o sistema; é responsável por tarefas e cobrado pela equipe.",
};

export function canManageUsers(user: SessionUser | null): boolean {
  return user?.role === "ADMIN";
}

export function canManageProjects(user: SessionUser | null): boolean {
  return user?.role === "ADMIN" || user?.role === "MANAGER";
}

/**
 * Além de quem gerencia o projeto todo, o Planejamento edita cronograma,
 * linha de base e a troca com o MS Project — e só isso. Usar em vez de
 * `canManageProjects` nessas três telas/ações; em qualquer outro lugar
 * (documentos, orçamento, cadastros, convocação) continua `canManageProjects`
 * ou `requireWriter`, que bloqueiam o Planejamento como bloqueiam o Executivo.
 */
export function canManageSchedule(user: SessionUser | null): boolean {
  return canManageProjects(user) || user?.role === "PLANNING";
}

export function canRespondSignals(user: SessionUser | null): boolean {
  return (
    user?.role === "ADMIN" || user?.role === "MANAGER" || user?.role === "SPECIALIST"
  );
}

/** Exige sessão. Redireciona para o login preservando o destino. */
export async function requireUser(returnTo?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    // Logado, mas sem lugar num workspace: o administrador da plataforma vai
    // para a área dele; em manutenção, todos os demais veem o aviso.
    const identity = await getSessionIdentity();
    if (identity?.isPlatformAdmin) redirect("/admin");
    if (identity && (await isMaintenanceMode())) redirect("/manutencao");
    redirect(returnTo ? `/login?next=${encodeURIComponent(returnTo)}` : "/login");
  }
  if (user.mustChangePassword) {
    redirect("/account/password?required=1");
  }
  if (user.needsLegalAcceptance) {
    redirect(returnTo ? `/termos/aceite?next=${encodeURIComponent(returnTo)}` : "/termos/aceite");
  }
  return user;
}

/**
 * Exige sessão e papel que grava de forma geral. Executivo só lê; Planejamento
 * só grava no módulo de prazos (schedule.ts, baseline.ts, msproject.ts, via
 * `requireRole` com PLANNING na lista) — em todo o resto (documentos,
 * orçamento, cadastros, convocação, exclusões) fica como o Executivo: fora.
 * Qualquer ação que altera dado chama isto (ou `requireRole`), nunca
 * `requireUser` sozinho.
 */
export async function requireWriter(returnTo?: string): Promise<SessionUser> {
  const user = await requireUser(returnTo);
  if (user.role === "EXECUTIVE" || user.role === "PLANNING") {
    redirect("/?error=sem-permissao");
  }
  return user;
}

export async function requireRole(roles: Role[], returnTo?: string): Promise<SessionUser> {
  const user = await requireUser(returnTo);
  if (!roles.includes(user.role)) {
    redirect("/?error=sem-permissao");
  }
  return user;
}

/**
 * Exige o administrador da plataforma. Qualquer outro usuário volta para o
 * início — a área /admin não existe para ele. Senha provisória obriga a troca
 * antes de qualquer outra tela.
 */
export async function requirePlatformAdmin(options?: { allowPasswordChange?: boolean }): Promise<SessionIdentity> {
  const identity = await getSessionIdentity();
  if (!identity) redirect("/login?next=/admin");
  if (!identity.isPlatformAdmin) redirect("/");
  if (identity.mustChangePassword && !options?.allowPasswordChange) {
    redirect("/admin/senha?required=1");
  }
  return identity;
}
