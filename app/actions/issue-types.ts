"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { DEFAULT_ISSUE_TYPES, parseIssueTypeInput } from "@/lib/revision-lifecycle";

export interface IssueTypeState {
  error?: string;
  ok?: boolean;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function pathFor(clientId: string) {
  return `/settings/registers/clients/${clientId}`;
}

/** Cliente do workspace de quem está logado; senão null. */
async function ownClient(organizationId: string, clientId: string) {
  if (!clientId) return null;
  return prisma.client.findFirst({ where: { id: clientId, organizationId }, select: { id: true } });
}

function parseForm(fd: FormData) {
  return parseIssueTypeInput({
    code: fd.get("code"),
    description: fd.get("description"),
    closesDocument: fd.get("closesDocument"),
    phases: fd.getAll("phases"),
    documentTypes: fd.get("documentTypes"),
    sortOrder: fd.get("sortOrder"),
  });
}

export async function createIssueType(_prev: IssueTypeState, fd: FormData): Promise<IssueTypeState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const clientId = str(fd, "clientId");
  if (!(await ownClient(me.organizationId, clientId))) return { error: "Cliente não encontrado." };
  const parsed = parseForm(fd);
  if ("error" in parsed) return { error: parsed.error };
  const clash = await prisma.issueType.findUnique({
    where: { clientId_code: { clientId, code: parsed.value.code } },
    select: { id: true },
  });
  if (clash) return { error: `O código ${parsed.value.code} já existe para este cliente.` };
  await prisma.issueType.create({ data: { organizationId: me.organizationId, clientId, ...parsed.value } });
  revalidatePath(pathFor(clientId));
  return { ok: true };
}

export async function updateIssueType(_prev: IssueTypeState, fd: FormData): Promise<IssueTypeState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const id = str(fd, "id");
  const current = await prisma.issueType.findFirst({
    where: { id, organizationId: me.organizationId },
    select: { id: true, clientId: true },
  });
  if (!current) return { error: "Tipo de emissão não encontrado." };
  const parsed = parseForm(fd);
  if ("error" in parsed) return { error: parsed.error };
  const clash = await prisma.issueType.findFirst({
    where: { clientId: current.clientId, code: parsed.value.code, id: { not: id } },
    select: { id: true },
  });
  if (clash) return { error: `O código ${parsed.value.code} já existe para este cliente.` };
  // Revisões já emitidas guardam código e descrição copiados: o histórico não muda.
  await prisma.issueType.update({ where: { id }, data: parsed.value });
  revalidatePath(pathFor(current.clientId));
  return { ok: true };
}

export async function toggleIssueType(fd: FormData): Promise<void> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const id = str(fd, "id");
  const current = await prisma.issueType.findFirst({
    where: { id, organizationId: me.organizationId },
    select: { id: true, clientId: true, isActive: true },
  });
  if (!current) return;
  await prisma.issueType.update({ where: { id }, data: { isActive: !current.isActive } });
  revalidatePath(pathFor(current.clientId));
}

/** Carrega a lista inicial num cliente que ainda não tem nenhum tipo. */
export async function seedIssueTypes(_prev: IssueTypeState, fd: FormData): Promise<IssueTypeState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const clientId = str(fd, "clientId");
  if (!(await ownClient(me.organizationId, clientId))) return { error: "Cliente não encontrado." };
  const existing = await prisma.issueType.count({ where: { clientId } });
  if (existing > 0) return { error: "Este cliente já tem tipos de emissão cadastrados." };
  await prisma.issueType.createMany({
    data: DEFAULT_ISSUE_TYPES.map((t, i) => ({
      organizationId: me.organizationId,
      clientId,
      code: t.code,
      description: t.description,
      closesDocument: t.closesDocument ?? false,
      phases: [],
      documentTypes: [],
      sortOrder: (i + 1) * 10,
    })),
    skipDuplicates: true,
  });
  revalidatePath(pathFor(clientId));
  return { ok: true };
}
