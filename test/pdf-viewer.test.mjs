import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PDF_TO_CSS, MIN_ZOOM, MAX_ZOOM, MAX_CANVAS_PIXELS,
  clampZoom, fitWidthZoom, fitPageZoom, zoomPercent, stepZoom, baseRenderScale,
  pdfPointAt, scrollToKeep, pageOffsetIn, visibleRect, clampPage, sheetFormat,
} from "../lib/pdf-viewer.ts";

const A1 = { width: 2384, height: 1684 }; // pontos, paisagem
const A4 = { width: 595, height: 842 };

test("100% é o tamanho real", () => {
  assert.equal(zoomPercent(PDF_TO_CSS), 100);
  assert.equal(zoomPercent(2 * PDF_TO_CSS), 200);
});

test("zoom fica dentro dos limites", () => {
  assert.equal(clampZoom(1e9), MAX_ZOOM);
  assert.equal(clampZoom(1e-9), MIN_ZOOM);
  assert.equal(clampZoom(NaN), PDF_TO_CSS);
  assert.equal(stepZoom(MAX_ZOOM, 1), MAX_ZOOM);
});

test("ajustes à largura e à página", () => {
  const area = { width: 1232, height: 800 };
  assert.ok(Math.abs(fitWidthZoom(A1, area, 16) * A1.width - 1200) < 1e-6);
  const z = fitPageZoom(A1, area, 16);
  assert.ok(A1.width * z <= 1200 + 1e-6 && A1.height * z <= 768 + 1e-6);
});

test("A4 em 100% não é limitado; A1 em zoom alto é", () => {
  assert.deepEqual(baseRenderScale(A4, PDF_TO_CSS, 2), { scale: 2 * PDF_TO_CSS, capped: false });
  const r = baseRenderScale(A1, 4 * PDF_TO_CSS, 2);
  assert.equal(r.capped, true);
  assert.ok(A1.width * A1.height * r.scale * r.scale <= MAX_CANVAS_PIXELS + 1);
});

test("zoom ancorado devolve o mesmo ponto do PDF ao cursor", () => {
  const scroll = { left: 300, top: 120 };
  const cursor = { x: 400, y: 250 };
  const off = { left: 16, top: 16 };
  const p = pdfPointAt(scroll, cursor, off, 1);
  const s2 = scrollToKeep(p, cursor, off, 2);
  const p2 = pdfPointAt(s2, cursor, off, 2);
  assert.ok(Math.abs(p2.x - p.x) < 1e-9 && Math.abs(p2.y - p.y) < 1e-9);
});

test("página menor que a área fica centralizada", () => {
  assert.deepEqual(pageOffsetIn({ width: 200, height: 100 }, { width: 1000, height: 500 }), { left: 400, top: 200 });
  assert.deepEqual(pageOffsetIn({ width: 2000, height: 1000 }, { width: 1000, height: 500 }), { left: 16, top: 16 });
});

test("retângulo visível é cortado pela página", () => {
  const r = visibleRect({ left: 16, top: 16 }, { width: 3000, height: 2000 }, { left: 1016, top: 516 }, { width: 800, height: 600 });
  assert.deepEqual(r, { x: 1000, y: 500, width: 800, height: 600 });
  assert.equal(visibleRect({ left: 16, top: 16 }, { width: 100, height: 100 }, { left: 5000, top: 0 }, { width: 800, height: 600 }), null);
});

test("página digitada fica entre 1 e o total", () => {
  assert.equal(clampPage(0, 5), 1);
  assert.equal(clampPage(9, 5), 5);
  assert.equal(clampPage(NaN, 5), 1);
});

test("formato da folha pelo tamanho", () => {
  assert.equal(sheetFormat(A1), "A1");
  assert.equal(sheetFormat(A4), "A4");
  assert.equal(sheetFormat({ width: 1191, height: 842 }), "A3");
  assert.equal(sheetFormat({ width: 612, height: 792 }), null); // Carta
});
