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
