/**
 * Edições da grade do cronograma — puro (testado em test/schedule-grid.test.mjs).
 *
 * A grade trabalha sobre uma cópia das linhas e das dependências; cada edição
 * vira um novo estado, que o motor (`lib/schedule.ts`) recalcula para a
 * prévia. Só depois de o gerente confirmar o serviço grava.
 *
 * Regras "sem engessar" (decisão de 15/12/2026):
 * - Digitar início numa atividade automática fixa "não iniciar antes de" essa
 *   data (como o Project). Em manual, a data vale como está.
 * - Digitar término numa automática muda a duração; em manual, o término.
 * - Informar predecessoras numa atividade manual a torna automática (senão a
 *   ligação não teria efeito) — fica dito na prévia.
 * - Editar a duração desliga o "duração pelo HH" (valor à mão), até o gerente
 *   voltar ao calculado.
 */

import {
  WorkCalendar,
  parsePredecessors,
  type ConstraintType,
  type DependencyType,
  type ScheduleDependency,
  type ScheduleMode,
} from "./schedule";
import { validateHierarchyMove } from "./tasks";

export interface GridRow {
  id: string;
  /** Número da linha (Id), na ordem da EDT. */
  ref: number;
  name: string;
  parentId: string | null;
  kind: "TASK" | "MILESTONE";
  mode: ScheduleMode;
  durationDays: number | null;
  durationFromHH: boolean;
  hh: number | null;
  crew: number | null;
  start: Date | null;
  finish: Date | null;
  constraint: ConstraintType;
  constraintDate: Date | null;
  status: string;
  sortOrder: number;
}

export type GridEdit =
  | { field: "duration"; value: number | null }
  | { field: "start"; value: Date | null }
  | { field: "finish"; value: Date | null }
  | { field: "mode"; value: ScheduleMode }
  | { field: "predecessors"; value: string }
  | { field: "crew"; value: number | null }
  | { field: "hh"; value: number | null }
  | { field: "durationFromHH"; value: boolean }
  | { field: "constraint"; value: ConstraintType; date?: Date | null }
  | { field: "indent" }
  | { field: "outdent" }
  | { field: "name"; value: string }
  | { field: "kind"; value: "TASK" | "MILESTONE" };

export interface GridState {
  rows: GridRow[];
  deps: ScheduleDependency[];
}

export interface EditOutcome {
  state: GridState;
  error: string | null;
  notes: string[];
}

/** Ordem da EDT em profundidade (pai, depois filhas por sortOrder). */
export function wbsOrder(rows: GridRow[]): GridRow[] {
  const kids = new Map<string | null, GridRow[]>();
  for (const r of rows) {
    const key = r.parentId && rows.some((p) => p.id === r.parentId) ? r.parentId : null;
    (kids.get(key) ?? kids.set(key, []).get(key)!).push(r);
  }
  for (const list of kids.values()) list.sort((a, b) => a.sortOrder - b.sortOrder || a.ref - b.ref);
  const out: GridRow[] = [];
  const walk = (pid: string | null, guard = 0) => {
    if (guard > 50) return;
    for (const r of kids.get(pid) ?? []) {
      out.push(r);
      walk(r.id, guard + 1);
    }
  };
  walk(null);
  return out;
}

/** Código EDT (1, 1.2, 1.2.3) por id. */
export function wbsCodes(rows: GridRow[]): Map<string, string> {
  const codes = new Map<string, string>();
  const counters = new Map<string | null, number>();
  for (const r of wbsOrder(rows)) {
    const pid = r.parentId && codes.has(r.parentId) ? r.parentId : null;
    const n = (counters.get(pid) ?? 0) + 1;
    counters.set(pid, n);
    codes.set(r.id, pid ? `${codes.get(pid)}.${n}` : String(n));
  }
  return codes;
}

/** Predecessoras em texto, pelo código EDT (ex.: "1.5.1.1; 1.5.2.1TI+2"). */
export function predecessorText(rowId: string, state: GridState): string {
  const refOf = wbsCodes(state.rows);
  const order = new Map(wbsOrder(state.rows).map((r, i) => [r.id, i]));
  const labels: Record<DependencyType, string> = { FS: "TI", SS: "II", FF: "TT", SF: "IT" };
  return state.deps
    .filter((d) => d.successorId === rowId && refOf.has(d.predecessorId))
    .sort((a, b) => (order.get(a.predecessorId) ?? 0) - (order.get(b.predecessorId) ?? 0))
    .map((d) => {
      const t = d.type === "FS" && d.lagDays === 0 ? "" : labels[d.type];
      const lag = d.lagDays ? (d.lagDays > 0 ? `+${d.lagDays}` : `${d.lagDays}`) : "";
      return `${refOf.get(d.predecessorId)}${t}${lag}`;
    })
    .join("; ");
}

export function applyGridEdit(
  state: GridState,
  rowId: string,
  edit: GridEdit,
  holidays: ReadonlyArray<string> = [],
): EditOutcome {
  const cal = new WorkCalendar(holidays);
  const rows = state.rows.map((r) => ({ ...r }));
  let deps = state.deps.map((d) => ({ ...d }));
  const notes: string[] = [];
  const row = rows.find((r) => r.id === rowId);
  if (!row) return { state, error: "Linha não encontrada.", notes };
  const fail = (error: string): EditOutcome => ({ state, error, notes: [] });
  const isSummary = rows.some((r) => r.parentId === rowId);
  const summaryBlock = "Resumo é calculado pelas filhas: edite as atividades abaixo dele.";

  switch (edit.field) {
    case "kind": {
      if (isSummary) return fail(summaryBlock);
      if (row.kind === edit.value) break;
      row.kind = edit.value;
      if (edit.value === "MILESTONE") {
        row.durationDays = 0;
        row.durationFromHH = false;
        if (row.mode === "MANUAL" && row.finish) row.start = row.finish;
        notes.push("Virou marco: ponto de entrega com duração zero, no término atual.");
      } else {
        row.durationDays = Math.max(1, row.durationDays ?? 1);
        if (row.mode === "MANUAL" && row.start && row.finish && row.finish < row.start) row.finish = row.start;
        notes.push("Virou atividade: informe a duração ou marque “pelo HH” para calcular pelos documentos.");
      }
      break;
    }
    case "name": {
      if (!edit.value.trim()) return fail("Informe o nome.");
      row.name = edit.value.trim();
      break;
    }
    case "duration": {
      if (isSummary) return fail(summaryBlock);
      if (edit.value != null && (!Number.isInteger(edit.value) || edit.value < 0 || edit.value > 3650)) {
        return fail("Duração em dias úteis inteiros (0 a 3650).");
      }
      if (row.kind === "MILESTONE" && edit.value) return fail("Marco tem duração zero.");
      row.durationDays = edit.value;
      if (row.durationFromHH) {
        row.durationFromHH = false;
        notes.push("Duração informada à mão: deixa de acompanhar o HH até voltar ao calculado.");
      }
      if (row.mode === "MANUAL" && row.start && edit.value) row.finish = cal.add(row.start, edit.value - 1);
      break;
    }
    case "start": {
      if (isSummary) return fail(summaryBlock);
      if (row.mode === "MANUAL") {
        row.start = edit.value;
        if (edit.value && row.durationDays) row.finish = cal.add(edit.value, Math.max(0, row.durationDays - 1));
      } else if (edit.value) {
        row.constraint = "SNET";
        row.constraintDate = edit.value;
        notes.push("Início digitado numa atividade automática: vira restrição “não iniciar antes de”.");
      } else {
        row.constraint = "ASAP";
        row.constraintDate = null;
      }
      break;
    }
    case "finish": {
      if (isSummary) return fail(summaryBlock);
      if (!edit.value) return fail("Informe o término.");
      const st = row.start ?? edit.value;
      if (edit.value < st) return fail("O término não pode ser antes do início.");
      if (row.mode === "MANUAL") {
        row.finish = edit.value;
        row.durationDays = cal.span(st, edit.value);
      } else {
        row.durationDays = row.kind === "MILESTONE" ? 0 : cal.span(st, edit.value);
        notes.push("Término digitado numa atividade automática: muda a duração.");
      }
      if (row.durationFromHH) row.durationFromHH = false;
      break;
    }
    case "mode": {
      if (isSummary) return fail(summaryBlock);
      row.mode = edit.value;
      if (edit.value === "AUTO" && row.start && row.constraint === "ASAP" && !deps.some((d) => d.successorId === rowId)) {
        row.constraint = "SNET";
        row.constraintDate = row.start;
        notes.push("Sem predecessoras: a atividade automática fica presa ao início atual (“não iniciar antes de”).");
      }
      break;
    }
    case "constraint": {
      if (isSummary) return fail(summaryBlock);
      if (edit.value !== "ASAP" && !edit.date) return fail("Informe a data da restrição.");
      row.constraint = edit.value;
      row.constraintDate = edit.value === "ASAP" ? null : edit.date ?? null;
      break;
    }
    case "predecessors": {
      if (isSummary) return fail("Ligue atividades, não resumos.");
      const parsed = parsePredecessors(edit.value);
      if (parsed.error) return fail(parsed.error);
      const codes = wbsCodes(rows);
      const byRef = new Map(rows.map((r) => [codes.get(r.id)!, r]));
      const next: ScheduleDependency[] = [];
      for (const p of parsed.items) {
        const pred = byRef.get(p.ref);
        if (!pred) return fail(`Não existe a linha de EDT ${p.ref}.`);
        if (pred.id === rowId) return fail("Uma atividade não pode ser predecessora dela mesma.");
        if (rows.some((r) => r.parentId === pred.id)) return fail(`A linha ${p.ref} é um resumo: ligue uma atividade (EDT mais detalhado).`);
        next.push({ predecessorId: pred.id, successorId: rowId, type: p.type, lagDays: p.lagDays });
      }
      deps = [...deps.filter((d) => d.successorId !== rowId), ...next];
      if (next.length && row.mode === "MANUAL") {
        row.mode = "AUTO";
        notes.push("Com predecessoras, a atividade passa a automática (em manual a ligação não teria efeito).");
      }
      if (next.length && row.constraint === "SNET" && row.constraintDate) {
        notes.push("A restrição “não iniciar antes de” continua valendo junto com as predecessoras.");
      }
      break;
    }
    case "crew": {
      if (edit.value != null && !(edit.value > 0 && edit.value <= 1000)) return fail("Pessoas: número maior que zero.");
      row.crew = edit.value;
      break;
    }
    case "hh": {
      if (edit.value != null && !(edit.value >= 0)) return fail("HH inválido.");
      row.hh = edit.value;
      break;
    }
    case "durationFromHH": {
      if (isSummary) return fail(summaryBlock);
      row.durationFromHH = edit.value;
      break;
    }
    case "indent": {
      const ordered = wbsOrder(rows);
      const siblings = ordered.filter((r) => (r.parentId ?? null) === (row.parentId ?? null));
      const idx = siblings.findIndex((r) => r.id === rowId);
      if (idx <= 0) return fail("Para recuar à direita, precisa haver uma linha acima no mesmo nível.");
      const newParent = siblings[idx - 1];
      const err = validateHierarchyMove(rows, rowId, newParent.id);
      if (err) return fail(err);
      if (newParent.kind === "TASK" && !rows.some((r) => r.parentId === newParent.id)) {
        deps = deps.filter((d) => d.predecessorId !== newParent.id && d.successorId !== newParent.id);
        notes.push(`"${newParent.name}" vira resumo: as dependências dela foram removidas.`);
      }
      row.parentId = newParent.id;
      row.sortOrder = Math.max(0, ...rows.filter((r) => r.parentId === newParent.id && r.id !== rowId).map((r) => r.sortOrder + 1));
      break;
    }
    case "outdent": {
      if (!row.parentId) return fail("A linha já está no primeiro nível.");
      const parent = rows.find((r) => r.id === row.parentId);
      row.parentId = parent?.parentId ?? null;
      row.sortOrder = (parent?.sortOrder ?? 0) + 1;
      for (const r of rows) {
        if (r.id !== rowId && (r.parentId ?? null) === row.parentId && r.sortOrder >= row.sortOrder) r.sortOrder += 1;
      }
      break;
    }
  }
  return { state: { rows, deps }, error: null, notes };
}
