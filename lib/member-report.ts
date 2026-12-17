/**
 * Relatório de demandas por membro da equipe (regras puras, sem Prisma/React).
 *
 * Hierarquia: membro > projeto > pacote > documento. Cada documento entra pela
 * sua revisão vigente (maior sequência) e cai em um fluxo:
 *   - ABERTO: a revisão ainda está em andamento (rascunho, em análise,
 *     comentada ou reprovada, que pedem nova revisão);
 *   - FECHADO: aprovada, substituída ou cancelada (mesma regra do quadro de
 *     Documentos, `CLOSED_STATUSES`).
 *
 * Situação de prazo: ATRASADO ou EM DIA, com os dias de atraso em dias de
 * calendário (dia de Brasília). Aberto: atrasa se o vencimento já passou
 * (vence hoje ainda está em dia). Fechado: compara a data da análise com o
 * vencimento; cancelada/substituída ou sem data de análise não entra na conta
 * de prazo.
 *
 * Quem é o "membro": o especialista designado para analisar a revisão; sem
 * designado, o responsável do documento (mesma regra de `currentAnalystId`).
 */

import { calendarDay } from "./business-days";

export const CLOSED_STATUSES: ReadonlySet<string> = new Set(["APPROVED", "SUPERSEDED", "CANCELLED"]);

export type MemberFlow = "OPEN" | "CLOSED";
export type DueSituation = "LATE" | "ON_TIME" | "NO_DUE";
export type FlowFilter = "open" | "closed" | "all";

export const NO_MEMBER_ID = "__none__";

export interface MemberReportRevision {
  revisionId: string;
  documentId: string;
  documentNumber: string | null;
  documentName: string;
  disciplineTag: string | null;
  revisionName: string;
  status: string;
  projectId: string;
  projectName: string;
  projectOsNumber: string | null;
  packageId: string | null;
  packageName: string | null;
  memberId: string | null;
  memberName: string | null;
  issuedAt: Date | null;
  dueAt: Date | null;
  analyzedAt: Date | null;
}

export interface MemberDocRow extends MemberReportRevision {
  flow: MemberFlow;
  situation: DueSituation;
  /** Dias de atraso (> 0 só quando ATRASADO). */
  daysLate: number;
}

export interface MemberCounts {
  total: number;
  open: number;
  openLate: number;
  openOnTime: number;
  openNoDue: number;
  closed: number;
  closedLate: number;
  closedOnTime: number;
}

export interface MemberPackageGroup {
  packageId: string | null;
  packageName: string;
  docs: MemberDocRow[];
}

export interface MemberProjectGroup {
  projectId: string;
  projectName: string;
  projectOsNumber: string | null;
  counts: MemberCounts;
  packages: MemberPackageGroup[];
}

export interface MemberBlock {
  memberId: string;
  memberName: string;
  counts: MemberCounts;
  maxDaysLate: number;
  projects: MemberProjectGroup[];
}

export interface MemberReport {
  generatedAt: Date;
  flow: FlowFilter;
  members: MemberBlock[];
  totals: MemberCounts;
}

const DAY_MS = 86_400_000;

function dayDiff(later: Date, earlier: Date): number {
  return Math.round((calendarDay(later).getTime() - calendarDay(earlier).getTime()) / DAY_MS);
}

export function flowOf(status: string): MemberFlow {
  return CLOSED_STATUSES.has(status) ? "CLOSED" : "OPEN";
}

/** Situação de prazo e dias de atraso de uma revisão. */
export function dueSituation(
  r: Pick<MemberReportRevision, "status" | "dueAt" | "analyzedAt">,
  now: Date,
): { situation: DueSituation; daysLate: number } {
  if (!r.dueAt) return { situation: "NO_DUE", daysLate: 0 };
  if (flowOf(r.status) === "OPEN") {
    const late = dayDiff(now, r.dueAt);
    return late > 0 ? { situation: "LATE", daysLate: late } : { situation: "ON_TIME", daysLate: 0 };
  }
  // Fechado: cancelada/substituída não tem análise para comparar com o prazo.
  if (r.status !== "APPROVED" || !r.analyzedAt) return { situation: "NO_DUE", daysLate: 0 };
  const late = dayDiff(r.analyzedAt, r.dueAt);
  return late > 0 ? { situation: "LATE", daysLate: late } : { situation: "ON_TIME", daysLate: 0 };
}

export function emptyCounts(): MemberCounts {
  return {
    total: 0,
    open: 0,
    openLate: 0,
    openOnTime: 0,
    openNoDue: 0,
    closed: 0,
    closedLate: 0,
    closedOnTime: 0,
  };
}

function addToCounts(c: MemberCounts, d: MemberDocRow) {
  c.total += 1;
  if (d.flow === "OPEN") {
    c.open += 1;
    if (d.situation === "LATE") c.openLate += 1;
    else if (d.situation === "ON_TIME") c.openOnTime += 1;
    else c.openNoDue += 1;
  } else {
    c.closed += 1;
    if (d.situation === "LATE") c.closedLate += 1;
    else if (d.situation === "ON_TIME") c.closedOnTime += 1;
  }
}

function sumCounts(list: MemberCounts[]): MemberCounts {
  const t = emptyCounts();
  for (const c of list) {
    (Object.keys(t) as (keyof MemberCounts)[]).forEach((k) => {
      t[k] += c[k];
    });
  }
  return t;
}

const byName = (a: string, b: string) => a.localeCompare(b, "pt-BR");

/**
 * Monta o relatório. `revisions` deve trazer só a revisão vigente de cada
 * documento (o serviço já filtra). `flow` restringe a abertos ou fechados.
 */
export function buildMemberReport(
  revisions: MemberReportRevision[],
  now: Date,
  flow: FlowFilter = "all",
): MemberReport {
  const rows: MemberDocRow[] = revisions
    .map((r) => ({ ...r, flow: flowOf(r.status), ...dueSituation(r, now) }))
    .filter((r) => flow === "all" || (flow === "open" ? r.flow === "OPEN" : r.flow === "CLOSED"));

  const byMember = new Map<string, MemberDocRow[]>();
  for (const r of rows) {
    const key = r.memberId ?? NO_MEMBER_ID;
    const list = byMember.get(key);
    if (list) list.push(r);
    else byMember.set(key, [r]);
  }

  const members: MemberBlock[] = [...byMember.entries()].map(([memberId, docs]) => {
    const counts = emptyCounts();
    docs.forEach((d) => addToCounts(counts, d));

    const byProject = new Map<string, MemberDocRow[]>();
    for (const d of docs) {
      const l = byProject.get(d.projectId);
      if (l) l.push(d);
      else byProject.set(d.projectId, [d]);
    }

    const projects: MemberProjectGroup[] = [...byProject.values()].map((pd) => {
      const pc = emptyCounts();
      pd.forEach((d) => addToCounts(pc, d));
      const byPackage = new Map<string, MemberDocRow[]>();
      for (const d of pd) {
        const key = d.packageId ?? "__nopkg__";
        const l = byPackage.get(key);
        if (l) l.push(d);
        else byPackage.set(key, [d]);
      }
      const packages: MemberPackageGroup[] = [...byPackage.values()]
        .map((ds) => ({
          packageId: ds[0].packageId,
          packageName: ds[0].packageName ?? "Sem pacote",
          docs: ds.sort(
            (a, b) =>
              b.daysLate - a.daysLate ||
              byName(a.documentNumber ?? a.documentName, b.documentNumber ?? b.documentName),
          ),
        }))
        .sort(
          (a, b) =>
            Math.max(0, ...b.docs.map((d) => d.daysLate)) -
              Math.max(0, ...a.docs.map((d) => d.daysLate)) || byName(a.packageName, b.packageName),
        );
      return {
        projectId: pd[0].projectId,
        projectName: pd[0].projectName,
        projectOsNumber: pd[0].projectOsNumber,
        counts: pc,
        packages,
      };
    });
    projects.sort(
      (a, b) => b.counts.openLate - a.counts.openLate || byName(a.projectName, b.projectName),
    );

    return {
      memberId,
      memberName: docs[0].memberName ?? "Sem responsável",
      counts,
      maxDaysLate: Math.max(0, ...docs.filter((d) => d.flow === "OPEN").map((d) => d.daysLate)),
      projects,
    };
  });

  // Quem tem mais atraso em aberto vem primeiro; "Sem responsável" por último.
  members.sort((a, b) => {
    if (a.memberId === NO_MEMBER_ID) return 1;
    if (b.memberId === NO_MEMBER_ID) return -1;
    return (
      b.counts.openLate - a.counts.openLate ||
      b.maxDaysLate - a.maxDaysLate ||
      byName(a.memberName, b.memberName)
    );
  });

  return { generatedAt: now, flow, members, totals: sumCounts(members.map((m) => m.counts)) };
}
