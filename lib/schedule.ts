/**
 * Motor de cronograma (fase 2 do módulo de prazos) — "do jeito do Project".
 *
 * Módulo puro: recebe atividades, dependências e calendário; devolve as datas
 * calculadas (passagem de ida e volta / CPM), folga total e caminho crítico.
 * Nada aqui grava: quem chama compara com o que está no banco, mostra o
 * impacto e só então aplica (decisão de 15/12/2026: calcular sem engessar).
 *
 * Convenções (iguais às do MS Project, em dias úteis):
 * - Atividade de N dias começa e termina dentro de N dias úteis: término =
 *   início + (N − 1). Marco tem duração 0: início = término.
 * - TI (término-início): a sucessora começa no dia útil seguinte ao término
 *   da predecessora, + defasagem. II, TT e IT seguem a mesma lógica.
 * - Modo AUTOMÁTICO: o motor posiciona pela restrição e pelas predecessoras.
 *   Modo MANUAL: valem as datas digitadas; a atividade ainda empurra as
 *   sucessoras, mas não é movida.
 * - Restrição: O_MAIS_CEDO (ASAP), NAO_INICIAR_ANTES (SNET) e DEVE_INICIAR_EM (MSO).
 * - Data de status: o que não foi concluído não fica no passado. Atividade não
 *   iniciada não começa antes da data de status; em andamento termina no
 *   mínimo na data de status.
 * - Dependências ligam atividades (folhas). Resumos (quem tem filhas) somam as
 *   datas das filhas.
 */

export type DependencyType = "FS" | "SS" | "FF" | "SF";
export type ScheduleMode = "AUTO" | "MANUAL";
export type ConstraintType = "ASAP" | "SNET" | "MSO";

export const DEPENDENCY_LABEL: Record<DependencyType, string> = {
  FS: "TI",
  SS: "II",
  FF: "TT",
  SF: "IT",
};

export interface ScheduleTask {
  id: string;
  name: string;
  parentId: string | null;
  /** Marco (duração zero). */
  milestone: boolean;
  mode: ScheduleMode;
  /** Duração em dias úteis (ignorada em marco). */
  durationDays: number;
  /** Datas atuais (início/término previstos). Em MANUAL são as que valem. */
  start: Date | null;
  finish: Date | null;
  constraint: ConstraintType;
  constraintDate: Date | null;
  done: boolean;
  cancelled: boolean;
  actualStart: Date | null;
  actualFinish: Date | null;
}

export interface ScheduleDependency {
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  /** Defasagem em dias úteis (pode ser negativa). */
  lagDays: number;
}

export interface ScheduleInput {
  tasks: ScheduleTask[];
  dependencies: ScheduleDependency[];
  /** Início do projeto: piso para atividade automática sem predecessora nem restrição. */
  projectStart: Date;
  /** Data de status ("hoje"). */
  statusDate: Date;
  holidays?: ReadonlyArray<string>;
}

export interface ScheduledTask {
  id: string;
  summary: boolean;
  start: Date;
  finish: Date;
  durationDays: number;
  lateStart: Date;
  lateFinish: Date;
  /** Folga total em dias úteis (negativa = atrasa o projeto). */
  totalFloat: number;
  critical: boolean;
}

export interface ScheduleResult {
  tasks: Map<string, ScheduledTask>;
  projectFinish: Date | null;
  /** Problemas que não impedem o cálculo (ex.: ciclo ignorado, restrição violada). */
  warnings: string[];
}

/* ------------------------------------------------------------------ */
/* Calendário de dias úteis                                            */
/* ------------------------------------------------------------------ */

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function dayUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export class WorkCalendar {
  private readonly off: Set<string>;
  constructor(holidays: ReadonlyArray<string> = []) {
    this.off = new Set(holidays.map((h) => h.slice(0, 10)));
  }
  isWorkday(d: Date): boolean {
    const dow = d.getUTCDay();
    return dow !== 0 && dow !== 6 && !this.off.has(iso(d));
  }
  /** O próprio dia, se útil; senão o próximo dia útil. */
  next(d: Date): Date {
    let c = dayUTC(d);
    while (!this.isWorkday(c)) c = new Date(c.getTime() + DAY);
    return c;
  }
  /** O próprio dia, se útil; senão o dia útil anterior. */
  prev(d: Date): Date {
    let c = dayUTC(d);
    while (!this.isWorkday(c)) c = new Date(c.getTime() - DAY);
    return c;
  }
  /** Anda `n` dias úteis a partir de um dia útil (n negativo volta). */
  add(d: Date, n: number): Date {
    let c = n >= 0 ? this.next(d) : this.prev(d);
    let left = Math.abs(Math.trunc(n));
    const step = n >= 0 ? DAY : -DAY;
    while (left > 0) {
      c = new Date(c.getTime() + step);
      if (this.isWorkday(c)) left -= 1;
    }
    return c;
  }
  /** Dias úteis de `a` até `b` (b − a); positivo se b depois de a. */
  diff(a: Date, b: Date): number {
    const x = this.next(a);
    const y = this.next(b);
    if (x.getTime() === y.getTime()) return 0;
    const sign = y > x ? 1 : -1;
    let c = x;
    let n = 0;
    while (c.getTime() !== y.getTime()) {
      c = this.add(c, sign);
      n += sign;
    }
    return n;
  }
  /** Duração inclusiva entre início e término (1 = mesmo dia). */
  span(start: Date, finish: Date): number {
    return Math.max(1, this.diff(start, finish) + 1);
  }
}

/** Duração em dias úteis a partir do HH e das pessoas alocadas (8 h/dia). */
export function durationFromHH(hh: number, crew: number, hoursPerDay = 8): number {
  const people = crew > 0 ? crew : 1;
  if (!(hh > 0)) return 1;
  return Math.max(1, Math.ceil(hh / (hoursPerDay * people) - 1e-9));
}

/* ------------------------------------------------------------------ */
/* Cálculo                                                             */
/* ------------------------------------------------------------------ */

const later = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);
const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

export function computeSchedule(input: ScheduleInput): ScheduleResult {
  const cal = new WorkCalendar(input.holidays ?? []);
  const warnings: string[] = [];
  const active = input.tasks.filter((t) => !t.cancelled);
  const byId = new Map(active.map((t) => [t.id, t]));
  const hasChildren = new Set(active.map((t) => t.parentId).filter((p): p is string => !!p && byId.has(p)));
  const leaves = active.filter((t) => !hasChildren.has(t.id));
  const leafIds = new Set(leaves.map((t) => t.id));

  // Só dependências entre atividades (folhas) ativas.
  const deps = input.dependencies.filter((d) => {
    if (d.predecessorId === d.successorId) return false;
    const ok = leafIds.has(d.predecessorId) && leafIds.has(d.successorId);
    if (!ok && byId.has(d.predecessorId) && byId.has(d.successorId)) {
      warnings.push(
        `Dependência entre "${byId.get(d.predecessorId)!.name}" e "${byId.get(d.successorId)!.name}" ignorada: ligue atividades, não resumos.`,
      );
    }
    return ok;
  });
  const preds = new Map<string, ScheduleDependency[]>();
  const succs = new Map<string, ScheduleDependency[]>();
  for (const d of deps) {
    (preds.get(d.successorId) ?? preds.set(d.successorId, []).get(d.successorId)!).push(d);
    (succs.get(d.predecessorId) ?? succs.set(d.predecessorId, []).get(d.predecessorId)!).push(d);
  }

  // Ordem topológica (Kahn). O que sobrar está em ciclo: calcula sem essas ligações.
  const indeg = new Map(leaves.map((t) => [t.id, 0]));
  for (const d of deps) indeg.set(d.successorId, (indeg.get(d.successorId) ?? 0) + 1);
  const queue = leaves.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const d of succs.get(id) ?? []) {
      const n = (indeg.get(d.successorId) ?? 0) - 1;
      indeg.set(d.successorId, n);
      if (n === 0) queue.push(d.successorId);
    }
  }
  const inCycle = leaves.filter((t) => !order.includes(t.id));
  if (inCycle.length) {
    warnings.push(`Dependências em ciclo ignoradas: ${inCycle.map((t) => t.name).join(", ")}.`);
    for (const t of inCycle) {
      preds.set(
        t.id,
        (preds.get(t.id) ?? []).filter((d) => order.includes(d.predecessorId)),
      );
      order.push(t.id);
    }
  }

  const statusDay = cal.next(input.statusDate);
  const floor = cal.next(input.projectStart);
  const span = (t: ScheduleTask) => (t.milestone ? 0 : Math.max(1, Math.round(t.durationDays || 1)) - 1);
  const dur = (t: ScheduleTask) => (t.milestone ? 0 : Math.max(1, Math.round(t.durationDays || 1)));

  const start = new Map<string, Date>();
  const finish = new Map<string, Date>();

  // Ida: datas mais cedo.
  for (const id of order) {
    const t = byId.get(id)!;
    const s = span(t);
    if (t.done) {
      const f = t.actualFinish ?? t.finish ?? t.start ?? statusDay;
      const st = t.actualStart ?? t.start ?? cal.add(f, -s);
      start.set(id, cal.next(st));
      finish.set(id, cal.prev(f) < cal.next(st) ? cal.next(st) : cal.prev(f));
      continue;
    }
    if (t.mode === "MANUAL") {
      const st = cal.next(t.start ?? t.finish ?? floor);
      const f = t.finish ? later(cal.prev(t.finish), st) : cal.add(st, s);
      start.set(id, st);
      finish.set(id, f);
      continue;
    }
    // Automático.
    let es = floor;
    if ((t.constraint === "SNET" || t.constraint === "MSO") && t.constraintDate) {
      es = t.constraint === "MSO" ? cal.next(t.constraintDate) : later(es, cal.next(t.constraintDate));
    }
    if (t.constraint !== "MSO") {
      for (const d of preds.get(id) ?? []) {
        const ps = start.get(d.predecessorId)!;
        const pf = finish.get(d.predecessorId)!;
        let cand: Date;
        if (d.type === "FS") cand = cal.add(pf, 1 + d.lagDays);
        else if (d.type === "SS") cand = cal.add(ps, d.lagDays);
        else if (d.type === "FF") cand = cal.add(cal.add(pf, d.lagDays), -s);
        else cand = cal.add(cal.add(ps, d.lagDays - 1), -s);
        es = later(es, cand);
      }
    } else if ((preds.get(id) ?? []).length) {
      warnings.push(`"${t.name}" tem data fixa de início: as predecessoras não a movem.`);
    }
    let st = es;
    if (t.actualStart) {
      st = cal.next(t.actualStart); // já começou: o início real vale
    } else if (st < statusDay) {
      st = statusDay; // não iniciada não começa no passado
    }
    let f = cal.add(st, s);
    if (f < statusDay && !t.milestone) f = statusDay; // em aberto não termina no passado
    if (t.milestone && f < statusDay) {
      st = statusDay;
      f = statusDay;
    }
    start.set(id, st);
    finish.set(id, f);
  }

  const projectFinish = order.length
    ? order.map((id) => finish.get(id)!).reduce((a, b) => later(a, b))
    : null;

  // Volta: datas mais tarde.
  const lateFinish = new Map<string, Date>();
  const lateStart = new Map<string, Date>();
  for (const id of [...order].reverse()) {
    const t = byId.get(id)!;
    const s = span(t);
    let lf = projectFinish!;
    for (const d of succs.get(id) ?? []) {
      if (!lateStart.has(d.successorId)) continue; // ligação de ciclo descartada
      const ls = lateStart.get(d.successorId)!;
      const lfs = lateFinish.get(d.successorId)!;
      let cand: Date;
      if (d.type === "FS") cand = cal.add(ls, -(1 + d.lagDays));
      else if (d.type === "SS") cand = cal.add(cal.add(ls, -d.lagDays), s);
      else if (d.type === "FF") cand = cal.add(lfs, -d.lagDays);
      else cand = cal.add(cal.add(lfs, -(d.lagDays - 1)), s);
      lf = earlier(lf, cand);
    }
    lateFinish.set(id, lf);
    lateStart.set(id, cal.add(lf, -s));
  }

  const out = new Map<string, ScheduledTask>();
  for (const id of order) {
    const t = byId.get(id)!;
    const f = finish.get(id)!;
    const float = cal.diff(f, lateFinish.get(id)!);
    out.set(id, {
      id,
      summary: false,
      start: start.get(id)!,
      finish: f,
      durationDays: t.milestone ? 0 : cal.span(start.get(id)!, f),
      lateStart: lateStart.get(id)!,
      lateFinish: lateFinish.get(id)!,
      totalFloat: float,
      critical: !t.done && float <= 0,
    });
  }

  // Resumos: do primeiro início ao último término das filhas (de baixo para cima).
  const childrenOf = new Map<string, string[]>();
  for (const t of active) {
    if (t.parentId && byId.has(t.parentId)) {
      (childrenOf.get(t.parentId) ?? childrenOf.set(t.parentId, []).get(t.parentId)!).push(t.id);
    }
  }
  const resolve = (id: string, guard = 0): ScheduledTask | null => {
    if (out.has(id)) return out.get(id)!;
    if (guard > 50) return null;
    const kids = (childrenOf.get(id) ?? []).map((c) => resolve(c, guard + 1)).filter((x): x is ScheduledTask => !!x);
    if (!kids.length) return null;
    const st = kids.map((k) => k.start).reduce(earlier);
    const f = kids.map((k) => k.finish).reduce(later);
    const lf = kids.map((k) => k.lateFinish).reduce(later);
    const r: ScheduledTask = {
      id,
      summary: true,
      start: st,
      finish: f,
      durationDays: cal.span(st, f),
      lateStart: kids.map((k) => k.lateStart).reduce(earlier),
      lateFinish: lf,
      totalFloat: Math.min(...kids.map((k) => k.totalFloat)),
      critical: kids.some((k) => k.critical),
    };
    out.set(id, r);
    return r;
  };
  for (const id of hasChildren) resolve(id);

  return { tasks: out, projectFinish, warnings };
}

/* ------------------------------------------------------------------ */
/* Impacto (prévia antes de gravar)                                    */
/* ------------------------------------------------------------------ */

export interface ScheduleChange {
  id: string;
  name: string;
  fromStart: Date | null;
  toStart: Date;
  fromFinish: Date | null;
  toFinish: Date;
  /** Dias úteis de deslocamento do término (positivo = atrasou). */
  finishShift: number | null;
}

/** O que muda em relação às datas atuais — base da prévia e do histórico. */
export function diffSchedule(
  tasks: ScheduleTask[],
  result: ScheduleResult,
  holidays: ReadonlyArray<string> = [],
): ScheduleChange[] {
  const cal = new WorkCalendar(holidays);
  const changes: ScheduleChange[] = [];
  for (const t of tasks) {
    const r = result.tasks.get(t.id);
    if (!r) continue;
    const sameStart = t.start && dayUTC(t.start).getTime() === r.start.getTime();
    const sameFinish = t.finish && dayUTC(t.finish).getTime() === r.finish.getTime();
    if (sameStart && sameFinish) continue;
    changes.push({
      id: t.id,
      name: t.name,
      fromStart: t.start,
      toStart: r.start,
      fromFinish: t.finish,
      toFinish: r.finish,
      finishShift: t.finish ? cal.diff(t.finish, r.finish) : null,
    });
  }
  return changes;
}

/* ------------------------------------------------------------------ */
/* Predecessoras em texto, como no Project: "3TI+2; 5II"               */
/* ------------------------------------------------------------------ */

const TYPE_FROM_LABEL: Record<string, DependencyType> = {
  TI: "FS", FS: "FS", II: "SS", SS: "SS", TT: "FF", FF: "FF", IT: "SF", SF: "SF",
};

export interface ParsedPredecessor {
  /** Código EDT da linha predecessora (ex.: "3", "1.5.1.1"). */
  ref: string;
  type: DependencyType;
  lagDays: number;
}

/**
 * Lê "3", "3TI", "3TI+2", "5II-1", "7TT+3d" (separados por ; ou ,).
 * `ref` é o código EDT da linha (ex.: 1.5.1.1TI+2), como na coluna EDT.
 */
export function parsePredecessors(text: string): { items: ParsedPredecessor[]; error: string | null } {
  const items: ParsedPredecessor[] = [];
  for (const raw of text.split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
    const m = raw.toUpperCase().replace(/\s+/g, "").match(/^(\d+(?:\.\d+)*)(TI|II|TT|IT|FS|SS|FF|SF)?([+-]\d+)?D?$/);
    if (!m) return { items: [], error: `Predecessora "${raw}" inválida. Use o código EDT, por exemplo 1.5.1.1 ou 1.5.1.1TI+2.` };
    items.push({ ref: m[1], type: TYPE_FROM_LABEL[m[2] ?? "TI"], lagDays: m[3] ? Number(m[3]) : 0 });
  }
  return { items, error: null };
}

export function formatPredecessors(items: ParsedPredecessor[]): string {
  return items
    .map((p) => {
      const t = p.type === "FS" && p.lagDays === 0 ? "" : DEPENDENCY_LABEL[p.type];
      const lag = p.lagDays ? (p.lagDays > 0 ? `+${p.lagDays}` : `${p.lagDays}`) : "";
      return `${p.ref}${t}${lag}`;
    })
    .join("; ");
}
