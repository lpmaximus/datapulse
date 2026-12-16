import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDocumentList } from "../lib/parse-document-list.ts";

test("lê a lista, acha o cabeçalho fora da primeira linha e ignora linhas em branco", () => {
  const grid = [
    ["LISTA DE DOCUMENTOS — OS 123"],
    ["Nº", "Descrição", "Disciplina", "Formato", "Folhas", "Rev.", "Prazo"],
    ["LST-001", "Planta de forma", "CIV", "a1", 3, "A", "15/01/2027"],
    [null, null, null, null, null, null, null],
    ["LST-002", "Memorial de cálculo", "Civil", "A4", "12", null, null],
  ];
  const { rows, errors } = parseDocumentList(grid);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sheetFormat, "A1");
  assert.equal(rows[0].sheetCount, 3);
  assert.equal(rows[0].dueAt.toISOString(), "2027-01-15T00:00:00.000Z");
  assert.equal(rows[1].sheetCount, 12);
  assert.equal(errors.length, 0);
});

test("formato inválido e repetidos geram aviso, sem derrubar a linha", () => {
  const grid = [
    ["Numero", "Titulo", "Formato"],
    ["1", "A", "B5"],
    ["1", "A", "A4"],
  ];
  const { rows, errors } = parseDocumentList(grid);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sheetFormat, null);
  assert.equal(errors.length, 2);
});

test("sem coluna de descrição devolve erro", () => {
  const { rows, errors } = parseDocumentList([["x", "y"], [1, 2]]);
  assert.equal(rows.length, 0);
  assert.equal(errors.length, 1);
});

test("lê os dois códigos (cliente e projetista) e exige ao menos um", () => {
  const grid = [
    ["Nº do cliente", "Nº da projetista", "Descrição"],
    ["DES-INF-03-29-LC1-430-287-002-2026", "L2-PE-001", "Pontilhão — forma"],
    [null, "L2-PE-002", "Pontilhão — armadura"],
    ["MCC-INF-03-29-LC1-430-287-001-2026", null, "Memória de cálculo"],
    [null, null, "Sem código"],
  ];
  const { rows, errors, detectedColumns } = parseDocumentList(grid);
  assert.equal(detectedColumns.clientNumber, "Nº do cliente");
  assert.equal(detectedColumns.number, "Nº da projetista");
  assert.equal(rows.length, 3);
  assert.equal(rows[0].clientNumber, "DES-INF-03-29-LC1-430-287-002-2026");
  assert.equal(rows[0].number, "L2-PE-001");
  assert.equal(rows[1].clientNumber, null);
  assert.equal(rows[2].number, null);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /sem nº do cliente/);
});

test("coluna Nº genérica continua sendo o código da projetista", () => {
  const { rows } = parseDocumentList([["Nº", "Descrição"], ["X-1", "Doc"]]);
  assert.equal(rows[0].number, "X-1");
  assert.equal(rows[0].clientNumber, null);
});
