"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { brazilianNationalHolidays } from "@/lib/deadline-settings";

export interface SettingsFormState {
  ok?: string;
  error?: string;
  at?: number;
}

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/** Inteiro ≥ min, ou nulo se vazio. `undefined` = inválido. */
function optInt(fd: FormData, key: string, min: number, max: number): number | null | undefined {
  const v = str(fd, key);
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

function optDecimal(fd: FormData, key: string, min: number, max: number): number | null | undefined {
  const v = str(fd, key).replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > min && n <= max ? Math.round(n * 100) / 100 : undefined;
}

function optBool(fd: FormData, key: string): boolean | null {
  const v = str(fd, key);
  return v === "true" ? true : v === "false" ? false : null;
}

function parseDay(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + "T00:00:00.000Z");
  return Number.isNaN(d.getTime()) ? null : d;
}

function readFields(fd: FormData) {
  const clientReviewDays = optInt(fd, "clientReviewDays", 0, 365);
  const reissueDays = optInt(fd, "reissueDays", 0, 365);
  const issuedProgressPct = optInt(fd, "issuedProgressPct", 0, 100);
  const hhPerA1 = optDecimal(fd, "hhPerA1", 0, 10_000);
  const errors: string[] = [];
  if (clientReviewDays === undefined) errors.push("Prazo de análise: dias úteis inteiros entre 0 e 365.");
  if (reissueDays === undefined) errors.push("Prazo de reemissão: dias úteis inteiros entre 0 e 365.");
  if (issuedProgressPct === undefined) errors.push("% do marco Emitiu: inteiro de 0 a 100.");
  if (hhPerA1 === undefined) errors.push("HH por A1: número maior que zero.");
  return { clientReviewDays, reissueDays, issuedProgressPct, hhPerA1, considerHolidays: optBool(fd, "considerHolidays"), errors };
}

async function projectOf(projectId: string, organizationId: string) {
  return prisma.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } });
}

function revalidateAll(projectId?: string) {
  revalidatePath("/settings/prazos");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
    revalidatePath(`/projects/${projectId}/prazos`);
    revalidatePath(`/projects/${projectId}/documents`);
  }
}

/** Padrões da organização. Campo vazio volta ao padrão de fábrica. */
export async function updateOrgDeadlineDefaults(_p: SettingsFormState, fd: FormData): Promise<SettingsFormState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const f = readFields(fd);
  if (f.errors.length) return { error: f.errors.join(" ") };
  await prisma.organization.update({
    where: { id: me.organizationId },
    data: {
      clientReviewDays: f.clientReviewDays ?? 5,
      reissueDays: f.reissueDays,
      issuedProgressPct: f.issuedProgressPct ?? 55,
      hhPerA1: f.hhPerA1 ?? 24,
      considerHolidays: f.considerHolidays ?? false,
    },
  });
  revalidateAll();
  return { ok: "Padrões salvos. Valem para os próximos prazos de todos os projetos que não têm valor próprio.", at: Date.now() };
}

/** Configuração do projeto. Campo vazio = herda da organização. */
export async function updateProjectDeadlineSettings(_p: SettingsFormState, fd: FormData): Promise<SettingsFormState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const projectId = str(fd, "projectId");
  if (!(await projectOf(projectId, me.organizationId))) return { error: "Projeto não encontrado." };
  const f = readFields(fd);
  if (f.errors.length) return { error: f.errors.join(" ") };
  await prisma.project.update({
    where: { id: projectId },
    data: {
      clientReviewDays: f.clientReviewDays,
      reissueDays: f.reissueDays,
      issuedProgressPct: f.issuedProgressPct,
      hhPerA1: f.hhPerA1,
      considerHolidays: f.considerHolidays,
    },
  });
  revalidateAll(projectId);
  return { ok: "Configuração do projeto salva. Vale para os próximos prazos; os já gravados não mudam.", at: Date.now() };
}

/** Acrescenta um dia não útil à organização (sem projeto) ou ao projeto. */
export async function addHoliday(_p: SettingsFormState, fd: FormData): Promise<SettingsFormState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const projectId = str(fd, "projectId") || null;
  if (projectId && !(await projectOf(projectId, me.organizationId))) return { error: "Projeto não encontrado." };
  const date = parseDay(str(fd, "date"));
  const name = str(fd, "name");
  if (!date) return { error: "Informe a data." };
  if (!name) return { error: "Informe o nome (ex.: Aniversário da cidade, parada da usina)." };
  const existing = await prisma.holiday.findFirst({
    where: { organizationId: me.organizationId, projectId, date },
    select: { id: true, excluded: true },
  });
  if (existing && !existing.excluded) return { error: "Essa data já está na lista." };
  if (existing) {
    await prisma.holiday.update({ where: { id: existing.id }, data: { excluded: false, name } });
  } else {
    await prisma.holiday.create({ data: { organizationId: me.organizationId, projectId, date, name } });
  }
  revalidateAll(projectId ?? undefined);
  return { ok: "Data incluída.", at: Date.now() };
}

/** Remove um dia da lista (da organização ou acrescentado no projeto). */
export async function removeHoliday(fd: FormData): Promise<void> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const id = str(fd, "holidayId");
  const row = await prisma.holiday.findFirst({ where: { id, organizationId: me.organizationId }, select: { projectId: true } });
  if (!row) return;
  await prisma.holiday.delete({ where: { id } });
  revalidateAll(row.projectId ?? undefined);
}

/** No projeto: deixa de considerar (ou volta a considerar) um feriado da organização. */
export async function toggleProjectHoliday(fd: FormData): Promise<void> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const projectId = str(fd, "projectId");
  const date = parseDay(str(fd, "date"));
  if (!date || !(await projectOf(projectId, me.organizationId))) return;
  const marker = await prisma.holiday.findFirst({
    where: { organizationId: me.organizationId, projectId, date, excluded: true },
    select: { id: true },
  });
  if (marker) {
    await prisma.holiday.delete({ where: { id: marker.id } });
  } else {
    await prisma.holiday.create({
      data: { organizationId: me.organizationId, projectId, date, name: str(fd, "name") || "Desconsiderado no projeto", excluded: true },
    });
  }
  revalidateAll(projectId);
}

/** Pré-carga dos feriados nacionais de um ano na organização (pula os que já existem). */
export async function loadNationalHolidays(_p: SettingsFormState, fd: FormData): Promise<SettingsFormState> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  const year = Number(str(fd, "year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: "Ano inválido." };
  const list = brazilianNationalHolidays(year);
  const existing = await prisma.holiday.findMany({
    where: { organizationId: me.organizationId, projectId: null, date: { in: list.map((h) => new Date(h.date + "T00:00:00.000Z")) } },
    select: { date: true },
  });
  const have = new Set(existing.map((e) => e.date.toISOString().slice(0, 10)));
  const toCreate = list.filter((h) => !have.has(h.date));
  if (toCreate.length) {
    await prisma.holiday.createMany({
      data: toCreate.map((h) => ({ organizationId: me.organizationId, date: new Date(h.date + "T00:00:00.000Z"), name: h.name })),
    });
  }
  revalidateAll();
  return { ok: `${toCreate.length} feriado(s) de ${year} incluído(s). Remova os que não se aplicam.`, at: Date.now() };
}
