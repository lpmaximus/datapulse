/**
 * Lista de documentos padronizada (LD) em planilha.
 *
 * Módulo puro: recebe a matriz de células da primeira aba e devolve as linhas
 * prontas para cadastrar, mais os erros por linha. Não toca em banco nem em
 * arquivo — a interpretação da planilha é a parte sujeita a erro, então fica
 * testável isoladamente.
 *
 * Modelo (cabeçalho em qualquer das 15 primeiras linhas; nomes tolerantes a
 * acento, caixa e sinônimos):
 *   Nº cliente | Nº projetista | Descrição (obrigatória) | Disciplina | Tipo | Formato | Folhas | Rev. | Prazo | Observações
 *
 * Cada documento tem dois códigos (cliente e projetista); a linha precisa de
 * ao menos um. Uma coluna "Nº" genérica, sem dizer de quem, é lida como o
 * código da projetista (era o único código antes de 16/12/2026).
 */

import { normalizeHeader } from "./parse-systemic";
import { toDate, type Grid } from "./parse-master";
import { parseSheetCount, parseSheetFormat, type SheetFormat } from "./documents";

export interface DocumentListRow {
  /** Linha da planilha (1-based), para mensagens de erro. */
  line: number;
  /** Código da projetista. */
  number: string | null;
  /** Código do cliente. */
  clientNumber: string | null;
  name: string;
  /** Texto digitado — sigla ou nome; o casamento com o cadastro é feito na ação. */
  discipline: string | null;
  type: string | null;
  sheetFormat: SheetFormat | null;
  sheetCount: number;
  revisionName: string | null;
  dueAt: Date | null;
  notes: string | null;
}

export interface DocumentListResult {
  rows: DocumentListRow[];
  errors: { line: number; message: string }[];
  /** Coluna da planilha reconhecida para cada campo (null = não encontrada). */
  detectedColumns: Record<string, string | null>;
}

// A ordem importa: os campos específicos (cliente, projetista) vêm antes do
// "Nº" genérico, para "Nº do cliente" não cair no código da projetista.
const SYNONYMS: Record<string, string[]> = {
  clientNumber: [
    "n cliente", "no cliente", "n do cliente", "numero cliente", "numero do cliente",
    "codigo cliente", "codigo do cliente", "cod cliente", "num cliente", "num doc cliente",
    "n documento cliente", "numero documento cliente",
  ],
  number: [
    "n projetista", "no projetista", "n da projetista", "numero projetista", "numero da projetista",
    "codigo projetista", "codigo da projetista", "cod projetista", "num projetista",
    "n", "no", "num", "numero", "n documento", "numero do documento", "num doc", "codigo", "cod", "n do documento",
  ],
  name: ["descricao", "nome", "titulo", "nome do documento", "descricao do documento", "documento"],
  discipline: ["disciplina", "disc", "sigla disciplina"],
  type: ["tipo", "tipo de documento"],
  sheetFormat: ["formato", "formato da folha", "fmt"],
  sheetCount: ["folhas", "n folhas", "qtd folhas", "quantidade de folhas", "qtde folhas", "no de folhas", "quantidade"],
  revisionName: ["rev", "revisao", "revisao inicial"],
  dueAt: ["prazo", "data prazo", "prazo de producao", "vencimento", "previsto"],
  notes: ["observacoes", "observacao", "obs", "notas"],
};

const LABELS: Record<string, string> = {
  clientNumber: "Nº do cliente",
  number: "Nº da projetista",
  name: "Descrição",
  discipline: "Disciplina",
  type: "Tipo",
  sheetFormat: "Formato",
  sheetCount: "Folhas",
  revisionName: "Revisão",
  dueAt: "Prazo",
  notes: "Observações",
};
export const DOCUMENT_LIST_LABELS = LABELS;

function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = v instanceof Date ? "" : String(v).trim();
  return s === "" ? null : s;
}

function mapHeader(row: unknown[]): Record<string, number> | null {
  const found: Record<string, number> = {};
  row.forEach((cell, idx) => {
    const norm = normalizeHeader(String(cell ?? ""));
    if (!norm) return;
    for (const [field, names] of Object.entries(SYNONYMS)) {
      if (field in found) continue;
      if (names.includes(norm)) {
        found[field] = idx;
        break;
      }
    }
  });
  return "name" in found ? found : null;
}

export function parseDocumentList(grid: Grid): DocumentListResult {
  const detected: Record<string, string | null> = Object.fromEntries(
    Object.keys(SYNONYMS).map((k) => [k, null]),
  );
  let headerAt = -1;
  let cols: Record<string, number> | null = null;
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const m = mapHeader(grid[i] ?? []);
    if (m) {
      headerAt = i;
      cols = m;
      break;
    }
  }
  if (!cols) {
    return {
      rows: [],
      errors: [{ line: 1, message: 'Não encontrei a coluna "Descrição" (ou Nome/Título) no cabeçalho.' }],
      detectedColumns: detected,
    };
  }
  for (const [field, idx] of Object.entries(cols)) detected[field] = text(grid[headerAt][idx]);

  const rows: DocumentListRow[] = [];
  const errors: { line: number; message: string }[] = [];
  const seen = new Set<string>();

  for (let i = headerAt + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    const line = i + 1;
    const get = (f: string) => (f in cols! ? r[cols![f]] : null);
    const name = text(get("name"));
    const number = text(get("number"));
    const clientNumber = text(get("clientNumber"));
    if (!name && !number && !clientNumber && r.every((c) => text(c) === null)) continue; // linha em branco
    if (!name) {
      errors.push({ line, message: "Sem descrição — linha ignorada." });
      continue;
    }
    if (!number && !clientNumber) {
      errors.push({ line, message: `"${name}" sem nº do cliente e sem nº da projetista — linha ignorada.` });
      continue;
    }

    const key = `${(clientNumber ?? "").toLowerCase()}|${(number ?? "").toLowerCase()}|${name.toLowerCase()}`;
    if (seen.has(key)) {
      errors.push({ line, message: `"${name}" repetido na planilha — linha ignorada.` });
      continue;
    }
    seen.add(key);

    const fmtRaw = text(get("sheetFormat"));
    const sheetFormat = parseSheetFormat(fmtRaw);
    if (fmtRaw && !sheetFormat) {
      errors.push({ line, message: `Formato "${fmtRaw}" inválido (use A4, A3, A2, A1 ou A0) — importado sem formato.` });
    }
    const dueRaw = get("dueAt");
    const dueAt = toDate(dueRaw);
    if (text(dueRaw) && !dueAt) {
      errors.push({ line, message: `Prazo "${text(dueRaw)}" não reconhecido — importado sem prazo.` });
    }

    rows.push({
      line,
      number,
      clientNumber,
      name,
      discipline: text(get("discipline")),
      type: text(get("type")),
      sheetFormat,
      sheetCount: parseSheetCount(get("sheetCount")),
      revisionName: text(get("revisionName")),
      dueAt,
      notes: text(get("notes")),
    });
  }
  return { rows, errors, detectedColumns: detected };
}
