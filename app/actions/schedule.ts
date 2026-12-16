"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { projectIsWritable, READONLY_MESSAGE } from "@/lib/server/project-guard";
import { recalculateProjectDRI } from "@/lib/server/dri-service";
import { isPackageType } from "@/lib/tasks";
import {
  applySchedule,
  loadScheduleContext,
  previewSchedule,
  syncActivitiesFromDocuments,
} from "@/lib/server/schedule-service";
import type { GridEdit } from "@/lib/schedule-grid";

/** Edição como chega do navegador (datas em AAAA-MM-DD). */
export interface RawEdit {
  field: GridEdit["field"];
  value?: string | number | boolean | null;
  date?: string | null;
}

export interface PreviewChangeDTO {
  id: string;
  name: string;
  fromStart: string | null;
  toStart: string;
  fromFinish: string | null;
  toFinish: string;
  finishShift: number | null;
}

export interface SchedulePreviewDTO {
  error?: string;
  changes?: PreviewChangeDTO[];
  notes?: string[];
  warnings?: string[];
  projectFinishFrom?: string | null;
  projectFinishTo?: string | null;
  applied?: boolean;
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const parseDay = (v: unknown): Date | null => {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + "T00:00:00.000Z");
  return Number.isNaN(d.getTime()) ? null : d;
};
const optNum = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

function toGridEdit(raw: RawEdit): GridEdit | string {
  switch (raw.field) {
    case "duration": {
      const n = optNum(raw.value);
      if (Number.isNaN(n)) return "Duração inválida.";
      return { field: "duration", value: n == null ? null : Math.round(n) };
    }
    case "start":
      return { field: "start", value: parseDay(raw.value) };
    case "finish":
      return { field: "finish", value: parseDay(raw.value) };
    case "mode":
      return { field: "mode", value: raw.value === "MANUAL" ? "MANUAL" : "AUTO" };
    case "predecessors":
      return { field: "predecessors", value: String(raw.value ?? "") };
    case "crew":
    case "hh": {
      const n = optNum(raw.value);
      if (Number.isNaN(n)) return raw.field === "crew" ? "Pessoas inválido." : "HH inválido.";
      return { field: raw.field, value: n };
    }
    case "durationFromHH":
      return { field: "durationFromHH", value: Boolean(raw.value) };
    case "constraint": {
      const v = raw.value === "SNET" || raw.value === "MSO" ? raw.value : "ASAP";
      return { field: "constraint", value: v, date: parseDay(raw.date) };
    }
    case "indent":
    case "outdent":
      return { field: raw.field };
    case "name":
      return { field: "name", value: String(raw.value ?? "") };
    case "kind":
      return { field: "kind", value: raw.value === "MILESTONE" ? "MILESTONE" : "TASK" };
    default:
      return "Edição desconhecida.";
  }
}

const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 100;

async function guard(projectId: unknown) {
  const me = await requireRole(["ADMIN", "MANAGER", "PLANNING"]);
  // Id ausente nunca chega ao Prisma (`id: undefined` = sem filtro).
  if (!isId(projectId)) return { me, error: "Projeto não identificado." };
  if (!(await projectIsWritable(projectId, me.organizationId))) return { me, error: READONLY_MESSAGE };
  return { me, error: null as string | null };
}

function revalidate(projectId: string) {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/cronograma`);
  revalidatePath(`/projects/${projectId}/documents`);
  revalidatePath("/");
  revalidatePath("/my-work");
}

/**
 * Calcula o efeito de uma edição (ou só recalcula, sem `rowId`) e, com
 * `apply`, grava. Sem `apply`, nada muda no banco: é a prévia de impacto.
 */
export async function scheduleEdit(input: {
  projectId: string;
  rowId?: string | null;
  edit?: RawEdit | null;
  apply?: boolean;
  reason?: string | null;
}): Promise<SchedulePreviewDTO> {
  if (!input || typeof input !== "object") return { error: "Requisição inválida." };
  const { me, error } = await guard(input.projectId);
  if (error) return { error };
  if (input.rowId != null && !isId(input.rowId)) return { error: "Linha inválida." };
  const ctx = await loadScheduleContext(input.projectId, me.organizationId);
  if (!ctx) return { error: "Projeto não encontrado." };

  let edit: { rowId: string; edit: GridEdit } | undefined;
  if (input.rowId && input.edit) {
    const e = toGridEdit(input.edit);
    if (typeof e === "string") return { error: e };
    edit = { rowId: input.rowId, edit: e };
  }
  // Marco é só o ponto de entrega: não pode ter documentos nem ser pacote de emissão.
  if (edit?.edit.field === "kind" && edit.edit.value === "MILESTONE") {
    const [docs, revisions] = await Promise.all([
      prisma.document.count({ where: { scheduleTaskId: edit.rowId, projectId: ctx.projectId } }),
      prisma.documentRevision.count({ where: { milestoneId: edit.rowId } }),
    ]);
    if (docs) return { error: `Esta linha tem ${docs} documento(s) vinculado(s). Desvincule ou mova os documentos antes de transformá-la em marco.` };
    if (revisions) return { error: "Esta linha é um pacote de emissão de documentos e não pode virar marco." };
  }
  const preview = previewSchedule(ctx, edit);
  if (preview.error) return { error: preview.error };

  if (input.apply) {
    await applySchedule(ctx, preview, {
      actorId: me.id,
      sourceTaskId: input.rowId ?? null,
      reason: input.reason?.trim() || null,
    });
    revalidate(input.projectId);
  }
  return {
    applied: Boolean(input.apply),
    changes: preview.changes.map((c) => ({
      id: c.id,
      name: c.name,
      fromStart: day(c.fromStart),
      toStart: day(c.toStart)!,
      fromFinish: day(c.fromFinish),
      toFinish: day(c.toFinish)!,
      finishShift: c.finishShift,
    })),
    notes: preview.notes,
    warnings: preview.warnings,
    projectFinishFrom: day(preview.projectFinishFrom),
    projectFinishTo: day(preview.projectFinishTo),
  };
}

/** Nova linha no cronograma (automática), logo abaixo de `afterId`, no mesmo nível. */
export async function addScheduleRow(input: {
  projectId: string;
  afterId?: string | null;
  name: string;
  kind: "TASK" | "MILESTONE";
  durationDays?: number | null;
}): Promise<{ error?: string; id?: string }> {
  if (!input || typeof input !== "object") return { error: "Requisição inválida." };
  const { error } = await guard(input.projectId);
  if (error) return { error };
  if (input.afterId != null && !isId(input.afterId)) return { error: "Linha inválida." };
  const name = String(input.name ?? "").trim();
  if (!name) return { error: "Informe o nome." };
  const after = input.afterId
    ? await prisma.milestone.findFirst({ where: { id: input.afterId, projectId: input.projectId }, select: { parentId: true, sortOrder: true } })
    : null;
  const parentId = after?.parentId ?? null;
  const sortOrder = after ? after.sortOrder + 1 : 100_000;
  if (after) {
    await prisma.milestone.updateMany({
      where: { projectId: input.projectId, parentId, sortOrder: { gte: sortOrder } },
      data: { sortOrder: { increment: 1 } },
    });
  }
  const created = await prisma.milestone.create({
    data: {
      projectId: input.projectId,
      name,
      kind: input.kind === "MILESTONE" ? "MILESTONE" : "TASK",
      parentId,
      sortOrder,
      scheduleMode: "AUTO",
      durationDays: input.kind === "MILESTONE" ? 0 : Math.max(1, Math.round(input.durationDays ?? 1)),
    },
    select: { id: true },
  });
  const r = await scheduleEdit({ projectId: input.projectId, apply: true, rowId: created.id });
  if (r.error) return { error: r.error };
  return { id: created.id };
}

/** Vincula (ou desvincula, com taskId nulo) documentos a uma atividade do cronograma. */
export async function linkDocumentsToActivity(input: {
  projectId: string;
  taskId: string | null;
  documentIds: string[];
}): Promise<{ error?: string; ok?: boolean }> {
  if (!input || typeof input !== "object") return { error: "Requisição inválida." };
  const { me, error } = await guard(input.projectId);
  if (error) return { error };
  if (input.taskId != null && !isId(input.taskId)) return { error: "Atividade inválida." };
  if (!Array.isArray(input.documentIds) || !input.documentIds.every(isId)) return { error: "Documentos inválidos." };
  if (input.taskId) {
    const task = await prisma.milestone.findFirst({ where: { id: input.taskId, projectId: input.projectId }, select: { id: true, kind: true } });
    if (!task) return { error: "Atividade não encontrada." };
    const hasChildren = await prisma.milestone.count({ where: { parentId: input.taskId } });
    if (hasChildren) return { error: "Vincule documentos a uma atividade, não a um resumo." };
    if (task.kind === "MILESTONE") {
      return { error: "Marco é o ponto de entrega (duração zero) e não recebe documentos. Vincule a uma atividade, ou mude o Tipo desta linha para Atividade." };
    }
  }
  await prisma.document.updateMany({
    where: { id: { in: input.documentIds }, projectId: input.projectId },
    data: { scheduleTaskId: input.taskId },
  });
  await syncActivitiesFromDocuments(input.projectId, me.organizationId);
  // Duração pelo HH pode ter mudado.
  await scheduleEdit({ projectId: input.projectId, apply: true });
  revalidate(input.projectId);
  return { ok: true };
}

/** Palavra que a pessoa digita para confirmar a exclusão do cronograma inteiro. */
export const DELETE_SCHEDULE_CONFIRM = "EXCLUIR";

export interface DeleteScheduleResult {
  ok?: boolean;
  error?: string;
  deleted?: number;
  kept?: number;
}

/**
 * Exclui o cronograma inteiro do projeto (todas as atividades, marcos e
 * resumos), para recomeçar — por exemplo, ao revisar tudo ou trocar por um
 * arquivo novo do Project. Só ADMIN/MANAGER (Planejamento não exclui).
 *
 * Como em `deleteTask`: documentos vinculados ficam sem atividade (não são
 * apagados); impedimentos, avaliações, dependências e histórico de prazo das
 * linhas vão junto; não dá para desfazer. Pacotes de revisão que já têm
 * revisões de documento NÃO são excluídos (as revisões ficariam sem pacote) e
 * o marco que os contém também fica — a resposta diz quantas linhas ficaram.
 * Exige digitar "EXCLUIR".
 */
export async function deleteWholeSchedule(input: {
  projectId: string;
  confirm: string;
}): Promise<DeleteScheduleResult> {
  const me = await requireRole(["ADMIN", "MANAGER"]);
  if (!input || typeof input !== "object") return { error: "Requisição inválida." };
  if (!isId(input.projectId)) return { error: "Projeto não identificado." };
  if (String(input.confirm ?? "").trim().toUpperCase() !== DELETE_SCHEDULE_CONFIRM) {
    return { error: `Digite ${DELETE_SCHEDULE_CONFIRM} para confirmar.` };
  }
  if (!(await projectIsWritable(input.projectId, me.organizationId))) return { error: READONLY_MESSAGE };

  const project = await prisma.project.findFirst({
    where: { id: input.projectId, organizationId: me.organizationId },
    select: { id: true },
  });
  if (!project) return { error: "Projeto não encontrado." };

  const all = await prisma.milestone.findMany({
    where: { projectId: project.id },
    select: { id: true, parentId: true, type: true },
  });
  if (all.length === 0) return { ok: true, deleted: 0, kept: 0 };

  // Pacotes com revisões ficam, junto com toda a cadeia de pais deles.
  const withRevisions = new Set(
    (
      await prisma.documentRevision.findMany({
        where: { milestoneId: { in: all.map((t) => t.id) } },
        select: { milestoneId: true },
        distinct: ["milestoneId"],
      })
    ).map((r) => r.milestoneId),
  );
  const byId = new Map(all.map((t) => [t.id, t]));
  const keep = new Set<string>();
  for (const t of all) {
    if (!isPackageType(t.type) || !withRevisions.has(t.id)) continue;
    for (let cur: typeof t | undefined = t; cur && !keep.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      keep.add(cur.id);
    }
  }

  const toDelete = all.filter((t) => !keep.has(t.id)).map((t) => t.id);
  if (toDelete.length) {
    await prisma.milestone.deleteMany({ where: { projectId: project.id, id: { in: toDelete } } });
  }
  await recalculateProjectDRI(project.id);
  revalidate(project.id);
  return { ok: true, deleted: toDelete.length, kept: keep.size };
}
