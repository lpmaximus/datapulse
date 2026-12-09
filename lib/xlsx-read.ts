import ExcelJS from "exceljs";

/**
 * Leitura de planilhas .xlsx com ExcelJS.
 *
 * Substitui o pacote `xlsx` (SheetJS 0.18.5 do npm), que tem vulnerabilidades
 * conhecidas sem correção publicada no npm (prototype pollution e ReDoS) —
 * risco real quando a planilha vem de outra empresa.
 *
 * As funções devolvem o mesmo formato que o código usava com o SheetJS:
 * - `sheetToGrid`: matriz a partir de A1, linhas em branco incluídas, célula vazia = null;
 * - `sheetToRecords`: primeira linha como cabeçalho, célula vazia = null.
 *
 * Datas chegam como `Date` em UTC à meia-noite — o mesmo que `toDate()` e
 * `formatDate()` (timeZone UTC) já esperam.
 *
 * Só .xlsx/.xlsm: o formato binário antigo (.xls) não é lido pelo ExcelJS.
 */

export const XLSX_FILE_PATTERN = /\.xls[xm]$/i;

export async function readWorkbook(data: Buffer | ArrayBuffer | Uint8Array): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
  // O tipo de Buffer do ExcelJS é anterior ao Buffer genérico do @types/node.
  await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
  return wb;
}

/** Valor "cru" de uma célula, no formato que o SheetJS devolvia com raw: true. */
export function cellValue(value: ExcelJS.CellValue | undefined): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "object") {
    return value === "" ? null : value;
  }

  // Fórmula (inclusive fórmula compartilhada): vale o resultado calculado salvo.
  if ("formula" in value || "sharedFormula" in value) {
    const result = (value as ExcelJS.CellFormulaValue).result;
    if (result === undefined || result === null) return null;
    if (typeof result === "object" && !(result instanceof Date)) return null; // erro (#N/D etc.)
    return result;
  }
  if ("richText" in value) {
    const t = (value as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join("");
    return t === "" ? null : t;
  }
  if ("hyperlink" in value) {
    const t = (value as ExcelJS.CellHyperlinkValue).text;
    return typeof t === "string" ? t : cellValue(t as ExcelJS.CellValue);
  }
  if ("error" in value) return null;
  return null;
}

/** Aba como matriz a partir de A1 (linhas e colunas vazias à esquerda preservadas). */
export function sheetToGrid(ws: ExcelJS.Worksheet): unknown[][] {
  const lastRow = ws.actualRowCount === 0 ? 0 : ws.rowCount;
  const width = ws.columnCount;
  const grid: unknown[][] = [];
  for (let r = 1; r <= lastRow; r++) {
    const row = ws.getRow(r);
    const out: unknown[] = new Array(width).fill(null);
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      if (col <= width) out[col - 1] = cellValue(cell.value);
    });
    grid.push(out);
  }
  return grid;
}

/** Aba como lista de objetos, usando a primeira linha como cabeçalho. */
export function sheetToRecords(ws: ExcelJS.Worksheet): Record<string, unknown>[] {
  const grid = sheetToGrid(ws);
  const headerRowIndex = grid.findIndex((r) => r.some((v) => v !== null && String(v).trim() !== ""));
  if (headerRowIndex < 0) return [];

  const header = grid[headerRowIndex];
  const keys: (string | null)[] = header.map((h, i) => {
    if (h === null) return null;
    const k = h instanceof Date ? h.toISOString() : String(h).trim();
    return k === "" ? `__EMPTY_${i}` : k;
  });

  const records: Record<string, unknown>[] = [];
  for (const row of grid.slice(headerRowIndex + 1)) {
    if (row.every((v) => v === null)) continue;
    const rec: Record<string, unknown> = {};
    keys.forEach((k, i) => {
      if (k !== null) rec[k] = row[i] ?? null;
    });
    records.push(rec);
  }
  return records;
}

export function worksheetByName(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const ws = wb.getWorksheet(name);
  if (!ws) throw new Error(`A planilha não tem a aba "${name}".`);
  return ws;
}

/** Primeira aba visível (o SheetJS usava SheetNames[0]). */
export function firstWorksheet(wb: ExcelJS.Workbook): ExcelJS.Worksheet {
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("A planilha não tem abas.");
  return ws;
}
