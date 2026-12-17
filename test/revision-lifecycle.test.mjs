import { test } from "node:test";
import assert from "node:assert/strict";
import {
  phaseOfName, nextLetter, nextNumericName, suggestRevision, hasClientApproval,
  issueTypeApplies, applicableIssueTypes, parseIssueTypeInput, DEFAULT_ISSUE_TYPES, FIRST_REVISION_NAME,
} from "../lib/revision-lifecycle.ts";

test("fase lida do nome: letras = alfabética; o resto = numérica", () => {
  assert.equal(phaseOfName("A"), "ALPHA");
  assert.equal(phaseOfName("aa"), "ALPHA");
  assert.equal(phaseOfName("R00"), "NUMERIC");
  assert.equal(phaseOfName("0"), "NUMERIC");
  assert.equal(phaseOfName("REV-01"), "NUMERIC");
  assert.equal(phaseOfName(""), "NUMERIC");
});

test("letra seguinte como coluna de planilha", () => {
  assert.equal(nextLetter("A"), "B");
  assert.equal(nextLetter("c"), "D");
  assert.equal(nextLetter("Z"), "AA");
  assert.equal(nextLetter("AZ"), "BA");
  assert.equal(nextLetter("ZZ"), "AAA");
});

test("numérica seguinte preserva prefixo e zeros", () => {
  assert.equal(nextNumericName(null), "R00");
  assert.equal(nextNumericName("R00"), "R01");
  assert.equal(nextNumericName("R09"), "R10");
  assert.equal(nextNumericName("0"), "1");
  assert.equal(nextNumericName("final"), "final-1");
});

test("documento novo começa na A", () => {
  assert.equal(FIRST_REVISION_NAME, "A");
  assert.deepEqual(suggestRevision([]), { name: "A", phase: "ALPHA" });
});

test("comentada antes da aprovação: próxima letra", () => {
  assert.deepEqual(suggestRevision([{ name: "A", status: "COMMENTED" }]), { name: "B", phase: "ALPHA" });
  assert.deepEqual(
    suggestRevision([{ name: "A", status: "COMMENTED" }, { name: "B", status: "REJECTED" }]),
    { name: "C", phase: "ALPHA" },
  );
});

test("1ª aprovação zera o selo: R00", () => {
  const h = [{ name: "A", status: "COMMENTED" }, { name: "B", status: "APPROVED" }];
  assert.equal(hasClientApproval(h), true);
  assert.deepEqual(suggestRevision(h), { name: "R00", phase: "NUMERIC" });
  // Aprovada já substituída também conta como aprovação.
  assert.deepEqual(suggestRevision([{ name: "A", status: "SUPERSEDED" }]), { name: "R00", phase: "NUMERIC" });
});

test("depois da R00, numéricas — inclusive numérica comentada de novo", () => {
  const h = [
    { name: "A", status: "SUPERSEDED" },
    { name: "R00", status: "SUPERSEDED" },
    { name: "R01", status: "COMMENTED" },
  ];
  assert.deepEqual(suggestRevision(h), { name: "R02", phase: "NUMERIC" });
});

test("legado numérico sem aprovação continua numérico", () => {
  assert.deepEqual(suggestRevision([{ name: "R00", status: "IN_REVIEW" }]), { name: "R01", phase: "NUMERIC" });
  assert.deepEqual(suggestRevision([{ name: "0", status: "COMMENTED" }]), { name: "1", phase: "NUMERIC" });
});

test("cancelado não muda a sequência", () => {
  assert.deepEqual(suggestRevision([{ name: "A", status: "CANCELLED" }]), { name: "B", phase: "ALPHA" });
});

const T = (over = {}) => ({
  id: "t", code: "IFA", description: "Para aprovação", closesDocument: false,
  phases: [], documentTypes: [], isActive: true, ...over,
});

test("tipo de emissão sem restrição vale sempre", () => {
  assert.equal(issueTypeApplies(T(), "ALPHA", null), true);
  assert.equal(issueTypeApplies(T(), "NUMERIC", "Desenho"), true);
});

test("tipo inativo nunca vale", () => {
  assert.equal(issueTypeApplies(T({ isActive: false }), "ALPHA", null), false);
});

test("restrição por fase e por tipo de documento (sem acento nem caixa)", () => {
  const ifc = T({ code: "IFC", phases: ["NUMERIC"], documentTypes: ["Desenho", "Memorial de cálculo"] });
  assert.equal(issueTypeApplies(ifc, "ALPHA", "Desenho"), false);
  assert.equal(issueTypeApplies(ifc, "NUMERIC", "desenho"), true);
  assert.equal(issueTypeApplies(ifc, "NUMERIC", "MEMORIAL DE CALCULO"), true);
  assert.equal(issueTypeApplies(ifc, "NUMERIC", "Lista"), false);
  assert.equal(issueTypeApplies(ifc, "NUMERIC", null), false);
  assert.deepEqual(applicableIssueTypes([T(), ifc], "ALPHA", "Desenho").map((t) => t.code), ["IFA"]);
});

test("lista inicial: código + descrição; VOD encerra", () => {
  assert.equal(DEFAULT_ISSUE_TYPES.length, 8);
  assert.equal(DEFAULT_ISSUE_TYPES.find((t) => t.code === "VOD")?.closesDocument, true);
  assert.equal(DEFAULT_ISSUE_TYPES.filter((t) => t.closesDocument).length, 1);
});

test("formulário do tipo de emissão", () => {
  const ok = parseIssueTypeInput({
    code: " ifc ", description: "Para construção", phases: ["NUMERIC"],
    documentTypes: "Desenho; Memorial, Desenho", closesDocument: "on", sortOrder: "3",
  });
  assert.deepEqual(ok, {
    value: {
      code: "IFC", description: "Para construção", closesDocument: true,
      phases: ["NUMERIC"], documentTypes: ["Desenho", "Memorial"], sortOrder: 3,
    },
  });
  // As duas fases marcadas = sem restrição.
  assert.deepEqual(parseIssueTypeInput({ code: "A", description: "x", phases: ["ALPHA", "NUMERIC"] }).value.phases, []);
  assert.ok("error" in parseIssueTypeInput({ code: "", description: "x" }));
  assert.ok("error" in parseIssueTypeInput({ code: "IFA", description: "" }));
  assert.ok("error" in parseIssueTypeInput({ code: "IF A", description: "x" }));
  assert.ok("error" in parseIssueTypeInput({ code: "X".repeat(13), description: "x" }));
});

import {
  inInternalCycle, readyForClient, selfReviewStartError, sendToVerificationError, verifierOpinionError,
  parseChecklistItems, checklistFor, checklistComplete,
} from "../lib/revision-lifecycle.ts";

const rev = (o = {}) => ({ status: "DRAFT", internalReview: true, internalStage: null, verifierId: "p2", ...o });
const p1 = { userId: "p1", isManager: false, isResponsible: true };

test("revisão no ciclo interno só vai ao cliente verificada; legado e projeto sem ciclo vão direto", () => {
  assert.equal(inInternalCycle(rev()), true);
  assert.equal(inInternalCycle(rev({ status: "IN_REVIEW" })), false);
  assert.equal(readyForClient(rev()), false);
  assert.equal(readyForClient(rev({ internalStage: "VERIFICATION" })), false);
  assert.equal(readyForClient(rev({ internalStage: "VERIFIED" })), true);
  assert.equal(readyForClient(rev({ internalReview: false })), true);
});

test("iniciar autorrevisão: P1 ou gerente, com o PDF anexado", () => {
  assert.equal(selfReviewStartError(rev(), p1, true), null);
  assert.match(selfReviewStartError(rev(), p1, false), /Anexe o PDF/);
  assert.match(selfReviewStartError(rev(), { userId: "x", isManager: false, isResponsible: false }, true), /Só o projetista/);
  assert.match(selfReviewStartError(rev({ internalStage: "SELF_REVIEW" }), p1, true), /já foi iniciada/);
  assert.match(selfReviewStartError(rev({ internalReview: false }), p1, true), /não passa pelo ciclo/);
});

test("enviar para verificação: checklist, confirmação, sem trava, verificador ≠ P1, PDF novo depois de reprovar", () => {
  const ok = { verifierId: "p2", p1Ids: ["p1", "p1"], checklistOk: true, confirmed: true, blockers: 0, needsNewFile: false };
  const r = rev({ internalStage: "SELF_REVIEW" });
  assert.equal(sendToVerificationError(r, p1, ok), null);
  assert.match(sendToVerificationError(r, p1, { ...ok, checklistOk: false }), /checklist/);
  assert.match(sendToVerificationError(r, p1, { ...ok, confirmed: false }), /Confirme/);
  assert.match(sendToVerificationError(r, p1, { ...ok, blockers: 2 }), /2 pendência/);
  assert.match(sendToVerificationError(r, p1, { ...ok, verifierId: null }), /verificador/);
  assert.match(sendToVerificationError(r, p1, { ...ok, verifierId: "p1" }), /outra pessoa/);
  assert.match(sendToVerificationError(r, p1, { ...ok, needsNewFile: true }), /PDF corrigido/);
  assert.match(sendToVerificationError(rev(), p1, ok), /não está em autorrevisão/);
});

test("parecer do revisor: verificador ou gerente, nunca o P1; aprovar exige zero pendência interna", () => {
  const r = rev({ internalStage: "VERIFICATION" });
  const p2 = { userId: "p2", isManager: false, isResponsible: false };
  const base = { approve: true, blockers: 0, p1Ids: ["p1"], comment: "" };
  assert.equal(verifierOpinionError(r, p2, base), null);
  assert.match(verifierOpinionError(r, p2, { ...base, blockers: 1 }), /1 pendência/);
  assert.match(verifierOpinionError(r, p2, { ...base, approve: false }), /motivo/);
  assert.equal(verifierOpinionError(r, p2, { ...base, approve: false, comment: "Falta cota" }), null);
  assert.match(verifierOpinionError(r, { userId: "x", isManager: false, isResponsible: false }, base), /verificador designado/);
  // Gerente que é o próprio P1 não aprova a si mesmo.
  assert.match(verifierOpinionError(r, { userId: "p1", isManager: true, isResponsible: true }, base), /Quem emitiu/);
  assert.match(verifierOpinionError(rev({ internalStage: "SELF_REVIEW" }), p2, base), /não está em verificação/);
});

test("checklist da autorrevisão: um item por linha, tipo do documento ou padrão", () => {
  assert.deepEqual(parseChecklistItems("- Carimbo\n\n1. Cotas\n• Carimbo\n  Escala  "), ["Carimbo", "Cotas", "Escala"]);
  const t = [{ documentType: "", items: ["padrão"] }, { documentType: "Desenho", items: ["selo", "cotas"] }];
  assert.deepEqual(checklistFor(t, "desenho"), ["selo", "cotas"]);
  assert.deepEqual(checklistFor(t, "Memorial"), ["padrão"]);
  assert.deepEqual(checklistFor(t, null), ["padrão"]);
  assert.deepEqual(checklistFor([], "Desenho"), []);
  assert.equal(checklistComplete(["a", "b"], ["0", "1"]), true);
  assert.equal(checklistComplete(["a", "b"], ["0"]), false);
  assert.equal(checklistComplete([], []), true);
});

import { nextRevisionModes, modeNeedsReason, deliverError } from "../lib/revision-lifecycle.ts";

test("depois da aprovação: emissão direta (R00); entregue → reabertura; cancelado/VOD → reativação", () => {
  assert.deepEqual(nextRevisionModes(null), ["NORMAL"]);
  assert.deepEqual(nextRevisionModes({ status: "COMMENTED" }), ["NORMAL"]);
  assert.deepEqual(nextRevisionModes({ status: "APPROVED" }), ["DIRECT", "REOPEN"]);
  assert.deepEqual(nextRevisionModes({ status: "APPROVED", directIssue: true }), ["REOPEN"]);
  assert.deepEqual(nextRevisionModes({ status: "CANCELLED" }), ["REACTIVATE"]);
  assert.deepEqual(nextRevisionModes({ status: "APPROVED", directIssue: true, closesDocument: true }), ["REACTIVATE"]);
  assert.equal(modeNeedsReason("REOPEN"), true);
  assert.equal(modeNeedsReason("DIRECT"), false);
});

test("entrega da emissão final: projetista/gerente, com PDF e original", () => {
  const r = { status: "DRAFT", directIssue: true };
  const a = { userId: "p1", isManager: false, isResponsible: true };
  assert.equal(deliverError(r, a, { hasPdf: true, hasOriginal: true }), null);
  assert.match(deliverError(r, a, { hasPdf: false, hasOriginal: true }), /PDF/);
  assert.match(deliverError(r, a, { hasPdf: true, hasOriginal: false }), /original/);
  assert.match(deliverError({ ...r, directIssue: false }, a, { hasPdf: true, hasOriginal: true }), /não é uma emissão final/);
  assert.match(deliverError(r, { userId: "x", isManager: false, isResponsible: false }, { hasPdf: true, hasOriginal: true }), /Só o projetista/);
});

import { waiveCycleError } from "../lib/revision-lifecycle.ts";

test("dispensar ciclo interno: só gerente, com motivo, revisão no ciclo e ainda não verificada", () => {
  const manager = { userId: "m", isManager: true, isResponsible: false };
  const p1 = { userId: "p1", isManager: false, isResponsible: true };
  const inCycle = { status: "DRAFT", internalReview: true, internalStage: "VERIFICATION" };
  assert.equal(waiveCycleError(inCycle, manager, "projeto em andamento"), null);
  assert.match(waiveCycleError(inCycle, p1, "x"), /gerente/);
  assert.match(waiveCycleError(inCycle, { ...manager, isExecutive: true }, "x"), /gerente/);
  assert.match(waiveCycleError(inCycle, manager, "  "), /motivo/);
  assert.match(waiveCycleError({ ...inCycle, internalReview: false }, manager, "x"), /não está no ciclo/);
  assert.match(waiveCycleError({ ...inCycle, internalStage: "VERIFIED" }, manager, "x"), /já está verificada/);
});
