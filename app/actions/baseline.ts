"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/authz";
import { projectIsWritable, READONLY_MESSAGE } from "@/lib/server/project-guard";
import { saveBaseline } from "@/lib/server/s-curve-service";

export interface BaselineState {
  ok?: string;
  error?: string;
  at?: number;
}

/** Salva uma nova linha de base (LB0 sem motivo; a partir da LB1, motivo obrigatório). */
export async function saveBaselineAction(_p: BaselineState, fd: FormData): Promise<BaselineState> {
  const me = await requireRole(["ADMIN", "MANAGER", "PLANNING"]);
  const projectId = String(fd.get("projectId") ?? "").trim();
  if (!projectId) return { error: "Projeto não identificado." };
  if (!(await projectIsWritable(projectId, me.organizationId))) return { error: READONLY_MESSAGE };
  const r = await saveBaseline(projectId, me.organizationId, { id: me.id, name: me.name }, String(fd.get("reason") ?? ""));
  if (r.error) return { error: r.error };
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/controle`);
  revalidatePath(`/projects/${projectId}/cronograma`);
  return { ok: `Linha de base LB${r.number} salva.`, at: Date.now() };
}
