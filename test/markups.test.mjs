import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCreateMarkup, canEditMarkup, canReplyMarkup, parseGeometry, parseKind, parseReplyStatus,
  cleanComment, nextMarkupNumber, summarizeMarkups, badgeColor, cloudPath, COLOR_INFO, UI_COLOR,
  isIssueColor, isCheckMark, parseColor, parseStrokeWidth, screenStroke, KIND_LABEL,
} from "../lib/markups.ts";

const none = { isManager: false, isAnalyst: false, isResponsible: false };

test("quem marca: analista ou gerente, só em análise; projetista não; executivo nunca", () => {
  assert.equal(canCreateMarkup("IN_REVIEW", { ...none, isAnalyst: true }), true);
  assert.equal(canCreateMarkup("IN_REVIEW", { ...none, isManager: true }), true);
  assert.equal(canCreateMarkup("IN_REVIEW", { ...none, isResponsible: true }), false);
  assert.equal(canCreateMarkup("IN_REVIEW", { ...none, isManager: true, isExecutive: true }), false);
  for (const s of ["DRAFT", "COMMENTED", "APPROVED", "SUPERSEDED"]) {
    assert.equal(canCreateMarkup(s, { ...none, isAnalyst: true }), false, s);
  }
});

test("editar/remover: autor ou gerente, até o parecer", () => {
  assert.equal(canEditMarkup("IN_REVIEW", { ...none, isAuthor: true }), true);
  assert.equal(canEditMarkup("IN_REVIEW", { ...none, isManager: true, isAuthor: false }), true);
  assert.equal(canEditMarkup("IN_REVIEW", { ...none, isAnalyst: true, isAuthor: false }), false);
  assert.equal(canEditMarkup("COMMENTED", { ...none, isAuthor: true }), false);
});

test("responder: projetista ou gerente, depois do parecer", () => {
  assert.equal(canReplyMarkup("COMMENTED", { ...none, isResponsible: true }), true);
  assert.equal(canReplyMarkup("SUPERSEDED", { ...none, isResponsible: true }), true);
  assert.equal(canReplyMarkup("APPROVED", { ...none, isManager: true }), true);
  assert.equal(canReplyMarkup("IN_REVIEW", { ...none, isResponsible: true }), false);
  assert.equal(canReplyMarkup("COMMENTED", { ...none, isAnalyst: true }), false);
});

test("geometria por ferramenta", () => {
  assert.deepEqual(parseGeometry("RECT", '{"points":[[10,20],[110.126,220]]}'), { points: [[10, 20], [110.13, 220]] });
  assert.equal(parseGeometry("RECT", { points: [[10, 20], [10.2, 20.3]] }), null); // clique sem arrastar
  assert.equal(parseGeometry("ARROW", { points: [[1, 1]] }), null);
  assert.deepEqual(parseGeometry("TEXT", { points: [[5, 5]] }), { points: [[5, 5]] });
  assert.equal(parseGeometry("TEXT", { points: [[5, 5], [6, 6]] }), null);
  assert.ok(parseGeometry("INK", { points: [[0, 0], [1, 1], [2, 3]] }));
  assert.equal(parseGeometry("INK", { points: Array.from({ length: 2001 }, (_, i) => [i, i]) }), null);
  assert.equal(parseGeometry("RECT", { points: [[0, 0], [1e9, 5]] }), null);
  assert.equal(parseGeometry("RECT", { points: [[0, 0], ["a", 5]] }), null);
  assert.equal(parseGeometry("RECT", "não é json"), null);
});

test("entradas", () => {
  assert.equal(parseKind("CLOUD"), "CLOUD");
  assert.equal(parseKind("CIRCLE"), null);
  assert.equal(parseReplyStatus("ADDRESSED"), "ADDRESSED");
  assert.equal(parseReplyStatus("DONE"), null);
  assert.equal(cleanComment("   "), null);
  assert.equal(cleanComment("x".repeat(3000)).length, 2000);
  assert.equal(nextMarkupNumber([]), 1);
  assert.equal(nextMarkupNumber([1, 2, 5]), 6);
});

test("contagem e cores", () => {
  assert.deepEqual(summarizeMarkups([{ status: "OPEN" }, { status: "ADDRESSED" }, { status: "OPEN" }]), {
    total: 3, open: 2, addressed: 1, notAddressed: 0, checked: 0,
  });
  assert.equal(badgeColor({ color: "RED", status: "OPEN" }), COLOR_INFO.RED.hex);
  assert.equal(badgeColor({ color: "BLUE", status: "NOT_ADDRESSED" }), COLOR_INFO.BLUE.hex);
  assert.equal(badgeColor({ color: "RED", status: "ADDRESSED" }), UI_COLOR.addressed);
});

test("nuvem: caminho fechado com arcos", () => {
  const d = cloudPath(0, 0, 100, 50);
  assert.match(d, /^M 0 0 A/);
  assert.ok(d.endsWith("Z"));
  assert.ok((d.match(/ A /g) ?? []).length >= 20);
});

test("cor = situação (tabela de CQP): vermelho/azul pendência, amarelo/verde indicação", () => {
  assert.equal(isIssueColor("RED"), true);
  assert.equal(isIssueColor("BLUE"), true);
  assert.equal(isIssueColor("YELLOW"), false);
  assert.equal(isIssueColor("GREEN"), false);
  assert.equal(isCheckMark({ color: "YELLOW" }), true);
  assert.match(COLOR_INFO.YELLOW.meaning, /Conferido e aprovado/);
  assert.match(COLOR_INFO.BLUE.meaning, /Excluir/);
  assert.equal(parseColor("GREEN"), "GREEN");
  assert.equal(parseColor("PURPLE"), null);
  assert.equal(nextMarkupNumber([1, null, 3, null]), 4);
  assert.equal(nextMarkupNumber([null]), 1);
  assert.deepEqual(
    summarizeMarkups([
      { status: "OPEN", color: "RED" },
      { status: "OPEN", color: "YELLOW" },
      { status: "OPEN", color: "GREEN" },
      { status: "ADDRESSED", color: "BLUE" },
    ]),
    { total: 2, open: 1, addressed: 1, notAddressed: 0, checked: 2 },
  );
});

test("espessura: limites, padrão por ferramenta e mínimo na tela", () => {
  assert.equal(parseStrokeWidth("RECT", ""), 2);
  assert.equal(parseStrokeWidth("INK", "abc"), 8);
  assert.equal(parseStrokeWidth("RECT", "100"), 40);
  assert.equal(parseStrokeWidth("RECT", "0.1"), 0.5);
  assert.equal(parseStrokeWidth("ARROW", "3.25"), 3.3);
  assert.equal(screenStroke("RECT", 2, 2), 4);
  assert.equal(screenStroke("RECT", 2, 0.3), 1.5); // não some com pouco zoom
  assert.equal(screenStroke("INK", null, 1), 8);
  assert.equal(KIND_LABEL.INK, "Caneta (marca-texto)");
});

test("Texto com seta: ponta + caixa", () => {
  assert.equal(parseKind("CALLOUT"), "CALLOUT");
  assert.equal(parseKind("HIGHLIGHT"), null);
  assert.equal(KIND_LABEL.CALLOUT, "Texto com seta");
  assert.deepEqual(parseGeometry("CALLOUT", { points: [[100, 100], [300, 200]] }), { points: [[100, 100], [300, 200]] });
  assert.equal(parseGeometry("CALLOUT", { points: [[100, 100]] }), null);
});
