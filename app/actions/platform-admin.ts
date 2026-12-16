"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { del, list } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { generateTemporaryPassword, hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";
import { requirePlatformAdmin } from "@/lib/authz";
import { destroyAllSessionsForUser, destroySessionById } from "@/lib/session";
import { audit } from "@/lib/server/audit";
import {
  backupBranchName,
  deletionBlockers,
  findOrphans,
  normalizeEmail,
  type BlobEntry,
} from "@/lib/platform";
import { formatBytes } from "@/lib/files";

/**
 * Ações do administrador da plataforma (/admin).
 *
 * Regra de ouro: ele mexe em CONTAS, ACESSOS e no SISTEMA — nunca em conteúdo
 * de workspace (projetos, documentos, medições, cadastros internos). Toda ação
 * passa por `requirePlatformAdmin` e grava auditoria.
 */

export interface AdminActionState {
  error?: string;
  ok?: string;
  /** Segredo exibido uma única vez (senha provisória). */
  secret?: string;
  /** Linhas extras de detalhe (relatórios). */
  details?: string[];
}

type WorkspaceRole = "ADMIN" | "MANAGER" | "SPECIALIST" | "EXECUTIVE" | "PLANNING";
const WORKSPACE_ROLES: WorkspaceRole[] = ["ADMIN", "MANAGER", "SPECIALIST", "EXECUTIVE", "PLANNING"];

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function actorOf(admin: { id: string; email: string }) {
  return { id: admin.id, email: admin.email };
}

function revalidateAdmin() {
  revalidatePath("/admin", "layout");
}

/** Usuário-alvo comum (nunca o próprio administrador da plataforma). */
async function loadTarget(userId: string) {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      organizationId: true,
      isPlatformAdmin: true,
      isActive: true,
      canCreateWorkspace: true,
      workspaceMemberships: { select: { organizationId: true, role: true } },
    },
  });
  if (!user || user.isPlatformAdmin) return null;
  return user;
}

/** Quantos ADMIN o workspace tem (origem + membros ativos), opcionalmente ignorando um usuário. */
async function countWorkspaceAdmins(organizationId: string, exceptUserId?: string): Promise<number> {
  const [home, members] = await Promise.all([
    prisma.user.count({
      where: {
        organizationId,
        role: "ADMIN",
        isActive: true,
        ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
      },
    }),
    prisma.organizationMember.count({
      where: {
        organizationId,
        role: "ADMIN",
        user: { isActive: true },
        ...(exceptUserId ? { userId: { not: exceptUserId } } : {}),
      },
    }),
  ]);
  return home + members;
}

/* ------------------------------------------------------------------------ */
/* Usuários                                                                  */
/* ------------------------------------------------------------------------ */

/**
 * Cadastra um usuário sem workspace. Com `canCreateWorkspace`, ele cria o
 * próprio no primeiro login; sem, precisa receber acesso a um workspace aqui.
 */
export async function adminCreateUser(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const name = str(fd, "name");
  const email = str(fd, "email").toLowerCase();
  const canCreateWorkspace = fd.get("canCreateWorkspace") === "on";

  if (name.length < 2) return { error: "Informe o nome." };
  if (!email.includes("@")) return { error: "Informe um e-mail válido." };
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    return { error: "Já existe um usuário com este e-mail." };
  }

  const temporaryPassword = generateTemporaryPassword();
  const user = await prisma.user.create({
    data: {
      name,
      email,
      organizationId: null,
      canCreateWorkspace,
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
    },
    select: { id: true },
  });

  await audit({
    actor: actorOf(admin),
    action: "user.create",
    summary: `Cadastrou ${name} <${email}>${canCreateWorkspace ? " com permissão para criar workspace" : ""}.`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  return {
    ok: `${name} cadastrado. Repasse a senha provisória por canal seguro — ela não fica gravada.`,
    secret: temporaryPassword,
  };
}

export async function adminSetUserActive(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  const active = str(fd, "active") === "1";

  if (!active) {
    // Não deixa um workspace sem nenhum administrador ativo.
    const adminOf = [
      ...(user.organizationId && user.role === "ADMIN" ? [user.organizationId] : []),
      ...user.workspaceMemberships.filter((m) => m.role === "ADMIN").map((m) => m.organizationId),
    ];
    for (const orgId of adminOf) {
      if ((await countWorkspaceAdmins(orgId, user.id)) === 0) {
        const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
        return {
          error: `${user.name} é o único administrador do workspace "${org?.name ?? orgId}". Defina outro administrador antes de desativar.`,
        };
      }
    }
  }

  await prisma.user.update({ where: { id: user.id }, data: { isActive: active } });
  if (!active) await destroyAllSessionsForUser(user.id);

  await audit({
    actor: actorOf(admin),
    action: active ? "user.activate" : "user.deactivate",
    summary: `${active ? "Reativou" : "Desativou"} ${user.name} <${user.email}>.`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  return { ok: active ? "Usuário reativado." : "Usuário desativado e sessões encerradas." };
}

/**
 * Reseta a senha. Sem `newPassword`, gera uma provisória (exibida uma vez);
 * com ela, usa a senha definida pelo administrador. Em ambos os casos encerra
 * as sessões e libera o login bloqueado. `mustChange` (padrão: sim) obriga a
 * pessoa a trocar no próximo acesso.
 */
export async function adminResetPassword(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  const hasLoginRole =
    user.role !== "EXTERNAL" ||
    user.workspaceMemberships.some((m) => m.role !== "EXTERNAL") ||
    !user.organizationId;
  if (!hasLoginRole) return { error: "Terceirizado não acessa o sistema — não tem senha." };

  const typed = String(fd.get("newPassword") ?? "");
  if (typed && typed.length < MIN_PASSWORD_LENGTH) {
    return { error: `A senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.` };
  }
  // Checkbox ausente do formulário simples = padrão (obrigar troca).
  const mustChange = fd.has("mustChangeSent") ? fd.get("mustChange") === "on" : true;
  const password = typed || generateTemporaryPassword();

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(password),
      mustChangePassword: mustChange,
      loginUnlockedAt: new Date(),
    },
  });
  await destroyAllSessionsForUser(user.id);

  await audit({
    actor: actorOf(admin),
    action: "user.reset-password",
    summary: `Resetou a senha de ${user.name} <${user.email}> (${typed ? "senha definida pelo administrador" : "senha provisória gerada"}${mustChange ? ", troca obrigatória" : ""}).`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  const tail = mustChange ? " Troca obrigatória no próximo login." : "";
  return typed
    ? { ok: `Senha definida e sessões encerradas.${tail}` }
    : { ok: `Senha resetada e sessões encerradas.${tail}`, secret: password };
}

/** Modifica nome e e-mail (o e-mail é o login — avisar a pessoa). */
export async function adminUpdateUser(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };

  const name = str(fd, "name").replace(/\s+/g, " ");
  const email = normalizeEmail(str(fd, "email"));
  if (name.length < 2) return { error: "Informe o nome." };
  if (name.length > 120) return { error: "Nome muito longo." };
  if (!email) return { error: "Informe um e-mail válido." };

  if (email !== user.email) {
    const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (taken) return { error: "Já existe outro usuário com este e-mail." };
  }
  if (name === user.name && email === user.email) return { ok: "Nada a alterar." };

  await prisma.user.update({ where: { id: user.id }, data: { name, email } });

  const changes = [
    name !== user.name ? `nome "${user.name}" → "${name}"` : null,
    email !== user.email ? `e-mail ${user.email} → ${email}` : null,
  ].filter(Boolean);
  await audit({
    actor: actorOf(admin),
    action: "user.update",
    summary: `Alterou o usuário: ${changes.join("; ")}.`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  return {
    ok:
      email !== user.email
        ? `Dados salvos. O login agora é ${email} — avise a pessoa.`
        : "Dados salvos.",
  };
}

/**
 * Exclui de vez. Só para quem não tem histórico de trabalho em nenhum
 * workspace (horas, avaliações, responsabilidades) — excluir apagaria esses
 * dados ou os deixaria sem dono. Os demais devem ser desativados. Exige digitar o
 * e-mail. A auditoria guarda o e-mail mesmo após a exclusão.
 */
export async function adminDeleteUser(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  if (str(fd, "confirmEmail").toLowerCase() !== user.email) {
    return { error: "Digite o e-mail do usuário exatamente para confirmar." };
  }

  const id = user.id;
  const [
    timeEntries,
    signalRequests,
    delegations,
    tasks,
    documents,
    revisions,
    projectsManaged,
    impediments,
    requests,
    files,
    measurements,
    statusChanges,
  ] = await Promise.all([
    prisma.timeEntry.count({ where: { userId: id } }),
    prisma.signalRequest.count({ where: { assigneeId: id } }),
    prisma.analysisDelegation.count({ where: { OR: [{ fromUserId: id }, { toUserId: id }] } }),
    prisma.milestone.count({ where: { assigneeId: id } }),
    prisma.document.count({ where: { responsibleId: id } }),
    prisma.documentRevision.count({ where: { specialistId: id } }),
    prisma.project.count({ where: { managerId: id } }),
    prisma.impediment.count({ where: { ownerId: id } }),
    prisma.request.count({ where: { ownerId: id } }),
    prisma.projectFile.count({ where: { uploadedById: id } }),
    prisma.measurement.count({ where: { createdById: id } }),
    prisma.projectStatusChange.count({ where: { userId: id } }),
  ]);
  const blockers = deletionBlockers({
    timeEntries,
    signalRequests,
    delegations,
    tasks,
    documents,
    revisions,
    projectsManaged,
    impediments,
    requests,
    files,
    measurements,
    statusChanges,
  });
  if (blockers.length) {
    return {
      error: `Não dá para excluir: ${user.name} tem histórico nos workspaces (${blockers.join(", ")}). Desative o usuário — ele perde o acesso e o histórico fica preservado.`,
    };
  }

  // Não deixa workspace sem administrador.
  const adminOf = [
    ...(user.organizationId && user.role === "ADMIN" ? [user.organizationId] : []),
    ...user.workspaceMemberships.filter((m) => m.role === "ADMIN").map((m) => m.organizationId),
  ];
  for (const orgId of adminOf) {
    if ((await countWorkspaceAdmins(orgId, user.id)) === 0) {
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
      return {
        error: `${user.name} é o único administrador do workspace "${org?.name ?? orgId}". Defina outro administrador antes.`,
      };
    }
  }

  // Sessões, acessos a workspaces, disciplinas e participações em projeto
  // caem junto (cascata). A auditoria fica, com o e-mail copiado.
  await prisma.user.delete({ where: { id } });
  await audit({
    actor: actorOf(admin),
    action: "user.delete",
    summary: `Excluiu o usuário ${user.name} <${user.email}>.`,
    targetType: "user",
    targetId: id,
  });
  revalidateAdmin();
  redirect("/admin/usuarios");
}

export async function adminUnlockUser(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };

  await prisma.user.update({ where: { id: user.id }, data: { loginUnlockedAt: new Date() } });
  await audit({
    actor: actorOf(admin),
    action: "user.unlock",
    summary: `Desbloqueou o login de ${user.name} <${user.email}>.`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  return { ok: "Login desbloqueado." };
}

export async function adminSetCanCreateWorkspace(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  const value = str(fd, "value") === "1";

  await prisma.user.update({ where: { id: user.id }, data: { canCreateWorkspace: value } });
  await audit({
    actor: actorOf(admin),
    action: value ? "user.grant-create-workspace" : "user.revoke-create-workspace",
    summary: `${value ? "Liberou" : "Retirou"} a criação de workspace para ${user.name} <${user.email}>.`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  return { ok: value ? "Agora pode criar workspaces." : "Não pode mais criar workspaces." };
}

/* ------------------------------------------------------------------------ */
/* Acesso a workspaces                                                       */
/* ------------------------------------------------------------------------ */

/**
 * Dá (ou ajusta) o acesso de um usuário a um workspace. Se ele não tem
 * organização de origem, este workspace vira a origem — assim aparece na
 * lista de Usuários de lá. Também serve para definir o administrador de um
 * workspace que ficou sem dono (papel ADMIN).
 */
export async function adminGrantWorkspaceAccess(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  const organizationId = str(fd, "organizationId");
  const role = str(fd, "role") as WorkspaceRole;
  if (!WORKSPACE_ROLES.includes(role)) return { error: "Papel inválido." };

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, name: true },
  });
  if (!org) return { error: "Workspace não encontrado." };

  const currentRole =
    user.organizationId === org.id
      ? user.role
      : user.workspaceMemberships.find((m) => m.organizationId === org.id)?.role;

  // Rebaixar o último administrador deixaria o workspace sem dono.
  if (currentRole === "ADMIN" && role !== "ADMIN" && (await countWorkspaceAdmins(org.id, user.id)) === 0) {
    return { error: `${user.name} é o único administrador de "${org.name}". Defina outro antes.` };
  }

  const hasMembership = user.workspaceMemberships.some((m) => m.organizationId === org.id);
  if (user.organizationId === org.id) {
    await prisma.user.update({ where: { id: user.id }, data: { role } });
  } else if (hasMembership) {
    await prisma.organizationMember.update({
      where: { userId_organizationId: { userId: user.id, organizationId: org.id } },
      data: { role },
    });
  } else if (!user.organizationId) {
    // Primeiro workspace de quem não tem origem: vira a origem.
    await prisma.user.update({ where: { id: user.id }, data: { organizationId: org.id, role } });
  } else {
    await prisma.organizationMember.create({
      data: { userId: user.id, organizationId: org.id, role },
    });
  }

  await audit({
    actor: actorOf(admin),
    action: currentRole ? "access.change-role" : "access.grant",
    summary: currentRole
      ? `Mudou o papel de ${user.email} em "${org.name}" de ${currentRole} para ${role}.`
      : `Deu acesso a ${user.email} no workspace "${org.name}" como ${role}.`,
    targetType: "workspace",
    targetId: org.id,
  });
  revalidateAdmin();
  return { ok: currentRole ? "Papel atualizado." : `Acesso a "${org.name}" concedido.` };
}

export async function adminRevokeWorkspaceAccess(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  const organizationId = str(fd, "organizationId");

  if (user.organizationId === organizationId) {
    return {
      error:
        "Este é o workspace de origem do usuário (lá ficam as tarefas e horas dele). Para tirar o acesso, desative o usuário.",
    };
  }
  const membership = user.workspaceMemberships.find((m) => m.organizationId === organizationId);
  if (!membership) return { error: "O usuário não tem acesso a esse workspace." };
  if (membership.role === "ADMIN" && (await countWorkspaceAdmins(organizationId, user.id)) === 0) {
    return { error: "É o único administrador desse workspace. Defina outro antes." };
  }

  await prisma.organizationMember.delete({
    where: { userId_organizationId: { userId: user.id, organizationId } },
  });
  // A sessão aberta nesse workspace cai na próxima requisição (o acesso é
  // reavaliado sempre); apagar aqui só deixa explícito.
  await prisma.session.deleteMany({ where: { userId: user.id, organizationId } });

  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } });
  await audit({
    actor: actorOf(admin),
    action: "access.revoke",
    summary: `Retirou o acesso de ${user.email} ao workspace "${org?.name ?? organizationId}".`,
    targetType: "workspace",
    targetId: organizationId,
  });
  revalidateAdmin();
  return { ok: "Acesso retirado." };
}

/* ------------------------------------------------------------------------ */
/* Workspaces                                                                */
/* ------------------------------------------------------------------------ */

export async function adminSetWorkspaceActive(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const org = await prisma.organization.findUnique({
    where: { id: str(fd, "organizationId") },
    select: { id: true, name: true },
  });
  if (!org) return { error: "Workspace não encontrado." };
  const active = str(fd, "active") === "1";

  await prisma.organization.update({ where: { id: org.id }, data: { isActive: active } });
  let ended = 0;
  if (!active) {
    ({ count: ended } = await prisma.session.deleteMany({ where: { organizationId: org.id } }));
  }

  await audit({
    actor: actorOf(admin),
    action: active ? "workspace.activate" : "workspace.deactivate",
    summary: `${active ? "Reativou" : "Desativou"} o workspace "${org.name}"${active ? "" : ` (${ended} sessão(ões) encerrada(s))`}.`,
    targetType: "workspace",
    targetId: org.id,
  });
  revalidateAdmin();
  return {
    ok: active
      ? "Workspace reativado."
      : "Workspace desativado. Ninguém entra até ser reativado; os dados estão preservados.",
  };
}

/* ------------------------------------------------------------------------ */
/* Sessões                                                                   */
/* ------------------------------------------------------------------------ */

export async function adminEndUserSessions(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const user = await loadTarget(str(fd, "userId"));
  if (!user) return { error: "Usuário não encontrado." };
  const { count } = await prisma.session.deleteMany({ where: { userId: user.id } });
  await audit({
    actor: actorOf(admin),
    action: "session.end-all",
    summary: `Encerrou ${count} sessão(ões) de ${user.email}.`,
    targetType: "user",
    targetId: user.id,
  });
  revalidateAdmin();
  return { ok: `${count} sessão(ões) encerrada(s).` };
}

export async function adminEndSession(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const session = await prisma.session.findUnique({
    where: { id: str(fd, "sessionId") },
    select: { id: true, userId: true, user: { select: { email: true } } },
  });
  if (!session) return { error: "Sessão já encerrada." };
  if (session.userId === admin.id) {
    return { error: "Para encerrar a sua própria sessão, use Sair." };
  }
  await destroySessionById(session.id);
  await audit({
    actor: actorOf(admin),
    action: "session.end",
    summary: `Encerrou uma sessão de ${session.user.email}.`,
    targetType: "user",
    targetId: session.userId,
  });
  revalidateAdmin();
  return { ok: "Sessão encerrada." };
}

export async function adminPurgeExpired(
  _prev: AdminActionState,
  _fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const now = new Date();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 86_400_000);
  const [sessions, attempts] = await Promise.all([
    prisma.session.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: ninetyDaysAgo } } }),
  ]);
  await audit({
    actor: actorOf(admin),
    action: "maintenance.purge",
    summary: `Limpeza: ${sessions.count} sessão(ões) expirada(s) e ${attempts.count} tentativa(s) de login com mais de 90 dias.`,
  });
  revalidateAdmin();
  return {
    ok: `${sessions.count} sessão(ões) expirada(s) e ${attempts.count} tentativa(s) de login antigas removidas.`,
  };
}

/* ------------------------------------------------------------------------ */
/* Aviso geral e modo manutenção                                             */
/* ------------------------------------------------------------------------ */

/** `datetime-local` chega sem fuso; o sistema opera em horário de Brasília (UTC−3, sem horário de verão). */
function parseLocal(value: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value.length === 16 ? `${value}:00` : value}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function adminSetNotice(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const text = str(fd, "noticeText").slice(0, 300);
  const startsAt = parseLocal(str(fd, "noticeStartsAt"));
  const endsAt = parseLocal(str(fd, "noticeEndsAt"));
  if (!text) return { error: "Escreva o texto do aviso." };
  if (startsAt && endsAt && endsAt <= startsAt) {
    return { error: "O fim precisa ser depois do início." };
  }

  await prisma.systemSetting.upsert({
    where: { id: "global" },
    create: { id: "global", noticeText: text, noticeStartsAt: startsAt, noticeEndsAt: endsAt },
    update: { noticeText: text, noticeStartsAt: startsAt, noticeEndsAt: endsAt },
  });
  await audit({ actor: actorOf(admin), action: "notice.set", summary: `Publicou aviso geral: "${text}".` });
  revalidatePath("/", "layout");
  return { ok: "Aviso publicado." };
}

export async function adminClearNotice(
  _prev: AdminActionState,
  _fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  await prisma.systemSetting.upsert({
    where: { id: "global" },
    create: { id: "global" },
    update: { noticeText: null, noticeStartsAt: null, noticeEndsAt: null },
  });
  await audit({ actor: actorOf(admin), action: "notice.clear", summary: "Retirou o aviso geral." });
  revalidatePath("/", "layout");
  return { ok: "Aviso retirado." };
}

export async function adminSetMaintenance(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const on = str(fd, "on") === "1";
  const message = str(fd, "maintenanceMessage").slice(0, 300) || null;

  await prisma.systemSetting.upsert({
    where: { id: "global" },
    create: { id: "global", maintenanceMode: on, maintenanceMessage: message },
    update: on ? { maintenanceMode: true, maintenanceMessage: message } : { maintenanceMode: false },
  });
  await audit({
    actor: actorOf(admin),
    action: on ? "maintenance.on" : "maintenance.off",
    summary: on ? `Ligou o modo manutenção${message ? `: "${message}"` : ""}.` : "Desligou o modo manutenção.",
  });
  revalidatePath("/", "layout");
  return {
    ok: on
      ? "Modo manutenção ligado. Só você consegue entrar; as sessões dos demais voltam a valer quando desligar."
      : "Modo manutenção desligado.",
  };
}

/* ------------------------------------------------------------------------ */
/* Rotinas: arquivos órfãos                                                  */
/* ------------------------------------------------------------------------ */

const BLOB_PREFIX = "projetos/";

async function listAllBlobs(): Promise<BlobEntry[]> {
  const out: BlobEntry[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: BLOB_PREFIX, limit: 1000, cursor });
    for (const b of page.blobs) {
      out.push({ pathname: b.pathname, size: b.size, uploadedAt: new Date(b.uploadedAt) });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function orphanReport() {
  const [blobs, records] = await Promise.all([
    listAllBlobs(),
    prisma.projectFile.findMany({ select: { id: true, pathname: true, fileName: true } }),
  ]);
  return findOrphans(blobs, records, new Date());
}

function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export async function adminScanOrphans(
  _prev: AdminActionState,
  _fd: FormData,
): Promise<AdminActionState> {
  await requirePlatformAdmin();
  if (!blobConfigured()) return { error: "Armazenamento de arquivos (Vercel Blob) não configurado neste ambiente." };
  try {
    const r = await orphanReport();
    const details = [
      ...r.blobsWithoutRecord.slice(0, 50).map((b) => `Sem registro: ${b.pathname} (${formatBytes(b.size)})`),
      ...r.recordsWithoutBlob.slice(0, 50).map((x) => `Sem arquivo: ${x.fileName} (registro ${x.id})`),
    ];
    return {
      ok: `${r.blobsWithoutRecord.length} arquivo(s) sem registro ocupando ${formatBytes(r.orphanBytes)}; ${r.recordsWithoutBlob.length} registro(s) sem arquivo.`,
      details,
    };
  } catch (error) {
    console.error("[admin] varredura de órfãos", error);
    return { error: "Falha ao listar o armazenamento. Veja os logs do servidor." };
  }
}

/**
 * Apaga só os arquivos SEM registro no banco (lixo de upload interrompido).
 * A lista é refeita aqui — nunca confia no que veio do navegador. Registros
 * sem arquivo não são apagados: são dados de um workspace, só o relatório.
 */
export async function adminDeleteOrphanBlobs(
  _prev: AdminActionState,
  _fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  if (!blobConfigured()) return { error: "Armazenamento de arquivos (Vercel Blob) não configurado neste ambiente." };
  try {
    const r = await orphanReport();
    if (r.blobsWithoutRecord.length === 0) return { ok: "Nenhum arquivo órfão para apagar." };
    const paths = r.blobsWithoutRecord.map((b) => b.pathname);
    for (let i = 0; i < paths.length; i += 100) await del(paths.slice(i, i + 100));
    await audit({
      actor: actorOf(admin),
      action: "maintenance.orphans-delete",
      summary: `Apagou ${paths.length} arquivo(s) órfão(s) do armazenamento (${formatBytes(r.orphanBytes)}).`,
    });
    revalidateAdmin();
    return { ok: `${paths.length} arquivo(s) órfão(s) apagado(s), ${formatBytes(r.orphanBytes)} liberados.` };
  } catch (error) {
    console.error("[admin] limpeza de órfãos", error);
    return { error: "Falha ao apagar arquivos. Veja os logs do servidor." };
  }
}

/* ------------------------------------------------------------------------ */
/* Rotinas: backup (branch do Neon)                                          */
/* ------------------------------------------------------------------------ */

const NEON_API = "https://console.neon.tech/api/v2";

function neonConfig() {
  const apiKey = process.env.NEON_API_KEY;
  const projectId = process.env.NEON_PROJECT_ID;
  if (!apiKey || !projectId) return null;
  return { apiKey, projectId, parentId: process.env.NEON_PARENT_BRANCH_ID || undefined };
}

export interface BackupBranch {
  id: string;
  name: string;
  createdAt: string;
}

/** Backups existentes (branches `backup-*`). Null = Neon não configurado. */
export async function listBackups(): Promise<{ backups: BackupBranch[] | null; error?: string }> {
  await requirePlatformAdmin();
  const cfg = neonConfig();
  if (!cfg) return { backups: null };
  try {
    const res = await fetch(`${NEON_API}/projects/${cfg.projectId}/branches`, {
      headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return { backups: [], error: `Neon respondeu ${res.status}.` };
    const body = (await res.json()) as { branches?: { id: string; name: string; created_at: string }[] };
    const backups = (body.branches ?? [])
      .filter((b) => b.name.startsWith("backup-"))
      .map((b) => ({ id: b.id, name: b.name, createdAt: b.created_at }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { backups };
  } catch (error) {
    console.error("[admin] listar backups", error);
    return { backups: [], error: "Falha ao consultar o Neon." };
  }
}

/**
 * Backup = branch do Neon criada a partir da principal: cópia instantânea e
 * consistente do banco inteiro naquele momento (copy-on-write). Restaurar é
 * feito no console do Neon.
 */
export async function adminCreateBackup(
  _prev: AdminActionState,
  _fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const cfg = neonConfig();
  if (!cfg) return { error: "Configure NEON_API_KEY e NEON_PROJECT_ID nas variáveis de ambiente." };

  const name = backupBranchName(new Date());
  try {
    const res = await fetch(`${NEON_API}/projects/${cfg.projectId}/branches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ branch: { name, ...(cfg.parentId ? { parent_id: cfg.parentId } : {}) } }),
    });
    if (!res.ok) {
      const text = await res.text();
      console.error("[admin] backup Neon", res.status, text);
      return { error: `Neon recusou o backup (${res.status}). Verifique o limite de branches do plano.` };
    }
  } catch (error) {
    console.error("[admin] backup Neon", error);
    return { error: "Falha ao falar com o Neon." };
  }

  await audit({ actor: actorOf(admin), action: "maintenance.backup", summary: `Criou o backup ${name}.` });
  revalidateAdmin();
  return { ok: `Backup ${name} criado.` };
}

export async function adminDeleteBackup(
  _prev: AdminActionState,
  fd: FormData,
): Promise<AdminActionState> {
  const admin = await requirePlatformAdmin();
  const cfg = neonConfig();
  if (!cfg) return { error: "Neon não configurado." };
  const branchId = str(fd, "branchId");

  // Só apaga branch de backup — nunca a principal ou outra qualquer.
  const { backups } = await listBackups();
  const target = backups?.find((b) => b.id === branchId);
  if (!target) return { error: "Backup não encontrado." };

  const res = await fetch(`${NEON_API}/projects/${cfg.projectId}/branches/${target.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: "application/json" },
  });
  if (!res.ok) return { error: `Neon recusou a exclusão (${res.status}).` };

  await audit({ actor: actorOf(admin), action: "maintenance.backup-delete", summary: `Apagou o backup ${target.name}.` });
  revalidateAdmin();
  return { ok: `Backup ${target.name} apagado.` };
}
