"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { verifyPassword, hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";
import {
  createSession,
  destroyCurrentSession,
  destroyAllSessionsForUser,
  getCurrentUser,
  getSessionIdentity,
} from "@/lib/session";
import { listAccessibleWorkspaces } from "@/lib/server/workspace-service";
import { loginDestination, safeNext } from "@/lib/workspaces";
import {
  failureWindowStart,
  isLoginBlocked,
  LOGIN_WINDOW_MINUTES,
  MAX_FAILURES_PER_EMAIL,
} from "@/lib/platform";
import { isMaintenanceMode } from "@/lib/server/system-settings";
import { audit, requestIp } from "@/lib/server/audit";

export interface AuthFormState {
  error?: string;
  ok?: boolean;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

async function recordAttempt(email: string, ip: string | null, success: boolean, reason?: string) {
  try {
    await prisma.loginAttempt.create({
      data: { email: email.slice(0, 200), ip, success, reason: reason ?? null },
    });
  } catch (error) {
    console.error("[login] falha ao registrar tentativa", error);
  }
}

/**
 * Login.
 *
 * A mensagem de erro é sempre a mesma para credencial errada e usuário
 * inexistente — não entregamos ao atacante a informação de que um e-mail
 * está cadastrado. O bloqueio temporário conta falhas por e-mail digitado
 * (exista ou não) e por IP, então também não revela existência.
 */
export async function login(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = str(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = str(formData, "next");

  if (!email || !password) return { error: "Informe e-mail e senha." };

  const ip = await requestIp();
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      isActive: true,
      isPlatformAdmin: true,
      canCreateWorkspace: true,
      loginUnlockedAt: true,
    },
  });

  // Bloqueio temporário por excesso de falhas.
  const now = new Date();
  const since = failureWindowStart(now, user?.loginUnlockedAt);
  const ipSince = new Date(now.getTime() - LOGIN_WINDOW_MINUTES * 60_000);
  const [emailFailures, ipFailures] = await Promise.all([
    prisma.loginAttempt.count({ where: { email, success: false, createdAt: { gte: since } } }),
    ip
      ? prisma.loginAttempt.count({ where: { ip, success: false, createdAt: { gte: ipSince } } })
      : Promise.resolve(0),
  ]);
  if (isLoginBlocked(emailFailures, ipFailures)) {
    await recordAttempt(email, ip, false, "bloqueado");
    return {
      error: `Muitas tentativas sem sucesso. Aguarde ${LOGIN_WINDOW_MINUTES} minutos e tente de novo.`,
    };
  }

  const GENERIC = "E-mail ou senha inválidos.";
  if (!user) {
    // Gasta tempo comparável ao caminho feliz para não vazar existência do
    // usuário por diferença de latência.
    await verifyPassword(password, "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
    await recordAttempt(email, ip, false, "senha");
    return { error: GENERIC };
  }

  if (!(await verifyPassword(password, user.passwordHash))) {
    await recordAttempt(email, ip, false, "senha");
    if (emailFailures + 1 === MAX_FAILURES_PER_EMAIL) {
      await audit({
        actor: { id: user.id, email: user.email },
        action: "login.locked",
        summary: `Login de ${user.email} bloqueado temporariamente após tentativas falhas.`,
        targetType: "user",
        targetId: user.id,
      });
    }
    return { error: GENERIC };
  }
  if (!user.isActive) {
    await recordAttempt(email, ip, false, "inativo");
    return { error: "Este usuário está desativado." };
  }
  if (!user.isPlatformAdmin && (await isMaintenanceMode())) {
    await recordAttempt(email, ip, false, "manutencao");
    redirect("/manutencao");
  }

  const workspaces = user.isPlatformAdmin ? [] : await listAccessibleWorkspaces(user.id);
  const dest = loginDestination({
    isPlatformAdmin: user.isPlatformAdmin,
    canCreateWorkspace: user.canCreateWorkspace,
    accessibleIds: workspaces.map((w) => w.id),
  });

  if (dest.kind === "denied") {
    await recordAttempt(email, ip, false, "sem-acesso");
    return { error: "Este usuário não tem acesso ao sistema." };
  }

  const ua = (await headers()).get("user-agent");
  await createSession(user.id, ua, dest.kind === "direct" ? dest.organizationId : null);
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: now },
  });
  await recordAttempt(email, ip, true);

  if (dest.kind === "admin") redirect("/admin");
  const target = safeNext(next);
  if (dest.kind === "direct") redirect(target);
  redirect(target === "/" ? "/workspaces" : `/workspaces?next=${encodeURIComponent(target)}`);
}

export async function logout(): Promise<void> {
  await destroyCurrentSession();
  redirect("/login");
}

/** Troca da própria senha. Encerra as demais sessões por segurança. */
export async function changeOwnPassword(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  // Vale para quem está num workspace e para o administrador da plataforma
  // (que nunca tem workspace ativo).
  const user = await getSessionIdentity();
  if (!user) return { error: "Sessão expirada. Entre novamente." };
  const active = await getCurrentUser();

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (next.length < MIN_PASSWORD_LENGTH) {
    return { error: `A nova senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.` };
  }
  if (next !== confirm) return { error: "A confirmação não confere com a nova senha." };
  if (next === current) return { error: "A nova senha precisa ser diferente da atual." };

  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!record || !(await verifyPassword(current, record.passwordHash))) {
    return { error: "Senha atual incorreta." };
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(next), mustChangePassword: false },
  });

  // Invalida tudo e recria a sessão atual: se a senha vazou, sessões abertas
  // em outros dispositivos morrem junto.
  await destroyAllSessionsForUser(user.id);
  await createSession(user.id, (await headers()).get("user-agent"), active?.organizationId ?? null);
  await audit({
    actor: { id: user.id, email: user.email },
    action: "password.change",
    summary: `${user.email} trocou a própria senha.`,
    targetType: "user",
    targetId: user.id,
  });

  return { ok: true };
}
