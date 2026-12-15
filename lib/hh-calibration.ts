/**
 * Calibração do HH por A1 (fase 5). Módulo puro.
 *
 * O fator (padrão 24 HH/A1) vem da experiência; as horas apontadas contra
 * documento (`TimeEntry.documentId`) dão o valor medido. Só entram documentos
 * já emitidos (produção terminada) com formato e horas, para não comparar
 * trabalho pela metade.
 */

export interface CalibrationDoc {
  discipline: string | null;
  a1: number | null;
  hours: number;
  issued: boolean;
}

export interface CalibrationRow {
  discipline: string;
  documents: number;
  a1: number;
  hours: number;
  /** HH medido por A1 equivalente. */
  hhPerA1: number;
  /** Diferença sobre o fator configurado, em % (positivo = gasta mais que o fator). */
  deltaPct: number;
}

export interface CalibrationResult {
  rows: CalibrationRow[];
  total: CalibrationRow | null;
  /** Documentos com horas mas fora da conta (sem formato ou ainda em produção). */
  skipped: number;
  /** Amostra mínima para sugerir mudança. */
  enough: boolean;
}

export const MIN_SAMPLE_DOCS = 10;

export function calibrateHHPerA1(docs: CalibrationDoc[], configured: number): CalibrationResult {
  const ok = docs.filter((d) => d.issued && d.a1 != null && d.a1 > 0 && d.hours > 0);
  const skipped = docs.filter((d) => d.hours > 0).length - ok.length;
  const groups = new Map<string, CalibrationDoc[]>();
  for (const d of ok) {
    const k = d.discipline ?? "Sem disciplina";
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(d);
  }
  const row = (discipline: string, list: CalibrationDoc[]): CalibrationRow => {
    const a1 = list.reduce((s, d) => s + (d.a1 as number), 0);
    const hours = list.reduce((s, d) => s + d.hours, 0);
    const hh = hours / a1;
    return {
      discipline,
      documents: list.length,
      a1: Math.round(a1 * 1000) / 1000,
      hours: Math.round(hours * 10) / 10,
      hhPerA1: Math.round(hh * 10) / 10,
      deltaPct: configured > 0 ? Math.round(((hh - configured) / configured) * 1000) / 10 : 0,
    };
  };
  const rows = [...groups.entries()].map(([k, v]) => row(k, v)).sort((a, b) => b.documents - a.documents);
  return {
    rows,
    total: ok.length ? row("Total", ok) : null,
    skipped: Math.max(0, skipped),
    enough: ok.length >= MIN_SAMPLE_DOCS,
  };
}
