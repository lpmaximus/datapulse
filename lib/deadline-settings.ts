/**
 * Prazos, avanço e calendário configuráveis (fase 1 do módulo de prazos).
 *
 * Módulo puro: resolve o que vale para um projeto (o projeto herda da
 * organização o que não sobrescreveu), monta a lista de feriados e calcula os
 * prazos sugeridos. Decisões de 15/12/2026: o cliente define o prazo de
 * análise e o de reemissão (aperta para encurtar o projeto), o usuário escolhe
 * considerar ou não feriados e edita a lista, e o avanço físico tem dois
 * marcos fixos — Emitiu (X%) e Aprovou (100%) — com X definido pelo usuário.
 */

import { addBusinessDays, REVIEW_BUSINESS_DAYS } from "./business-days";

export interface DeadlineDefaults {
  clientReviewDays: number;
  reissueDays: number | null;
  issuedProgressPct: number;
  hhPerA1: number;
  considerHolidays: boolean;
}

export interface DeadlineOverrides {
  clientReviewDays?: number | null;
  reissueDays?: number | null;
  issuedProgressPct?: number | null;
  hhPerA1?: number | null;
  considerHolidays?: boolean | null;
}

export interface HolidayRow {
  date: string; // AAAA-MM-DD
  name: string;
  projectId: string | null;
  excluded: boolean;
}

export interface DeadlineSettings extends DeadlineDefaults {
  /** Dias não úteis em vigor (vazio quando não se consideram feriados). */
  holidays: string[];
  /** De onde veio cada valor, para a tela mostrar "herdado". */
  inherited: Record<keyof DeadlineDefaults, boolean>;
}

export const FALLBACK_DEFAULTS: DeadlineDefaults = {
  clientReviewDays: REVIEW_BUSINESS_DAYS,
  reissueDays: null,
  issuedProgressPct: 55,
  hhPerA1: 24,
  considerHolidays: false,
};

/** Feriados válidos para o projeto: os da organização menos os excluídos, mais os do projeto. */
export function effectiveHolidays(rows: HolidayRow[], projectId: string | null): string[] {
  const org = rows.filter((r) => r.projectId === null && !r.excluded).map((r) => r.date.slice(0, 10));
  if (!projectId) return [...new Set(org)].sort();
  const own = rows.filter((r) => r.projectId === projectId);
  const removed = new Set(own.filter((r) => r.excluded).map((r) => r.date.slice(0, 10)));
  const added = own.filter((r) => !r.excluded).map((r) => r.date.slice(0, 10));
  return [...new Set([...org.filter((d) => !removed.has(d)), ...added])].sort();
}

export function resolveDeadlineSettings(
  org: DeadlineDefaults,
  project: DeadlineOverrides | null,
  holidays: HolidayRow[],
  projectId: string | null = null,
): DeadlineSettings {
  const p = project ?? {};
  const pick = <K extends keyof DeadlineDefaults>(k: K): [DeadlineDefaults[K], boolean] => {
    const v = p[k];
    return v === null || v === undefined ? [org[k], true] : [v as DeadlineDefaults[K], false];
  };
  const [clientReviewDays, i1] = pick("clientReviewDays");
  const [reissueDays, i2] = pick("reissueDays");
  const [issuedProgressPct, i3] = pick("issuedProgressPct");
  const [hhPerA1, i4] = pick("hhPerA1");
  const [considerHolidays, i5] = pick("considerHolidays");
  return {
    clientReviewDays,
    reissueDays,
    issuedProgressPct: Math.min(100, Math.max(0, issuedProgressPct)),
    hhPerA1,
    considerHolidays,
    holidays: considerHolidays ? effectiveHolidays(holidays, projectId) : [],
    inherited: {
      clientReviewDays: i1,
      reissueDays: i2,
      issuedProgressPct: i3,
      hhPerA1: i4,
      considerHolidays: i5,
    },
  };
}

/** Regras mínimas que os formulários (cliente) precisam para sugerir datas. */
export interface DeadlineRules {
  clientReviewDays: number;
  reissueDays: number | null;
  holidays: string[];
}

export function rulesOf(s: DeadlineSettings): DeadlineRules {
  return { clientReviewDays: s.clientReviewDays, reissueDays: s.reissueDays, holidays: s.holidays };
}

/** Vencimento da análise do cliente: envio + N dias úteis. */
export function clientReviewDue(sentAt: Date, rules?: DeadlineRules): Date {
  return addBusinessDays(sentAt, rules?.clientReviewDays ?? REVIEW_BUSINESS_DAYS, rules?.holidays ?? []);
}

/** Prazo de reemissão sugerido: devolução + N dias úteis (nulo se não configurado). */
export function reissueDue(returnedAt: Date | null, rules?: DeadlineRules): Date | null {
  if (!returnedAt || rules?.reissueDays == null) return null;
  return addBusinessDays(returnedAt, rules.reissueDays, rules.holidays);
}

/* ------------------------------------------------------------------ */
/* Feriados nacionais (pré-carga; o usuário desmarca o que não quiser)  */
/* ------------------------------------------------------------------ */

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), meia-noite UTC. */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

/** Feriados nacionais e pontos facultativos usuais de um ano. */
export function brazilianNationalHolidays(year: number): { date: string; name: string }[] {
  const easter = easterSunday(year);
  const fixed: [number, number, string][] = [
    [1, 1, "Confraternização Universal"],
    [4, 21, "Tiradentes"],
    [5, 1, "Dia do Trabalho"],
    [9, 7, "Independência do Brasil"],
    [10, 12, "Nossa Senhora Aparecida"],
    [11, 2, "Finados"],
    [11, 15, "Proclamação da República"],
    [11, 20, "Dia Nacional de Zumbi e da Consciência Negra"],
    [12, 25, "Natal"],
  ];
  const list = [
    ...fixed.map(([m, d, name]) => ({ date: iso(new Date(Date.UTC(year, m - 1, d))), name })),
    { date: iso(shift(easter, -48)), name: "Carnaval (ponto facultativo)" },
    { date: iso(shift(easter, -47)), name: "Carnaval (ponto facultativo)" },
    { date: iso(shift(easter, -2)), name: "Sexta-feira Santa" },
    { date: iso(shift(easter, 60)), name: "Corpus Christi (ponto facultativo)" },
  ];
  return list.sort((a, b) => a.date.localeCompare(b.date));
}
