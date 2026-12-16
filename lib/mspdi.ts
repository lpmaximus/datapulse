/**
 * Troca de cronograma com o MS Project em XML (MSPDI) — fase 4. Módulo puro.
 *
 * Ida e volta, com o DataPulse como fonte (decisão de 15/12/2026):
 * - Importar: lê EDT (níveis), duração, modo manual, marcos, restrição,
 *   predecessoras (tipo e defasagem), trabalho (HH) e linha de base 0. Casa
 *   cada tarefa pelo UID do Project; nada é apagado. O % concluído do Project
 *   é ignorado: o avanço vem dos documentos.
 * - Exportar: gera um XML que o Project abre, com UID, EDT, durações,
 *   dependências, calendário (feriados do projeto), trabalho em horas, linha
 *   de base ativa e o % físico calculado pelos documentos.
 */

import type { ConstraintType, DependencyType, ScheduleMode } from "./schedule";

export interface MsPredecessor {
  uid: number;
  type: DependencyType;
  lagDays: number;
}

export interface MsTask {
  uid: number;
  name: string;
  /** Nível na EDT do arquivo (1 = primeiro nível abaixo do projeto). */
  level: number;
  summary: boolean;
  milestone: boolean;
  manual: boolean;
  start: string | null;
  finish: string | null;
  durationHours: number | null;
  workHours: number | null;
  constraint: ConstraintType;
  constraintDate: string | null;
  /** Restrição do Project sem equivalente aqui (virou "o mais cedo"). */
  constraintIgnored: string | null;
  baselineStart: string | null;
  baselineFinish: string | null;
  baselineWorkHours: number | null;
  predecessors: MsPredecessor[];
  /** % concluído do Project (0–100). */
  percent: number;
  /** Início/término reais (o que já aconteceu). */
  actualStart: string | null;
  actualFinish: string | null;
}

export interface MsProject {
  name: string;
  minutesPerDay: number;
  tasks: MsTask[];
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };

function decode(s: string): string {
  return s
    .replace(/&(amp|lt|gt|quot|apos);/g, (m) => ENTITIES[m])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}>([^<]*)</${name}>`));
  return m ? decode(m[1]).trim() : null;
}

const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** "PT40H0M0S" → 40 horas. */
export function isoDurationHours(s: string | null): number | null {
  if (!s) return null;
  const m = s.match(/^-?P(?:(\d+(?:\.\d+)?)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (!m) return null;
  return Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 60 + Number(m[4] ?? 0) / 3600;
}

// MSPDI: 0 TT, 1 TI, 2 IT, 3 II.
const LINK_TYPE: Record<string, DependencyType> = { "0": "FF", "1": "FS", "2": "SF", "3": "SS" };
const CONSTRAINT_NAME: Record<string, string> = {
  "1": "O mais tarde possível", "3": "Deve terminar em", "5": "Não iniciar depois de",
  "6": "Não terminar antes de", "7": "Não terminar depois de",
};

export function parseMspdi(xml: string): MsProject {
  const clean = xml.replace(/<(\/?)[A-Za-z0-9_]+:/g, "<$1");
  const tasksBlock = clean.match(/<Tasks>([\s\S]*?)<\/Tasks>/);
  if (!tasksBlock) throw new Error("O arquivo não tem <Tasks>: não parece um XML do MS Project (Salvar como › XML).");
  const header = clean.replace(/<Tasks>[\s\S]*<\/Tasks>/, "").replace(/<Calendars>[\s\S]*<\/Calendars>/, "");
  const minutesPerDay = Number(tag(header, "MinutesPerDay")) || 480;

  const tasks: MsTask[] = [];
  let hasProjectSummary = false;
  for (const m of tasksBlock[1].matchAll(/<Task>([\s\S]*?)<\/Task>/g)) {
    const block = m[1];
    let baselineStart: string | null = null;
    let baselineFinish: string | null = null;
    let baselineWorkHours: number | null = null;
    for (const b of block.matchAll(/<Baseline>([\s\S]*?)<\/Baseline>/g)) {
      if (tag(b[1], "Number") === "0") {
        baselineStart = day(tag(b[1], "Start"));
        baselineFinish = day(tag(b[1], "Finish"));
        baselineWorkHours = isoDurationHours(tag(b[1], "Work"));
      }
    }
    const predecessors: MsPredecessor[] = [];
    for (const p of block.matchAll(/<PredecessorLink>([\s\S]*?)<\/PredecessorLink>/g)) {
      const uid = Number(tag(p[1], "PredecessorUID"));
      if (!Number.isFinite(uid)) continue;
      // LinkLag em décimos de minuto.
      const lagTenths = Number(tag(p[1], "LinkLag") ?? 0) || 0;
      predecessors.push({
        uid,
        type: LINK_TYPE[tag(p[1], "Type") ?? "1"] ?? "FS",
        lagDays: Math.round(lagTenths / 10 / minutesPerDay),
      });
    }
    const flat = block
      .replace(/<Baseline>[\s\S]*?<\/Baseline>/g, "")
      .replace(/<PredecessorLink>[\s\S]*?<\/PredecessorLink>/g, "")
      .replace(/<ExtendedAttribute>[\s\S]*?<\/ExtendedAttribute>/g, "")
      .replace(/<TimephasedData>[\s\S]*?<\/TimephasedData>/g, "");
    if (tag(flat, "IsNull") === "1") continue;
    const name = tag(flat, "Name");
    const level = Number(tag(flat, "OutlineLevel"));
    const uid = Number(tag(flat, "UID"));
    if (!name || !Number.isFinite(level) || !Number.isFinite(uid)) continue;
    if (level < 1 || uid === 0) {
      hasProjectSummary = true; // resumo do projeto / invólucro do conversor
      continue;
    }

    const ct = tag(flat, "ConstraintType") ?? "0";
    const constraint: ConstraintType = ct === "4" ? "SNET" : ct === "2" ? "MSO" : "ASAP";
    tasks.push({
      uid,
      name,
      level,
      summary: tag(flat, "Summary") === "1",
      milestone: tag(flat, "Milestone") === "1",
      manual: tag(flat, "Manual") === "1",
      start: day(tag(flat, "Start")),
      finish: day(tag(flat, "Finish")),
      durationHours: isoDurationHours(tag(flat, "Duration")),
      workHours: isoDurationHours(tag(flat, "Work")),
      constraint,
      constraintDate: constraint === "ASAP" ? null : day(tag(flat, "ConstraintDate")),
      constraintIgnored: CONSTRAINT_NAME[ct] ?? null,
      baselineStart,
      baselineFinish,
      baselineWorkHours,
      predecessors,
      percent: Math.max(0, Math.min(100, Number(tag(flat, "PercentComplete") ?? 0) || 0)),
      actualStart: day(tag(flat, "ActualStart")),
      actualFinish: day(tag(flat, "ActualFinish")),
    });
  }

  // Arquivo sem o resumo do projeto (UID 0) e com um único resumo no nível 1
  // englobando tudo: esse resumo é o "nome do projeto" (é como os cronogramas
  // dos clientes chegam) e não vira linha; os níveis sobem um.
  const top = tasks.filter((t) => t.level === 1);
  if (!hasProjectSummary && top.length === 1 && top[0].summary && tasks.length > 1 && tasks[0].uid === top[0].uid) {
    const root = top[0];
    const rest = tasks.filter((t) => t.uid !== root.uid).map((t) => ({ ...t, level: t.level - 1 }));
    const title = tag(header, "Title") || tag(header, "Name") || root.name;
    return { name: title, minutesPerDay, tasks: rest };
  }
  return { name: tag(header, "Title") || tag(header, "Name") || "", minutesPerDay, tasks };
}

/* ------------------------------------------------------------------ */
/* Plano de importação (casamento por UID, sem apagar)                 */
/* ------------------------------------------------------------------ */

export interface ExistingRow {
  id: string;
  externalId: string | null;
  name: string;
  start: Date | null;
  finish: Date | null;
}

export interface ImportItem {
  uid: number;
  /** Linha existente (por UID ou, na 1ª importação, por nome único). */
  matchId: string | null;
  matchedBy: "uid" | "name" | null;
  name: string;
  parentUid: number | null;
  order: number;
  kind: "TASK" | "MILESTONE";
  summary: boolean;
  mode: ScheduleMode;
  durationDays: number;
  start: Date | null;
  finish: Date | null;
  constraint: ConstraintType;
  constraintDate: Date | null;
  workHours: number | null;
  baseline: { start: Date; finish: Date; workHours: number | null } | null;
  predecessors: MsPredecessor[];
  /** Realizado no Project: % concluído e datas reais. */
  percent: number;
  actualStart: Date | null;
  actualFinish: Date | null;
  /** Mudança de término em relação ao que existe (para a prévia). */
  fromFinish: Date | null;
  finishChanged: boolean;
}

export interface ImportPlan {
  projectName: string;
  items: ImportItem[];
  created: number;
  updated: number;
  /** Linhas que vieram do Project antes e não estão mais no arquivo. */
  missing: { id: string; name: string }[];
  warnings: string[];
  hasBaseline: boolean;
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const utc = (s: string | null) => (s ? new Date(`${s}T00:00:00.000Z`) : null);
export const MAX_LEVELS = 7;

export function buildImportPlan(ms: MsProject, existing: ExistingRow[]): ImportPlan {
  const warnings: string[] = [];
  const byUid = new Map(existing.filter((e) => e.externalId).map((e) => [e.externalId!, e]));
  const unnamed = existing.filter((e) => !e.externalId);
  const nameCount = new Map<string, number>();
  for (const e of unnamed) nameCount.set(norm(e.name), (nameCount.get(norm(e.name)) ?? 0) + 1);
  const usedIds = new Set<string>();
  const hoursPerDay = ms.minutesPerDay / 60;

  // Pai pelo nível (pilha), achatando o que passa de MAX_LEVELS com prefixo no nome.
  const stack: { uid: number; level: number; name: string }[] = [];
  const items: ImportItem[] = [];
  ms.tasks.forEach((t, order) => {
    while (stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    let parent = stack[stack.length - 1] ?? null;
    let name = t.name;
    if (t.level > MAX_LEVELS) {
      const deep = stack.filter((s) => s.level >= MAX_LEVELS);
      parent = stack.find((s) => s.level === MAX_LEVELS - 1) ?? parent;
      name = [...deep.map((s) => s.name), t.name].join(" › ");
    }
    if (t.summary && t.level < MAX_LEVELS) stack.push({ uid: t.uid, level: t.level, name: t.name });
    else if (t.summary) stack.push({ uid: parent?.uid ?? t.uid, level: t.level, name: t.name });
    if (t.summary && t.level >= MAX_LEVELS) return; // vira prefixo, não linha

    let match = byUid.get(String(t.uid)) ?? null;
    let matchedBy: ImportItem["matchedBy"] = match ? "uid" : null;
    if (!match && nameCount.get(norm(name)) === 1) {
      const cand = unnamed.find((e) => norm(e.name) === norm(name));
      if (cand && !usedIds.has(cand.id)) {
        match = cand;
        matchedBy = "name";
      }
    }
    if (match) usedIds.add(match.id);
    if (t.constraintIgnored) warnings.push(`"${t.name}": restrição "${t.constraintIgnored}" não existe aqui — importada como "o mais cedo possível".`);

    const start = utc(t.start);
    const finish = utc(t.finish);
    const durationDays = t.milestone ? 0 : Math.max(1, Math.round((t.durationHours ?? hoursPerDay) / hoursPerDay));
    const fromFinish = match?.finish ?? null;
    items.push({
      uid: t.uid,
      matchId: match?.id ?? null,
      matchedBy,
      name,
      parentUid: parent?.uid ?? null,
      order,
      kind: t.milestone && !t.summary ? "MILESTONE" : !parent && t.summary ? "MILESTONE" : "TASK",
      summary: t.summary,
      mode: t.manual ? "MANUAL" : "AUTO",
      durationDays,
      start,
      finish,
      constraint: t.constraint,
      constraintDate: utc(t.constraintDate),
      workHours: t.workHours && t.workHours > 0 ? t.workHours : null,
      baseline: t.baselineStart && t.baselineFinish
        ? { start: utc(t.baselineStart)!, finish: utc(t.baselineFinish)!, workHours: t.baselineWorkHours }
        : null,
      predecessors: t.predecessors,
      percent: t.percent,
      actualStart: utc(t.actualStart),
      // Concluída sem término real gravado: vale o término do arquivo.
      actualFinish: utc(t.actualFinish) ?? (t.percent >= 100 ? finish : null),
      fromFinish,
      finishChanged: !!match && !!finish && (!fromFinish || fromFinish.getTime() !== finish.getTime()),
    });
  });

  const uids = new Set(items.map((i) => i.uid));
  for (const i of items) {
    const lost = i.predecessors.filter((p) => !uids.has(p.uid));
    if (lost.length) warnings.push(`"${i.name}": ${lost.length} predecessora(s) fora do arquivo ignorada(s).`);
    i.predecessors = i.predecessors.filter((p) => uids.has(p.uid));
  }
  expandSummaryLinks(items);
  const fileUids = new Set(items.map((i) => String(i.uid)));
  const missing = existing.filter((e) => e.externalId && !fileUids.has(e.externalId)).map((e) => ({ id: e.id, name: e.name }));

  return {
    projectName: ms.name,
    items,
    created: items.filter((i) => !i.matchId).length,
    updated: items.filter((i) => i.matchId).length,
    missing,
    warnings,
    hasBaseline: items.some((i) => i.baseline),
  };
}

/* ------------------------------------------------------------------ */
/* Exportação                                                          */
/* ------------------------------------------------------------------ */

export interface ExportTask {
  uid: number;
  name: string;
  wbs: string;
  level: number;
  summary: boolean;
  milestone: boolean;
  manual: boolean;
  start: Date;
  finish: Date;
  durationDays: number;
  workHours: number;
  /** % físico (documentos) ou avanço da tarefa. */
  percent: number;
  constraint: ConstraintType;
  constraintDate: Date | null;
  actualStart: Date | null;
  actualFinish: Date | null;
  baseline: { start: Date; finish: Date; workHours: number } | null;
  predecessors: MsPredecessor[];
}

export interface ExportInput {
  projectName: string;
  projectStart: Date;
  holidays: string[];
  tasks: ExportTask[];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const d = (x: Date, time: string) => `${x.toISOString().slice(0, 10)}T${time}`;
const hours = (h: number) => `PT${Math.round(h)}H0M0S`;
const TYPE_CODE: Record<DependencyType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };
const CONSTRAINT_CODE: Record<ConstraintType, number> = { ASAP: 0, MSO: 2, SNET: 4 };

export function exportMspdi(input: ExportInput): string {
  const workDay = `<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>`;
  const weekDays = [1, 2, 3, 4, 5, 6, 7]
    .map((n) => (n === 1 || n === 7 ? `<WeekDay><DayType>${n}</DayType><DayWorking>0</DayWorking></WeekDay>` : `<WeekDay><DayType>${n}</DayType><DayWorking>1</DayWorking>${workDay}</WeekDay>`))
    .join("");
  const holidays = input.holidays
    .map((h) => `<WeekDay><DayType>0</DayType><DayWorking>0</DayWorking><TimePeriod><FromDate>${h}T00:00:00</FromDate><ToDate>${h}T23:59:00</ToDate></TimePeriod></WeekDay>`)
    .join("");

  const tasks = input.tasks
    .map((t, i) => {
      const preds = t.predecessors
        .map((p) => `<PredecessorLink><PredecessorUID>${p.uid}</PredecessorUID><Type>${TYPE_CODE[p.type]}</Type><CrossProject>0</CrossProject><LinkLag>${p.lagDays * 4800}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`)
        .join("");
      const bl = t.baseline
        ? `<Baseline><Number>0</Number><Start>${d(t.baseline.start, "08:00:00")}</Start><Finish>${d(t.baseline.finish, "17:00:00")}</Finish><Work>${hours(t.baseline.workHours)}</Work></Baseline>`
        : "";
      const start = d(t.start, "08:00:00");
      const finish = t.milestone ? d(t.start, "08:00:00") : d(t.finish, "17:00:00");
      return [
        "<Task>",
        `<UID>${t.uid}</UID><ID>${i + 1}</ID><Name>${esc(t.name)}</Name><Active>1</Active><Manual>${t.manual ? 1 : 0}</Manual><Type>1</Type><IsNull>0</IsNull>`,
        `<WBS>${t.wbs}</WBS><OutlineNumber>${t.wbs}</OutlineNumber><OutlineLevel>${t.level}</OutlineLevel>`,
        `<Start>${start}</Start><Finish>${finish}</Finish><Duration>${hours(t.durationDays * 8)}</Duration><DurationFormat>7</DurationFormat><Work>${hours(t.workHours)}</Work>`,
        `<Milestone>${t.milestone ? 1 : 0}</Milestone><Summary>${t.summary ? 1 : 0}</Summary>`,
        `<PercentComplete>${Math.round(t.percent)}</PercentComplete>`,
        t.actualStart ? `<ActualStart>${d(t.actualStart, "08:00:00")}</ActualStart>` : "",
        t.actualFinish ? `<ActualFinish>${d(t.actualFinish, "17:00:00")}</ActualFinish>` : "",
        `<ConstraintType>${CONSTRAINT_CODE[t.constraint]}</ConstraintType>`,
        t.constraintDate && t.constraint !== "ASAP" ? `<ConstraintDate>${d(t.constraintDate, "08:00:00")}</ConstraintDate>` : "",
        `<PhysicalPercentComplete>${Math.round(t.percent)}</PhysicalPercentComplete>`,
        preds,
        bl,
        "</Task>",
      ].join("");
    })
    .join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<Project xmlns="http://schemas.microsoft.com/project">`,
    `<SaveVersion>14</SaveVersion><Name>${esc(input.projectName)}.xml</Name><Title>${esc(input.projectName)}</Title>`,
    `<ScheduleFromStart>1</ScheduleFromStart><StartDate>${d(input.projectStart, "08:00:00")}</StartDate>`,
    `<CalendarUID>1</CalendarUID><DefaultStartTime>08:00:00</DefaultStartTime><DefaultFinishTime>17:00:00</DefaultFinishTime>`,
    `<MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>2400</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>`,
    `<Calendars><Calendar><UID>1</UID><Name>DataPulse</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>${weekDays}${holidays}</WeekDays></Calendar></Calendars>`,
    `<Tasks>`,
    `<Task><UID>0</UID><ID>0</ID><Name>${esc(input.projectName)}</Name><Type>1</Type><IsNull>0</IsNull><OutlineNumber>0</OutlineNumber><OutlineLevel>0</OutlineLevel><Summary>1</Summary></Task>`,
    tasks,
    `</Tasks>`,
    `</Project>`,
  ].join("\n");
}

/**
 * No Project dá para ligar resumos; aqui só atividades se ligam. Para manter a
 * mesma lógica: predecessora que é resumo vira ligação com cada atividade
 * dentro dele (a sucessora espera a última terminar), e um resumo com
 * predecessoras passa essas ligações para cada atividade dentro dele.
 */
export function expandSummaryLinks(items: ImportItem[]): void {
  const kids = new Map<number, number[]>();
  for (const i of items) if (i.parentUid != null) (kids.get(i.parentUid) ?? kids.set(i.parentUid, []).get(i.parentUid)!).push(i.uid);
  const isSummary = (uid: number) => (kids.get(uid)?.length ?? 0) > 0;
  const leaves = (uid: number): number[] => (isSummary(uid) ? kids.get(uid)!.flatMap(leaves) : [uid]);
  const byUid = new Map(items.map((i) => [i.uid, i]));
  const key = (p: MsPredecessor) => `${p.uid}|${p.type}|${p.lagDays}`;

  // 1) Predecessoras que são resumo → as atividades dentro dele.
  for (const i of items) {
    i.predecessors = i.predecessors.flatMap((p) => (isSummary(p.uid) ? leaves(p.uid).map((uid) => ({ ...p, uid })) : [p]));
  }
  // 2) Resumo com predecessoras → passa para as atividades dentro dele.
  for (const i of items) {
    if (!isSummary(i.uid) || !i.predecessors.length) continue;
    for (const leaf of leaves(i.uid)) {
      const t = byUid.get(leaf)!;
      t.predecessors.push(...i.predecessors.filter((p) => p.uid !== leaf));
    }
    i.predecessors = [];
  }
  // Sem duplicadas e sem ligação de uma atividade com ela mesma.
  for (const i of items) {
    const seen = new Set<string>();
    i.predecessors = i.predecessors.filter((p) => p.uid !== i.uid && !seen.has(key(p)) && !!seen.add(key(p)));
  }
}
