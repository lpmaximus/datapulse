import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCreateMarkup, canEditMarkup, canAnswerMarkup, canRecheckMarkup, markingOrigin, parseAnswer, parseVerdict,
  statusAfterRecheck, blockersForVerification, blockersForRelease, STATUS_LABEL, ORIGIN_LABEL,
  parseGeometry, parseKind,
  cleanComment, nextMarkupNumber, summarizeMarkups, badgeColor, cloudPath, COLOR_INFO, UI_COLOR,
  isIssueColor, isCheckMark, parseColor, parseStrokeWidth, screenStroke, KIND_LABEL,
} from "../lib/markups.ts";

const none = { isManager: false, isAnalyst: false, isResponsible: false };

const st = (status, internalStage = null) => ({ status, internalStage });

test("quem marca e com que origem: P1 na autorrevisão, P2 na verificação, analista na análise", () => {
  assert.equal(markingOrigin(st("IN_REVIEW"), { ...none, isAnalyst: true }), "CLIENT");
  assert.equal(markingOrigin(st("IN_REVIEW"), { ...none, isManager: true }), "CLIENT");
  assert.equal(markingOrigin(st("IN_REVIEW"), { ...none, isResponsible: true }), null);
  assert.equal(markingOrigin(st("DRAFT", "SELF_REVIEW"), { ...none, isResponsible: true }), "SELF_REVIEW");
  assert.equal(markingOrigin(st("DRAFT", "SELF_REVIEW"), { ...none, isVerifier: true }), null);
  assert.equal(markingOrigin(st("DRAFT", "VERIFICATION"), { ...none, isVerifier: true }), "VERIFICATION");
  assert.equal(markingOrigin(st("DRAFT", "VERIFICATION"), { ...none, isResponsible: true }), null);
  assert.equal(markingOrigin(st("DRAFT", "VERIFICATION"), { ...none, isManager: true }), "VERIFICATION");
  assert.equal(markingOrigin(st("DRAFT"), { ...none, isManager: true }), null);
  assert.equal(markingOrigin(st("DRAFT", "VERIFIED"), { ...none, isManager: true }), null);
  assert.equal(canCreateMarkup(st("IN_REVIEW"), { ...none, isManager: true, isExecutive: true }), false);
  for (const s of ["COMMENTED", "APPROVED", "SUPERSEDED"]) {
    assert.equal(canCreateMarkup(st(s), { ...none, isAnalyst: true }), false, s);
  }
});

test("editar/remover: autor ou gerente, enquanto a etapa da marcação está aberta", () => {
  assert.equal(canEditMarkup(st("IN_REVIEW"), { ...none, isAnalyst: true, isAuthor: true }, "CLIENT"), true);
  assert.equal(canEditMarkup(st("IN_REVIEW"), { ...none, isManager: true, isAuthor: false }, "CLIENT"), true);
  assert.equal(canEditMarkup(st("IN_REVIEW"), { ...none, isAnalyst: true, isAuthor: false }, "CLIENT"), false);
  assert.equal(canEditMarkup(st("COMMENTED"), { ...none, isAnalyst: true, isAuthor: true }, "CLIENT"), false);
  // Marcação da verificação não muda quando a revisão volta à autorrevisão.
  assert.equal(canEditMarkup(st("DRAFT", "SELF_REVIEW"), { ...none, isManager: true, isAuthor: true }, "VERIFICATION"), false);
  assert.equal(canEditMarkup(st("DRAFT", "VERIFICATION"), { ...none, isVerifier: true, isAuthor: true }, "VERIFICATION"), true);
});

test("responder: projetista/gerente — internas na autorrevisão, do cliente depois do parecer", () => {
  const p1 = { ...none, isResponsible: true };
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "OPEN" }, st("COMMENTED"), p1), true);
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "OPEN" }, st("SUPERSEDED"), p1), true);
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "OPEN" }, st("IN_REVIEW"), p1), false);
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "OPEN" }, st("COMMENTED"), { ...none, isAnalyst: true }), false);
  assert.equal(canAnswerMarkup({ origin: "VERIFICATION", status: "OPEN" }, st("DRAFT", "SELF_REVIEW"), p1), true);
  assert.equal(canAnswerMarkup({ origin: "VERIFICATION", status: "OPEN" }, st("DRAFT", "VERIFICATION"), p1), false);
  assert.equal(canAnswerMarkup({ origin: "SELF_REVIEW", status: "REOPENED" }, st("DRAFT", "SELF_REVIEW"), p1), true);
  // Encerrada não se responde mais; respondida pode trocar a resposta.
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "CLOSED" }, st("COMMENTED"), p1), false);
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "ANSWERED" }, st("COMMENTED"), p1), true);
  assert.equal(canAnswerMarkup({ origin: "CLIENT", status: "AWAITING_RECHECK" }, st("COMMENTED"), p1), false);
});

test("conferir: quem achou (ou gerente); responder não encerra", () => {
  const cur = { status: "IN_REVIEW", sameRevision: false, isCurrentAnalyst: true };
  // Autorrevisão: o próprio P1.
  assert.equal(canRecheckMarkup({ origin: "SELF_REVIEW", status: "ANSWERED" }, st("DRAFT", "SELF_REVIEW"), cur, { ...none, isResponsible: true }), true);
  // Verificação: só o P2, durante a verificação.
  assert.equal(canRecheckMarkup({ origin: "VERIFICATION", status: "AWAITING_RECHECK" }, st("DRAFT", "VERIFICATION"), cur, { ...none, isVerifier: true }), true);
  assert.equal(canRecheckMarkup({ origin: "VERIFICATION", status: "AWAITING_RECHECK" }, st("DRAFT", "VERIFICATION"), cur, { ...none, isResponsible: true }), false);
  assert.equal(canRecheckMarkup({ origin: "VERIFICATION", status: "ANSWERED" }, st("DRAFT", "SELF_REVIEW"), cur, { ...none, isVerifier: true }), false);
  // Cliente: o analista da revisão seguinte em análise.
  assert.equal(canRecheckMarkup({ origin: "CLIENT", status: "AWAITING_RECHECK" }, st("COMMENTED"), cur, { ...none, isAnalyst: true }), true);
  assert.equal(canRecheckMarkup({ origin: "CLIENT", status: "AWAITING_RECHECK" }, st("COMMENTED"), { ...cur, isCurrentAnalyst: false }, { ...none }), false);
  assert.equal(canRecheckMarkup({ origin: "CLIENT", status: "AWAITING_RECHECK" }, st("COMMENTED"), { ...cur, status: "DRAFT" }, { ...none, isAnalyst: true }), false);
  assert.equal(canRecheckMarkup({ origin: "CLIENT", status: "AWAITING_RECHECK" }, st("COMMENTED"), { ...cur, status: "DRAFT" }, { ...none, isManager: true }), true);
  // Resolvida não se confere de novo.
  assert.equal(canRecheckMarkup({ origin: "CLIENT", status: "CLOSED" }, st("COMMENTED"), cur, { ...none, isManager: true }), false);
});

test("conferência: encerrar/reabrir só o respondido; desvio de qualquer situação aberta", () => {
  assert.equal(statusAfterRecheck("ANSWERED", "CLOSE"), "CLOSED");
  assert.equal(statusAfterRecheck("AWAITING_RECHECK", "REOPEN"), "REOPENED");
  assert.equal(statusAfterRecheck("OPEN", "CLOSE"), null);
  assert.equal(statusAfterRecheck("OPEN", "DEVIATION"), "DEVIATION");
  assert.equal(statusAfterRecheck("CLOSED", "DEVIATION"), null);
  assert.equal(parseVerdict("CLOSE"), "CLOSE");
  assert.equal(parseVerdict("x"), null);
  assert.equal(parseAnswer("NOT_IMPLEMENTED"), "NOT_IMPLEMENTED");
  assert.equal(parseAnswer("ADDRESSED"), null);
  assert.equal(Object.keys(STATUS_LABEL).length, 7);
  assert.equal(ORIGIN_LABEL.VERIFICATION, "Verificação");
});

test("trava: P1→P2 sem pendência com o projetista e com a autorrevisão encerrada", () => {
  const m = (o) => ({ color: "RED", status: "OPEN", origin: "CLIENT", revisionId: "r2", ...o });
  assert.equal(blockersForVerification([m({ status: "ANSWERED" })], "r2").length, 0);
  assert.equal(blockersForVerification([m({ status: "OPEN", revisionId: "r1" })], "r2").length, 1);
  assert.equal(blockersForVerification([m({ status: "REOPENED" })], "r2").length, 1);
  assert.equal(blockersForVerification([m({ origin: "SELF_REVIEW", status: "ANSWERED" })], "r2").length, 1);
  assert.equal(blockersForVerification([m({ origin: "SELF_REVIEW", status: "CLOSED" })], "r2").length, 0);
  // Indicação (amarelo/verde) nunca trava.
  assert.equal(blockersForVerification([m({ color: "YELLOW" })], "r2").length, 0);
});

test("trava: aprovação do revisor e envio ao cliente sem pendência interna aberta; desvio libera", () => {
  const m = (o) => ({ color: "BLUE", status: "ANSWERED", origin: "VERIFICATION", revisionId: "r2", ...o });
  assert.equal(blockersForRelease([m()], "r2").length, 1);
  assert.equal(blockersForRelease([m({ status: "AWAITING_RECHECK" })], "r2").length, 1);
  assert.equal(blockersForRelease([m({ status: "CLOSED" })], "r2").length, 0);
  assert.equal(blockersForRelease([m({ status: "DEVIATION" })], "r2").length, 0);
  // Do cliente, já respondida: segue para a reconferência do cliente.
  assert.equal(blockersForRelease([m({ origin: "CLIENT", revisionId: "r1" })], "r2").length, 0);
  assert.equal(blockersForRelease([m({ origin: "CLIENT", status: "OPEN", revisionId: "r1" })], "r2").length, 1);
  // Interna de revisão anterior já encerrada no ciclo dela não pesa.
  assert.equal(blockersForRelease([m({ revisionId: "r1", status: "CLOSED" })], "r2").length, 0);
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
  assert.equal(cleanComment("   "), null);
  assert.equal(cleanComment("x".repeat(3000)).length, 2000);
  assert.equal(nextMarkupNumber([]), 1);
  assert.equal(nextMarkupNumber([1, 2, 5]), 6);
});

test("contagem e cores", () => {
  const sum = summarizeMarkups([{ status: "OPEN" }, { status: "ANSWERED", origin: "VERIFICATION" }, { status: "CLOSED", origin: "SELF_REVIEW" }]);
  assert.deepEqual(
    { total: sum.total, open: sum.open, answered: sum.answered, resolved: sum.resolved, checked: sum.checked },
    { total: 3, open: 1, answered: 1, resolved: 1, checked: 0 },
  );
  assert.deepEqual(sum.byOrigin, { SELF_REVIEW: 1, VERIFICATION: 1, CLIENT: 1, AI: 0 });
  assert.equal(badgeColor({ color: "RED", status: "OPEN" }), COLOR_INFO.RED.hex);
  assert.equal(badgeColor({ color: "BLUE", status: "ANSWERED" }), COLOR_INFO.BLUE.hex);
  assert.equal(badgeColor({ color: "RED", status: "CLOSED" }), UI_COLOR.addressed);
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
      { status: "ANSWERED", color: "BLUE" },
    ]).checked,
    2,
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

test("tipo de linha, caixa do texto com seta, mover e redimensionar", async () => {
  const m = await import("../lib/markups.ts");
  assert.equal(m.parseLineStyle("DASHDOT"), "DASHDOT");
  assert.equal(m.parseLineStyle("WAVY"), null);
  assert.equal(m.dashArray("SOLID", 2), undefined);
  assert.equal(m.dashArray("DASHED", 2), "8.0 6.0");
  assert.ok(m.dashArray("DOTTED", 2).startsWith("0.1 "));
  // caixa: 3 pontos (novo) e 2 pontos (antigo) → sempre 3
  assert.deepEqual(m.parseGeometry("CALLOUT", { points: [[0, 0], [100, 100], [250, 60]] }).points.length, 3);
  assert.equal(m.parseGeometry("CALLOUT", { points: [[0, 0], [100, 100], [102, 99]] }), null); // caixa minúscula
  const legacy = m.calloutPoints([[0, 0], [100, 100]]);
  assert.equal(legacy.length, 3);
  assert.equal(Math.abs(legacy[2][0] - legacy[1][0]), m.CALLOUT_DEFAULT.w);
  assert.ok(m.calloutPoints([[200, 0], [100, 100]])[2][0] < 100); // cresce para o lado oposto à ponta
  assert.deepEqual(m.translatePoints([[1, 1], [2, 3]], 10, -5), [[11, -4], [12, -2]]);
  const r = { x: 100, y: 100, w: 200, h: 50 };
  assert.deepEqual(m.resizeRect(r, "e", 30, 0), { x: 100, y: 100, w: 230, h: 50 });
  assert.deepEqual(m.resizeRect(r, "nw", 20, 10), { x: 120, y: 110, w: 180, h: 40 });
  assert.deepEqual(m.resizeRect(r, "w", 500, 0), { x: 270, y: 100, w: 30, h: 50 }); // não fica menor que o mínimo
  assert.deepEqual(m.nearestEdgeMid(r, [0, 125]), [100, 125]);
  assert.deepEqual(m.nearestEdgeMid(r, [200, 400]), [200, 150]);
});

test("pendências por origem: fatia de cada uma; IA só quando houver", async () => {
  const { originBreakdown } = await import("../lib/markups.ts");
  assert.deepEqual(originBreakdown({ SELF_REVIEW: 2, VERIFICATION: 1, CLIENT: 1, AI: 0 }), [
    { origin: "SELF_REVIEW", count: 2, pct: 50 },
    { origin: "VERIFICATION", count: 1, pct: 25 },
    { origin: "CLIENT", count: 1, pct: 25 },
  ]);
  assert.equal(originBreakdown({ SELF_REVIEW: 0, VERIFICATION: 0, CLIENT: 0, AI: 1 }).length, 4);
  assert.equal(originBreakdown({ SELF_REVIEW: 0, VERIFICATION: 0, CLIENT: 0, AI: 0 })[0].pct, 0);
});
