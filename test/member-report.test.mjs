import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMemberReport, dueSituation, flowOf } from "../lib/member-report.ts";

const NOW = new Date("2026-12-17T13:00:00Z"); // quinta, 10h em Brasília
const d = (s) => new Date(s + "T00:00:00.000Z");

function rev(o) {
  return {
    revisionId: o.id,
    documentId: "d" + o.id,
    documentNumber: "DOC-" + o.id,
    documentName: "Documento " + o.id,
    disciplineTag: "ELE",
    revisionName: "R00",
    status: "IN_REVIEW",
    projectId: "p1",
    projectName: "Projeto 1",
    projectOsNumber: "OS-1",
    packageId: "k1",
    packageName: "Pacote 1",
    memberId: "u1",
    memberName: "Ana",
    issuedAt: null,
    dueAt: null,
    analyzedAt: null,
    ...o,
  };
}

test("fluxo: aprovado, substituído e cancelado são fechados", () => {
  assert.equal(flowOf("APPROVED"), "CLOSED");
  assert.equal(flowOf("CANCELLED"), "CLOSED");
  assert.equal(flowOf("SUPERSEDED"), "CLOSED");
  for (const s of ["DRAFT", "IN_REVIEW", "COMMENTED", "REJECTED"]) assert.equal(flowOf(s), "OPEN");
});

test("aberto: vence hoje está em dia; ontem = 1 dia de atraso", () => {
  assert.deepEqual(dueSituation({ status: "IN_REVIEW", dueAt: d("2026-12-17"), analyzedAt: null }, NOW), {
    situation: "ON_TIME",
    daysLate: 0,
  });
  assert.deepEqual(dueSituation({ status: "IN_REVIEW", dueAt: d("2026-12-16"), analyzedAt: null }, NOW), {
    situation: "LATE",
    daysLate: 1,
  });
  assert.deepEqual(dueSituation({ status: "DRAFT", dueAt: d("2026-12-10"), analyzedAt: null }, NOW), {
    situation: "LATE",
    daysLate: 7,
  });
});

test("sem vencimento não é atrasado nem em dia", () => {
  assert.equal(dueSituation({ status: "IN_REVIEW", dueAt: null, analyzedAt: null }, NOW).situation, "NO_DUE");
});

test("fechado: compara análise com vencimento; cancelado fica fora", () => {
  assert.deepEqual(
    dueSituation({ status: "APPROVED", dueAt: d("2026-12-10"), analyzedAt: d("2026-12-14") }, NOW),
    { situation: "LATE", daysLate: 4 },
  );
  assert.equal(
    dueSituation({ status: "APPROVED", dueAt: d("2026-12-10"), analyzedAt: d("2026-12-10") }, NOW).situation,
    "ON_TIME",
  );
  assert.equal(
    dueSituation({ status: "CANCELLED", dueAt: d("2026-12-01"), analyzedAt: null }, NOW).situation,
    "NO_DUE",
  );
});

test("agrupa por membro > projeto > pacote e ordena por atraso", () => {
  const r = buildMemberReport(
    [
      rev({ id: "1", dueAt: d("2026-12-10") }), // Ana, atrasado 7
      rev({ id: "2", dueAt: d("2026-12-20") }), // Ana, em dia
      rev({ id: "3", status: "APPROVED", dueAt: d("2026-12-01"), analyzedAt: d("2026-12-03") }), // Ana, fechado c/ atraso
      rev({ id: "4", memberId: "u2", memberName: "Bia", dueAt: d("2026-12-16") }), // Bia, 1 dia
      rev({ id: "5", memberId: null, memberName: null, dueAt: d("2026-12-01") }), // sem responsável
    ],
    NOW,
  );
  assert.deepEqual(r.members.map((m) => m.memberName), ["Ana", "Bia", "Sem responsável"]);
  const ana = r.members[0];
  assert.equal(ana.counts.open, 2);
  assert.equal(ana.counts.openLate, 1);
  assert.equal(ana.counts.openOnTime, 1);
  assert.equal(ana.counts.closed, 1);
  assert.equal(ana.counts.closedLate, 1);
  assert.equal(ana.maxDaysLate, 7);
  assert.equal(ana.projects[0].packages[0].docs[0].revisionId, "1"); // maior atraso primeiro
  assert.equal(r.totals.total, 5);
});

test("filtro de fluxo", () => {
  const input = [
    rev({ id: "1", dueAt: d("2026-12-10") }),
    rev({ id: "2", status: "APPROVED", dueAt: d("2026-12-01"), analyzedAt: d("2026-12-01") }),
  ];
  assert.equal(buildMemberReport(input, NOW, "open").totals.total, 1);
  assert.equal(buildMemberReport(input, NOW, "closed").totals.total, 1);
  assert.equal(buildMemberReport(input, NOW, "all").totals.total, 2);
});
