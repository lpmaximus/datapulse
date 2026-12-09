import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { readWorkbook, sheetToGrid, sheetToRecords, cellValue, worksheetByName } from "../lib/xlsx-read.ts";
import { parseMaster } from "../lib/parse-master.ts";
import { parseRows } from "../lib/parse-systemic.ts";

/** Grava uma matriz numa aba (linha/coluna 1 = A1) e devolve o .xlsx em Buffer. */
async function toXlsx(sheets) {
  const wb = new ExcelJS.Workbook();
  for (const [name, grid] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    grid.forEach((row, r) =>
      row.forEach((v, c) => {
        if (v !== null && v !== undefined) ws.getCell(r + 1, c + 1).value = v;
      }),
    );
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function row(cells, width = 32) {
  const out = new Array(width).fill(null);
  for (const [i, v] of Object.entries(cells)) out[Number(i)] = v;
  return out;
}
const D = (iso) => new Date(iso);

test("xlsx: grade preserva origem em A1 (coluna A vazia) e linhas em branco", async () => {
  const buf = await toXlsx({ Aba: [[], [null, "B1", 3], [], [null, null, D("2026-05-04T00:00:00Z")]] });
  const grid = sheetToGrid(worksheetByName(await readWorkbook(buf), "Aba"));
  assert.equal(grid.length, 4);
  assert.deepEqual(grid[0], [null, null, null]);
  assert.deepEqual(grid[1], [null, "B1", 3]);
  assert.deepEqual(grid[2], [null, null, null]);
  assert.ok(grid[3][2] instanceof Date);
  assert.equal(grid[3][2].toISOString(), "2026-05-04T00:00:00.000Z", "data em UTC à meia-noite");
});

test("xlsx: fórmula vira resultado; rich text e hyperlink viram texto; erro vira null", () => {
  assert.equal(cellValue({ formula: "1+1", result: 2 }), 2);
  assert.equal(cellValue({ sharedFormula: "A1", result: "x" }), "x");
  assert.equal(cellValue({ formula: "1/0", result: { error: "#DIV/0!" } }), null);
  assert.equal(cellValue({ richText: [{ text: "Viaduto " }, { text: "A" }] }), "Viaduto A");
  assert.equal(cellValue({ text: "link", hyperlink: "https://x" }), "link");
  assert.equal(cellValue({ error: "#N/A" }), null);
  assert.equal(cellValue(""), null);
  assert.equal(cellValue(0), 0);
});

test("xlsx: registros usam a primeira linha como cabeçalho e pulam linhas vazias", async () => {
  const buf = await toXlsx({
    Plan1: [["Tarefa", "Data prevista", "Custo previsto"], ["Fundação", D("2026-03-01T00:00:00Z"), 1000], [], ["Estrutura", null, 2500]],
  });
  const recs = sheetToRecords((await readWorkbook(buf)).worksheets[0]);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].Tarefa, "Fundação");
  assert.equal(recs[1]["Data prevista"], null);
  const { rows } = parseRows(recs);
  assert.equal(rows.length, 2, "o parser da Camada 1 entende o que o leitor devolve");
});

test("xlsx: CONTROLE MASTER lido do .xlsx dá o mesmo plano que a matriz original", async () => {
  const ANEXO = [
    [], [], [],
    row({ 4: "MRS001-CON25", 5: "VIADUTO A", 6: "43029-001", 7: "EGIS", 19: "APR", 20: "APROVADO", 26: "LUIZ PAULO", 28: "MET", 29: "METÁLICA" }),
    row({ 19: "REJ", 20: "REJEITADO", 26: "ANDERSON MANSO", 28: "ECO", 29: "ESTRUTURA CONCRETO" }),
    row({ 19: "COM", 20: "COMENTADO" }),
    row({ 19: "CLD", 20: "CANCELADO" }),
  ];
  const lanc = (doc, rev, analise, inicio, prazo, solucao) =>
    row({ 1: analise ? "NÃO" : "SIM", 3: D(inicio), 5: "MRS001-CON25", 6: "VIADUTO A", 7: doc, 8: rev, 9: "MET", 10: "METÁLICA", 11: "LUIZ PAULO", 12: analise, 13: D(prazo), 15: solucao ? D(solucao) : null });
  const BANCO = [
    [], [], [], [],
    lanc("A-PE-DE-MET-001.dwg", "V1", "APROVADO", "2026-05-04", "2026-05-11", "2026-05-10"),
    lanc("A-PE-DE-MET-001.dwg", "V2", "COMENTADO", "2026-06-01", "2026-06-08", "2026-06-07"),
    lanc("A-PE-DE-MET-002.dwg", "V1", null, "2026-07-01", "2026-07-08", null),
  ];

  const expected = parseMaster(BANCO, ANEXO, "mrs.local");
  const wb = await readWorkbook(await toXlsx({ "BANCO DADOS": BANCO, ANEXO }));
  const actual = parseMaster(sheetToGrid(worksheetByName(wb, "BANCO DADOS")), sheetToGrid(worksheetByName(wb, "ANEXO")), "mrs.local");

  assert.deepEqual(actual, expected);
  assert.equal(actual.documents.length, 2);
});

test("xlsx: aba inexistente dá erro claro", async () => {
  const wb = await readWorkbook(await toXlsx({ X: [["a"]] }));
  assert.throws(() => worksheetByName(wb, "BANCO DADOS"), /não tem a aba "BANCO DADOS"/);
});
