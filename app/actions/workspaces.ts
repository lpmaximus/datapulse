"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getSessionIdentity, setSessionWorkspace } from "@/lib/session";
import { listAccessibleWorkspaces } from "@/lib/server/workspace-service";
import { safeNext } from "@/lib/workspaces";
import { audit } from "@/lib/server/audit";

export interface WorkspaceFormState {
  error?: string;
  ok?: boolean;
  workspaceName?: string;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/** Escolhe o workspace da sessão. O acesso é conferido no servidor, nunca pelo form. */
export async function selectWorkspace(formData: FormData): Promise<void> {
  const identity = await getSessionIdentity();
  if (!identity) redirect("/login");

  const organizationId = str(formData, "organizationId");
  const allowed = await listAccessibleWorkspaces(identity.id);
  if (!allowed.some((w) => w.id === organizationId)) {
    redirect("/workspaces?error=sem-acesso");
  }

  await setSessionWorkspace(organizationId);
  redirect(safeNext(str(formData, "next")));
}

/**
 * Cadastro de workspace — exclusivo de quem tem `canCreateWorkspace`
 * (concedido pelo administrador da plataforma).
 *
 * Quem cria vira ADMIN do workspace novo. Se ainda não tem organização de
 * origem (cadastrado pelo administrador da plataforma), o primeiro workspace
 * vira a origem dele — assim ele aparece na lista de Usuários de lá. Os
 * seguintes entram como OrganizationMember ADMIN. A sessão já abre no novo.
 */
export async function createWorkspace(
  _prev: WorkspaceFormState,
  formData: FormData,
): Promise<WorkspaceFormState> {
  const identity = await getSessionIdentity();
  if (!identity) return { error: "Sessão expirada. Entre novamente." };
  if (!identity.canCreateWorkspace || identity.isPlatformAdmin) {
    return { error: "Seu usuário não tem permissão para criar workspaces." };
  }

  const name = str(formData, "name").replace(/\s+/g, " ");
  if (name.length < 2) return { error: "Informe o nome do workspace." };
  if (name.length > 60) return { error: "Use no máximo 60 caracteres." };

  const duplicate = await prisma.organization.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (duplicate) return { error: `Já existe um workspace chamado "${name}".` };

  const me = await prisma.user.findUnique({
    where: { id: identity.id },
    select: { organizationId: true },
  });
  if (!me) return { error: "Sessão expirada. Entre novamente." };

  const org = await prisma.$transaction(async (tx) => {
    const created = await tx.organization.create({ data: { name }, select: { id: true } });
    if (!me.organizationId) {
      await tx.user.update({
        where: { id: identity.id },
        data: { organizationId: created.id, role: "ADMIN" },
      });
    } else {
      await tx.organizationMember.create({
        data: { userId: identity.id, organizationId: created.id, role: "ADMIN" },
      });
    }
    return created;
  });

  await audit({
    actor: { id: identity.id, email: identity.email },
    action: "workspace.create",
    summary: `${identity.email} criou o workspace "${name}".`,
    targetType: "workspace",
    targetId: org.id,
  });

  await setSessionWorkspace(org.id);
  redirect("/");
}

export interface RenameWorkspaceState {
  error?: string;
  ok?: boolean;
  name?: string;
}

/**
 * Renomeia o workspace ativo da sessão — exclusivo de ADMIN nesse workspace
 * O id vem da sessão, nunca do form.
 */
export async function renameWorkspace(
  _prev: RenameWorkspaceState,
  formData: FormData,
): Promise<RenameWorkspaceState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sessão expirada. Entre novamente." };
  if (user.role !== "ADMIN") {
    return { error: "Apenas administradores podem renomear o workspace." };
  }

  const name = str(formData, "name").replace(/\s+/g, " ");
  if (name.length < 2) return { error: "Informe o nome do workspace." };
  if (name.length > 60) return { error: "Use no máximo 60 caracteres." };
  if (name === user.organizationName) return { ok: true, name };

  const duplicate = await prisma.organization.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      id: { not: user.organizationId },
    },
    select: { id: true },
  });
  if (duplicate) return { error: `Já existe um workspace chamado "${name}".` };

  await prisma.organization.update({
    where: { id: user.organizationId },
    data: { name },
  });

  revalidatePath("/", "layout");
  return { ok: true, name };
}
