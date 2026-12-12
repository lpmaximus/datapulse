import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEGAL_VERSION, needsLegalAcceptance, isAcceptChecked } from "../lib/legal.ts";
import { TERMS, PRIVACY } from "../lib/legal-texts.ts";

test("sem aceite ou com versão antiga, precisa aceitar", () => {
  assert.equal(needsLegalAcceptance(null), true);
  assert.equal(needsLegalAcceptance(undefined), true);
  assert.equal(needsLegalAcceptance("2020-01-01"), true);
  assert.equal(needsLegalAcceptance(LEGAL_VERSION), false);
});

test("caixa de aceite: só valores de marcado", () => {
  assert.equal(isAcceptChecked("on"), true);
  assert.equal(isAcceptChecked(null), false);
  assert.equal(isAcceptChecked(""), false);
  assert.equal(isAcceptChecked("off"), false);
});

test("textos têm seções e parágrafos", () => {
  for (const doc of [TERMS, PRIVACY]) {
    assert.ok(doc.length >= 5);
    for (const s of doc) assert.ok(s.title && s.paragraphs.length > 0);
  }
});

test("requireUser barra quem não aceitou a versão vigente", () => {
  const src = readFileSync(new URL("../lib/authz.ts", import.meta.url), "utf8");
  assert.match(src, /needsLegalAcceptance[\s\S]*redirect\([^)]*\/termos\/aceite/);
});

test("páginas de termos são públicas; a de aceite confere a sessão", () => {
  const mw = readFileSync(new URL("../middleware.ts", import.meta.url), "utf8");
  assert.match(mw, /"\/termos"/);
  assert.match(mw, /"\/privacidade"/);
  const page = readFileSync(new URL("../app/termos/aceite/page.tsx", import.meta.url), "utf8");
  assert.match(page, /getCurrentUser\(\)/);
  assert.match(page, /redirect\(`\/login/);
});
