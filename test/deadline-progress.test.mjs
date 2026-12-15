import { test } from "node:test";
import assert from "node:assert/strict";
import {
  brazilianNationalHolidays,
  clientReviewDue,
  easterSunday,
  effectiveHolidays,
  reissueDue,
  resolveDeadlineSettings,
} from "../lib/deadline-settings.ts";
import {
  documentMilestones,
  documentProgressAt,
  progressSummary,
  realizedCurve,
  weightDocuments,
} from "../lib/physical-progress.ts";

const ORG = { clientReviewDays: 5, reissueDays: 3, issuedProgressPct: 55, hhPerA1: 24, considerHolidays: true };
const D = (s) => new Date(s + "T00:00:00.000Z");

test("Páscoa e feriados nacionais", () => {
  assert.equal(easterSunday(2026).toISOString().slice(0, 10), "2026-04-05");
  assert.equal(easterSunday(2027).toISOString().slice(0, 10), "2027-03-28");
  const h = brazilianNationalHolidays(2026).map((x) => x.date);
  assert.ok(h.includes("2026-04-03")); // Sexta-feira Santa
  assert.ok(h.includes("2026-06-04")); // Corpus Christi
  assert.ok(h.includes("2026-11-20"));
});

test("projeto herda da organização e sobrescreve o que quiser", () => {
  const s = resolveDeadlineSettings(ORG, { clientReviewDays: 3, considerHolidays: null }, [], "p1");
  assert.equal(s.clientReviewDays, 3);
  assert.equal(s.inherited.clientReviewDays, false);
  assert.equal(s.reissueDays, 3);
  assert.equal(s.inherited.reissueDays, true);
});

test("feriados: org menos excluídos no projeto, mais os do projeto; desligado = nenhum", () => {
  const rows = [
    { date: "2026-11-20", name: "Consciência", projectId: null, excluded: false },
    { date: "2026-11-02", name: "Finados", projectId: null, excluded: false },
    { date: "2026-11-20", name: "x", projectId: "p1", excluded: true },
    { date: "2026-12-08", name: "Municipal", projectId: "p1", excluded: false },
  ];
  assert.deepEqual(effectiveHolidays(rows, "p1"), ["2026-11-02", "2026-12-08"]);
  assert.deepEqual(resolveDeadlineSettings({ ...ORG, considerHolidays: false }, null, rows, "p1").holidays, []);
});

test("prazos sugeridos respeitam dias e feriados", () => {
  const rules = { clientReviewDays: 5, reissueDays: 2, holidays: ["2026-11-20"] };
  // qui 19/11 + 5 úteis, pulando sex 20/11 (feriado) → sex 27/11
  assert.equal(clientReviewDue(D("2026-11-19"), rules).toISOString().slice(0, 10), "2026-11-27");
  assert.equal(reissueDue(D("2026-11-19"), rules).toISOString().slice(0, 10), "2026-11-24");
  assert.equal(reissueDue(D("2026-11-19"), { ...rules, reissueDays: null }), null);
});

test("avanço por marcos: emitiu = X, aprovou = 100, comentado não soma", () => {
  const doc = {
    id: "d1",
    sheetFormat: "A1",
    sheetCount: 2,
    revisions: [
      { status: "COMMENTED", sequence: 0, transitions: [{ action: "SUBMITTED", createdAt: D("2026-10-01") }, { action: "COMMENTED", createdAt: D("2026-10-05") }] },
      { status: "APPROVED", sequence: 1, transitions: [{ action: "SUBMITTED", createdAt: D("2026-10-10") }, { action: "APPROVED", createdAt: D("2026-10-15") }] },
    ],
  };
  const m = documentMilestones(doc);
  assert.equal(documentProgressAt(m, D("2026-09-30"), 55), 0);
  assert.equal(documentProgressAt(m, D("2026-10-07"), 55), 55);
  assert.equal(documentProgressAt(m, D("2026-10-15"), 55), 100);
});

test("projeto ponderado por A1 × HH; cancelado sai; sem formato usa o peso médio", () => {
  const mk = (id, fmt, count, sub, appr, status = "IN_REVIEW") => ({
    id, sheetFormat: fmt, sheetCount: count,
    revisions: [{ status, sequence: 0, transitions: [
      ...(sub ? [{ action: "SUBMITTED", createdAt: D(sub) }] : []),
      ...(appr ? [{ action: "APPROVED", createdAt: D(appr) }] : []),
    ] }],
  });
  const docs = weightDocuments([
    mk("a", "A1", 1, "2026-10-01", "2026-10-10", "APPROVED"), // 1 A1, 100%
    mk("b", "A4", 8, "2026-10-01", null),                     // 1 A1, 55%
    mk("c", null, 1, null, null),                             // peso médio 1 A1, 0%
    mk("d", "A0", 1, null, null, "CANCELLED"),                // fora
  ].map(documentMilestones));
  const s = progressSummary(docs, D("2026-10-20"), 55, 24);
  assert.equal(docs.length, 3);
  assert.equal(s.totalA1, 3);
  assert.equal(s.totalHH, 72);
  assert.ok(Math.abs(s.pct - 155 / 3) < 1e-9);
  assert.equal(s.withoutFormat, 1);
  const curve = realizedCurve(docs, D("2026-10-20"), 55, 24);
  assert.equal(curve[0].pct, 0);
  assert.equal(curve.at(-1).pct, Math.round((155 / 3) * 10) / 10);
});
