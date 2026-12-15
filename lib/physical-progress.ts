/**
 * Avanço físico real pelos documentos (fase 1 do módulo de prazos).
 *
 * Módulo puro. O avanço não é digitado: vem de dois marcos fixos do trâmite,
 * com o percentual do primeiro definido pelo usuário:
 *   - Emitiu  = 1ª emissão para análise (evento SUBMITTED mais antigo) → X%
 *   - Aprovou = aprovação do documento (evento APPROVED mais antigo)   → 100%
 * Comentado, reprovado e APCR não somam. Cancelado sai do cálculo.
 * As datas são as do evento (o "Enviado em"/"Data do retorno" informado),
 * então o histórico se reconstrói mesmo em cadastro retroativo.
 *
 * Peso de cada documento = A1 equivalente × HH por A1. Documento sem formato
 * entra com o peso médio dos que têm formato (ou 1 A1, se nenhum tiver).
 */

import { a1Equivalent, type SheetFormat } from "./documents";

export interface ProgressTransition {
  action: string;
  createdAt: Date;
}

export interface ProgressRevision {
  status: string;
  sequence: number;
  transitions: ProgressTransition[];
}

export interface DocumentProgressInput {
  id: string;
  sheetFormat: SheetFormat | null;
  sheetCount: number;
  revisions: ProgressRevision[];
}

export interface DocumentMilestones {
  id: string;
  /** A1 equivalente; nulo = sem formato. */
  a1: number | null;
  issuedAt: Date | null;
  approvedAt: Date | null;
  cancelled: boolean;
}

export function documentMilestones(doc: DocumentProgressInput): DocumentMilestones {
  let issuedAt: Date | null = null;
  let approvedAt: Date | null = null;
  for (const r of doc.revisions) {
    for (const t of r.transitions) {
      if (t.action === "SUBMITTED" && (!issuedAt || t.createdAt < issuedAt)) issuedAt = t.createdAt;
      if (t.action === "APPROVED" && (!approvedAt || t.createdAt < approvedAt)) approvedAt = t.createdAt;
    }
  }
  // Aprovado sem envio registrado (legado/importação): a emissão é a própria aprovação.
  if (approvedAt && !issuedAt) issuedAt = approvedAt;
  const latest = [...doc.revisions].sort((a, b) => b.sequence - a.sequence)[0];
  return {
    id: doc.id,
    a1: a1Equivalent(doc.sheetFormat, doc.sheetCount),
    issuedAt,
    approvedAt,
    cancelled: latest?.status === "CANCELLED",
  };
}

/** Avanço de um documento (0–100) na data `at`. */
export function documentProgressAt(m: DocumentMilestones, at: Date, issuedPct: number): number {
  if (m.approvedAt && m.approvedAt <= at) return 100;
  if (m.issuedAt && m.issuedAt <= at) return issuedPct;
  return 0;
}

export interface WeightedDoc extends DocumentMilestones {
  /** Peso em A1 equivalente efetivamente usado. */
  weightA1: number;
  /** true quando o peso é o médio (documento sem formato). */
  estimatedWeight: boolean;
}

export function weightDocuments(docs: DocumentMilestones[]): WeightedDoc[] {
  const active = docs.filter((d) => !d.cancelled);
  const withFormat = active.filter((d) => d.a1 != null && d.a1 > 0);
  const avg = withFormat.length
    ? withFormat.reduce((s, d) => s + (d.a1 as number), 0) / withFormat.length
    : 1;
  return active.map((d) => ({
    ...d,
    weightA1: d.a1 != null && d.a1 > 0 ? d.a1 : avg,
    estimatedWeight: !(d.a1 != null && d.a1 > 0),
  }));
}

export interface ProgressSummary {
  /** 0–100. */
  pct: number;
  totalA1: number;
  totalHH: number;
  earnedHH: number;
  documents: number;
  issued: number;
  approved: number;
  withoutFormat: number;
}

export function progressSummary(
  docs: WeightedDoc[],
  at: Date,
  issuedPct: number,
  hhPerA1: number,
): ProgressSummary {
  const totalA1 = docs.reduce((s, d) => s + d.weightA1, 0);
  const earnedA1 = docs.reduce((s, d) => s + (d.weightA1 * documentProgressAt(d, at, issuedPct)) / 100, 0);
  return {
    pct: totalA1 > 0 ? (earnedA1 / totalA1) * 100 : 0,
    totalA1,
    totalHH: totalA1 * hhPerA1,
    earnedHH: earnedA1 * hhPerA1,
    documents: docs.length,
    issued: docs.filter((d) => d.issuedAt && d.issuedAt <= at).length,
    approved: docs.filter((d) => d.approvedAt && d.approvedAt <= at).length,
    withoutFormat: docs.filter((d) => d.estimatedWeight).length,
  };
}

export interface CurvePoint {
  date: string; // AAAA-MM-DD
  pct: number;
  earnedHH: number;
}

/**
 * Curva realizada: um ponto por semana (fim de cada semana) da primeira
 * emissão até `until`, mais o ponto de `until`.
 */
export function realizedCurve(
  docs: WeightedDoc[],
  until: Date,
  issuedPct: number,
  hhPerA1: number,
): CurvePoint[] {
  const first = docs
    .map((d) => d.issuedAt)
    .filter((d): d is Date => !!d)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  if (!first) return [];
  const WEEK = 7 * 86_400_000;
  const points: CurvePoint[] = [];
  const startDay = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate());
  // Começa na véspera da 1ª emissão (0%), para a curva sair do zero.
  for (let t = startDay - 86_400_000; t < until.getTime(); t += WEEK) {
    const at = new Date(t + 86_400_000 - 1);
    const s = progressSummary(docs, at, issuedPct, hhPerA1);
    points.push({ date: at.toISOString().slice(0, 10), pct: round1(s.pct), earnedHH: round1(s.earnedHH) });
  }
  const end = progressSummary(docs, until, issuedPct, hhPerA1);
  points.push({ date: until.toISOString().slice(0, 10), pct: round1(end.pct), earnedHH: round1(end.earnedHH) });
  return points;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
