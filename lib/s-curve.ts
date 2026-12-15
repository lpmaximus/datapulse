/**
 * Curva S em HH (fase 3 do módulo de prazos). Módulo puro.
 *
 * Quatro séries, acumuladas, em HH e em % do orçamento da linha de base (BAC):
 * - Planejado: HH de cada atividade da linha de base distribuído por igual
 *   nos dias úteis entre o início e o término da linha de base (como o Project).
 * - Agregado (físico): HH ganho pelos documentos — Emitiu = X%, Aprovou = 100%
 *   (decisão de 15/12/2026: avanço real, nada estimado). Atividade sem
 *   documento ganha o HH quando é concluída; em andamento, o avanço informado
 *   conta a partir de hoje (não há histórico dele).
 * - Real: horas apontadas no projeto.
 * - Tendência: o agregado até hoje + o HH que falta de cada atividade
 *   distribuído entre hoje e o término previsto atual.
 */

import { WorkCalendar } from "./schedule";

export interface CurveDoc {
  hh: number;
  issuedAt: Date | null;
  approvedAt: Date | null;
}

export interface CurveActivity {
  id: string;
  name: string;
  /** HH atual (documentos ou informado). */
  hh: number;
  baseline: { start: Date; finish: Date; hh: number } | null;
  current: { start: Date | null; finish: Date | null };
  /** 0–100 hoje. */
  progress: number;
  done: boolean;
  actualFinish: Date | null;
  docs: CurveDoc[];
}

export interface CurveTimeEntry {
  date: Date;
  hours: number;
}

export interface CurveInput {
  activities: CurveActivity[];
  timeEntries: CurveTimeEntry[];
  issuedPct: number;
  today: Date;
  holidays?: ReadonlyArray<string>;
  /** Score do DRI do projeto ao longo do tempo. */
  dri?: { date: Date; score: number }[];
}

export interface CurvePointS {
  date: string;
  planned: number | null;
  earned: number | null;
  actual: number | null;
  trend: number | null;
  /** Mesmas séries em % do BAC. */
  plannedPct: number | null;
  earnedPct: number | null;
  actualPct: number | null;
  trendPct: number | null;
  dri: number | null;
}

export interface CurveIndicators {
  bac: number;
  plannedHH: number;
  earnedHH: number;
  actualHH: number;
  plannedPct: number;
  earnedPct: number;
  /** IDP (SPI) = agregado ÷ planejado. */
  spi: number | null;
  /** IDC (CPI) = agregado ÷ real (produtividade das horas). */
  cpi: number | null;
  /** Desvio em pontos percentuais (agregado − planejado). */
  deviationPP: number;
  baselineFinish: Date | null;
  trendFinish: Date | null;
  /** Dias úteis entre o término da LB e o da tendência (positivo = atraso). */
  finishSlipDays: number | null;
}

const DAY = 86_400_000;
const dayUTC = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Fração (0–1) do trabalho de [start, finish] feita até o fim do dia `t`, linear em dias úteis. */
export function linearFraction(cal: WorkCalendar, start: Date, finish: Date, t: Date): number {
  const s = cal.next(start);
  const f = cal.prev(finish) < s ? s : cal.prev(finish);
  const day = dayUTC(t);
  if (day < s) return 0;
  if (day >= f) return 1;
  const total = cal.span(s, f);
  const done = cal.span(s, cal.prev(day));
  return Math.min(1, Math.max(0, done / total));
}

export function plannedAt(acts: CurveActivity[], cal: WorkCalendar, t: Date): number {
  return acts.reduce((sum, a) => (a.baseline ? sum + a.baseline.hh * linearFraction(cal, a.baseline.start, a.baseline.finish, t) : sum), 0);
}

export function earnedAt(acts: CurveActivity[], issuedPct: number, today: Date, t: Date): number {
  const day = dayUTC(t);
  let sum = 0;
  for (const a of acts) {
    if (a.docs.length) {
      for (const d of a.docs) {
        if (d.approvedAt && dayUTC(d.approvedAt) <= day) sum += d.hh;
        else if (d.issuedAt && dayUTC(d.issuedAt) <= day) sum += (d.hh * issuedPct) / 100;
      }
    } else if (a.done && a.actualFinish && dayUTC(a.actualFinish) <= day) {
      sum += a.hh;
    } else if (!a.done && day >= dayUTC(today)) {
      sum += (a.hh * a.progress) / 100;
    }
  }
  return sum;
}

export function actualAt(entries: CurveTimeEntry[], t: Date): number {
  const day = dayUTC(t);
  return entries.reduce((s, e) => (dayUTC(e.date) <= day ? s + e.hours : s), 0);
}

/** Tendência: agregado de hoje + o que falta, linear de hoje ao término previsto. */
export function trendAt(acts: CurveActivity[], cal: WorkCalendar, issuedPct: number, today: Date, t: Date): number {
  const base = earnedAt(acts, issuedPct, today, today);
  if (dayUTC(t) <= dayUTC(today)) return earnedAt(acts, issuedPct, today, t);
  let sum = base;
  for (const a of acts) {
    const earnedA = earnedAt([a], issuedPct, today, today);
    const remaining = Math.max(0, a.hh - earnedA);
    if (!remaining) continue;
    const finish = a.current.finish ?? a.baseline?.finish ?? today;
    const start = a.current.start && a.current.start > today ? a.current.start : cal.add(cal.next(today), 1);
    sum += remaining * linearFraction(cal, start, finish < start ? start : finish, t);
  }
  return sum;
}

function weeks(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const start = dayUTC(from);
  // Fechamento semanal na sexta-feira.
  const toFri = (5 - start.getUTCDay() + 7) % 7;
  for (let t = start.getTime() + toFri * DAY; t <= to.getTime() + 6 * DAY; t += 7 * DAY) out.push(new Date(t));
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildSCurve(input: CurveInput): { points: CurvePointS[]; indicators: CurveIndicators } {
  const cal = new WorkCalendar(input.holidays ?? []);
  const acts = input.activities;
  const today = dayUTC(input.today);
  const bac = acts.reduce((s, a) => s + (a.baseline?.hh ?? 0), 0);
  const total = bac > 0 ? bac : acts.reduce((s, a) => s + a.hh, 0);

  const starts = acts.flatMap((a) => [a.baseline?.start, a.current.start, ...a.docs.map((d) => d.issuedAt)]).filter((d): d is Date => !!d);
  const finishes = acts.flatMap((a) => [a.baseline?.finish, a.current.finish]).filter((d): d is Date => !!d);
  const first = starts.length ? new Date(Math.min(...starts.map((d) => d.getTime()))) : today;
  const last = new Date(Math.max(today.getTime(), ...finishes.map((d) => d.getTime())));

  const driSorted = [...(input.dri ?? [])].sort((a, b) => a.date.getTime() - b.date.getTime());
  const driAt = (t: Date) => {
    let v: number | null = null;
    for (const p of driSorted) if (dayUTC(p.date) <= t) v = p.score;
    return v;
  };

  const dates = weeks(first, last);
  if (!dates.some((d) => d.getTime() === today.getTime())) dates.push(today);
  dates.sort((a, b) => a.getTime() - b.getTime());

  const pct = (v: number | null) => (v == null || total <= 0 ? null : r1((v / total) * 100));
  const points: CurvePointS[] = dates.map((t) => {
    const past = t <= today;
    const planned = bac > 0 ? plannedAt(acts, cal, t) : null;
    const earned = past ? earnedAt(acts, input.issuedPct, today, t) : null;
    const actual = past ? actualAt(input.timeEntries, t) : null;
    const trend = t >= today ? trendAt(acts, cal, input.issuedPct, today, t) : null;
    return {
      date: t.toISOString().slice(0, 10),
      planned: planned == null ? null : r1(planned),
      earned: earned == null ? null : r1(earned),
      actual: actual == null ? null : r1(actual),
      trend: trend == null ? null : r1(trend),
      plannedPct: pct(planned),
      earnedPct: pct(earned),
      actualPct: pct(actual),
      trendPct: pct(trend),
      dri: past ? driAt(t) : null,
    };
  });

  const plannedHH = bac > 0 ? plannedAt(acts, cal, today) : 0;
  const earnedHH = earnedAt(acts, input.issuedPct, today, today);
  const actualHH = actualAt(input.timeEntries, today);
  const blFinishes = acts.map((a) => a.baseline?.finish).filter((d): d is Date => !!d);
  const baselineFinish = blFinishes.length ? new Date(Math.max(...blFinishes.map((d) => d.getTime()))) : null;
  const trendFinishes = acts.filter((a) => a.hh - earnedAt([a], input.issuedPct, today, today) > 0 || !a.done).map((a) => a.current.finish ?? a.baseline?.finish).filter((d): d is Date => !!d);
  const trendFinish = trendFinishes.length ? new Date(Math.max(...trendFinishes.map((d) => d.getTime()))) : null;

  return {
    points,
    indicators: {
      bac: r1(bac),
      plannedHH: r1(plannedHH),
      earnedHH: r1(earnedHH),
      actualHH: r1(actualHH),
      plannedPct: total > 0 ? r1((plannedHH / total) * 100) : 0,
      earnedPct: total > 0 ? r1((earnedHH / total) * 100) : 0,
      spi: plannedHH > 0 ? Math.round((earnedHH / plannedHH) * 100) / 100 : null,
      cpi: actualHH > 0 ? Math.round((earnedHH / actualHH) * 100) / 100 : null,
      deviationPP: total > 0 ? r1(((earnedHH - plannedHH) / total) * 100) : 0,
      baselineFinish,
      trendFinish,
      finishSlipDays: baselineFinish && trendFinish ? cal.diff(baselineFinish, trendFinish) : null,
    },
  };
}
