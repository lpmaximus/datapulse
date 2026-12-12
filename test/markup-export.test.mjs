import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { exportPdfWithMarkups, wrapText, safeText, dashPattern } from "../lib/markup-export.ts";

async function samplePdf() {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([1190.55, 841.89]); // A3 paisagem
  p1.drawText("FOLHA 1", { x: 50, y: 800 });
  const p2 = doc.addPage([595.28, 841.89]);
  p2.setRotation(degrees(90));
  return doc.save();
}

const base = {
  strokeWidth: null, lineStyle: "SOLID", authorName: "Fabian Santos", createdAt: new Date("2026-12-05T10:00:00Z"),
  status: "OPEN", reply: null, repliedByName: null, repliedAt: null,
};
const info = {
  documentNumber: "FL-MT-0495-0035-DD032-001", documentName: "CADERNO DE SPOOLS PENEIRA", revisionName: "R00",
  projectName: "As Built Tubulações", fileName: "FL-001-R00.pdf", sha256: "a32aa135644b0000", generatedBy: "Luiz Cruz",
  generatedAt: new Date("2026-12-12T15:00:00Z"),
};

test("exporta com todas as ferramentas, cores e tipos de linha + lista de pendências", async () => {
  const markups = [
    { ...base, number: 1, page: 1, kind: "CLOUD", color: "RED", lineStyle: "DASHED", points: [[100, 100], [300, 220]], comment: "Conferir cota do flange — ação: revisar ≥ 2 vezes" },
    { ...base, number: 2, page: 1, kind: "CALLOUT", color: "RED", points: [[400, 300], [500, 500], [650, 460]], comment: "Indicar o tipo de solda nesta junta (filete 6 mm?) com texto longo para quebrar em várias linhas dentro da caixa" },
    { ...base, number: 3, page: 1, kind: "RECT", color: "BLUE", lineStyle: "DASHDOT", strokeWidth: 4, points: [[700, 100], [900, 300]], comment: "Excluir detalhe duplicado", status: "CLOSED", answer: "IMPLEMENTED", reply: "Removido na R01", repliedByName: "Luiz Cruz", repliedAt: new Date("2026-12-08T10:00:00Z") },
    { ...base, number: 4, page: 2, kind: "ARROW", color: "RED", lineStyle: "DOTTED", points: [[50, 50], [200, 200]], comment: "Seta na folha girada", status: "ANSWERED", answer: "NOT_IMPLEMENTED", reply: "Mantido conforme norma" },
    { ...base, number: 5, page: 1, kind: "TEXT", color: "RED", points: [[100, 600]], comment: "Nota de texto" },
    { ...base, number: null, page: 1, kind: "INK", color: "YELLOW", strokeWidth: 14, points: [[100, 700], [300, 700], [350, 690]], comment: "" },
    { ...base, number: null, page: 1, kind: "INK", color: "GREEN", points: [[100, 680], [300, 680]], comment: "" },
    { ...base, number: 6, page: 9, kind: "RECT", color: "RED", points: [[0, 0], [10, 10]], comment: "Página inexistente: ignorada" },
  ];
  const out = await exportPdfWithMarkups(await samplePdf(), markups, info);
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPageCount(), 3); // 2 folhas + 1 página de lista
  assert.equal(doc.getTitle(), "FL-MT-0495-0035-DD032-001 R00 — com marcações");
  assert.deepEqual(doc.getPage(0).getSize(), { width: 1190.55, height: 841.89 }); // folha original preservada
});

test("sem a lista: só as folhas marcadas", async () => {
  const out = await exportPdfWithMarkups(await samplePdf(), [], info, { includeList: false });
  assert.equal((await PDFDocument.load(out)).getPageCount(), 2);
});

test("lista longa quebra em várias páginas", async () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ ...base, number: i + 1, page: 1, kind: "RECT", color: "RED", points: [[10, 10], [50, 50]], comment: `Pendência ${i + 1}: texto do comentário um pouco maior para ocupar duas linhas na tabela da lista` }));
  const out = await exportPdfWithMarkups(await samplePdf(), many, info);
  assert.ok((await PDFDocument.load(out)).getPageCount() >= 5);
});

test("texto: acentos passam, caracteres fora da fonte viram ?, quebra respeita a largura", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  assert.equal(safeText(font, "Atenção: ação"), "Atenção: ação");
  assert.equal(safeText(font, "≥ 2 🙂"), "? 2 ?");
  const lines = wrapText(font, "palavra ".repeat(40), 8, 100);
  assert.ok(lines.length > 3);
  for (const l of lines) assert.ok(font.widthOfTextAtSize(l, 8) <= 100);
  assert.equal(dashPattern("SOLID", 2), undefined);
  assert.deepEqual(dashPattern("DASHED", 2), [8, 6]);
});
