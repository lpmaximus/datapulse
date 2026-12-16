"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/authz";
import { projectIsWritable, READONLY_MESSAGE } from "@/lib/server/project-guard";
import { applyImport, planImport } from "@/lib/server/mspdi-service";
import type { ImportPlan } from "@/lib/mspdi";

export interface MsImportState {
  error?: string;
  applied?: boolean;
  fileName?: string;
  projectName?: string;
  created?: number;
  updated?: number;
  missing?: string[];
  warnings?: string[];
  hasBaseline?: boolean;
  moved?: { name: string; from: string | null; to: string | null }[];
  newRows?: string[];
  at?: number;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function summarize(plan: ImportPlan, fileName: string, applied: boolean): MsImportState {
  return {
    applied,
    fileName,
    projectName: plan.projectName,
    created: plan.created,
    updated: plan.updated,
    missing: plan.missing.map((m) => m.name),
    warnings: plan.warnings.slice(0, 40),
    hasBaseline: plan.hasBaseline,
    moved: plan.items.filter((i) => i.finishChanged).slice(0, 60).map((i) => ({ name: i.name, from: day(i.fromFinish), to: day(i.finish) })),
    newRows: plan.items.filter((i) => !i.matchId).slice(0, 60).map((i) => i.name),
    at: Date.now(),
  };
}

async function readFile(fd: FormData): Promise<{ xml?: string; name?: string; error?: string }> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Selecione o arquivo XML exportado do MS Project." };
  if (!/\.xml$/i.test(file.name)) return { error: "Use o XML do Project (Arquivo › Salvar como › XML). O .mpp não é lido." };
  if (file.size > 10 * 1024 * 1024) return { error: "Arquivo acima de 10 MB." };
  return { xml: await file.text(), name: file.name };
}

/** Prévia (`apply` = "0") ou importação (`apply` = "1") do XML do MS Project. */
export async function msProjectImport(_p: MsImportState, fd: FormData): Promise<MsImportState> {
  const me = await requireRole(["ADMIN", "MANAGER", "PLANNING"]);
  const projectId = String(fd.get("projectId") ?? "").trim();
  if (!projectId) return { error: "Projeto não identificado." };
  if (!(await projectIsWritable(projectId, me.organizationId))) return { error: READONLY_MESSAGE };
  const f = await readFile(fd);
  if (f.error || !f.xml) return { error: f.error };
  const apply = String(fd.get("apply") ?? "") === "1";
  if (!apply) {
    const { plan, error } = await planImport(projectId, me.organizationId, f.xml);
    if (error || !plan) return { error };
    return summarize(plan, f.name!, false);
  }
  const r = await applyImport(projectId, me.organizationId, { id: me.id, name: me.name }, f.xml, f.name!, {
    cancelMissing: fd.get("cancelMissing") === "on",
    createBaseline: fd.get("createBaseline") === "on",
  });
  if (r.error || !r.plan) return { error: r.error };
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/cronograma`);
  revalidatePath(`/projects/${projectId}/controle`);
  return summarize(r.plan, f.name!, true);
}
