import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCreateMarkup, canEditMarkup, canReplyMarkup, parseGeometry, parseKind, parseReplyStatus,
  cleanComment, nextMarkupNumber, summarizeMarkups, markupColor, cloudPath, MARKUP_COLOR,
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
    total: 3, open: 2, addressed: 1, notAddressed: 0,
  });
  assert.equal(markupColor("OPEN"), MARKUP_COLOR.analyst);
  assert.equal(markupColor("ADDRESSED"), MARKUP_COLOR.addressed);
  assert.equal(markupColor("NOT_ADDRESSED"), MARKUP_COLOR.analyst);
});

test("nuvem: caminho fechado com arcos", () => {
  const d = cloudPath(0, 0, 100, 50);
  assert.match(d, /^M 0 0 A/);
  assert.ok(d.endsWith("Z"));
  assert.ok((d.match(/ A /g) ?? []).length >= 20);
});
