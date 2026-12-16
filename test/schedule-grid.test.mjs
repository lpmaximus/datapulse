import { test } from "node:test";
import assert from "node:assert/strict";
import { applyGridEdit, predecessorText, wbsCodes } from "../lib/schedule-grid.ts";

const D = (s) => new Date(s + "T00:00:00.000Z");
const R = (id, ref, o = {}) => ({
  id, ref, name: id, parentId: null, kind: "TASK", mode: "AUTO", durationDays: 2, durationFromHH: false,
  hh: null, crew: null, start: D("2026-01-05"), finish: D("2026-01-06"), constraint: "ASAP", constraintDate: null,
  status: "NOT_STARTED", sortOrder: ref, ...o,
});

test("EDT: recuo cria resumo e códigos 1, 1.1", () => {
  let st = { rows: [R("A", 1), R("B", 2), R("C", 3)], deps: [{ predecessorId: "A", successorId: "C", type: "FS", lagDays: 0 }] };
  const o = applyGridEdit(st, "B", { field: "indent" });
  assert.equal(o.error, null);
  assert.equal(o.state.rows.find((r) => r.id === "B").parentId, "A");
  assert.equal(o.state.deps.length, 0); // A virou resumo
  const codes = wbsCodes(o.state.rows);
  assert.equal(codes.get("B"), "1.1");
  assert.equal(codes.get("C"), "2");
  const back = applyGridEdit(o.state, "B", { field: "outdent" });
  assert.equal(back.state.rows.find((r) => r.id === "B").parentId, null);
});

test("predecessoras: texto ↔ ligações; manual vira automática", () => {
  const st = { rows: [R("A", 1), R("B", 2, { mode: "MANUAL" })], deps: [] };
  const o = applyGridEdit(st, "B", { field: "predecessors", value: "1TI+2" });
  assert.equal(o.error, null);
  assert.equal(o.state.rows.find((r) => r.id === "B").mode, "AUTO");
  assert.equal(predecessorText("B", o.state), "1TI+2");
  assert.ok(applyGridEdit(st, "B", { field: "predecessors", value: "9" }).error);
});

test("predecessoras pelo código EDT, não pelo Id", () => {
  // Id 5 é a linha 1.1 (filha de 1); Id 9 é a 2.
  const st = {
    rows: [R("P", 1), R("A", 5, { parentId: "P" }), R("B", 9)],
    deps: [],
  };
  const o = applyGridEdit(st, "B", { field: "predecessors", value: "1.1" });
  assert.equal(o.error, null);
  assert.equal(o.state.deps[0].predecessorId, "A");
  assert.equal(predecessorText("B", o.state), "1.1");
  assert.ok(applyGridEdit(st, "B", { field: "predecessors", value: "5" }).error); // Id não vale
  assert.ok(applyGridEdit(st, "B", { field: "predecessors", value: "1" }).error); // resumo
});

test("início em automática vira restrição; término muda a duração; duração desliga HH", () => {
  const st = { rows: [R("A", 1, { durationFromHH: true })], deps: [] };
  const a = applyGridEdit(st, "A", { field: "start", value: D("2026-02-02") }).state.rows[0];
  assert.equal(a.constraint, "SNET");
  const b = applyGridEdit(st, "A", { field: "finish", value: D("2026-01-09") }).state.rows[0];
  assert.equal(b.durationDays, 5);
  assert.equal(b.durationFromHH, false);
  const c = applyGridEdit(st, "A", { field: "duration", value: 4 }).state.rows[0];
  assert.equal(c.durationFromHH, false);
});

test("resumo não aceita duração nem predecessora", () => {
  const st = { rows: [R("A", 1), R("B", 2, { parentId: "A" })], deps: [] };
  assert.ok(applyGridEdit(st, "A", { field: "duration", value: 3 }).error);
  assert.ok(applyGridEdit(st, "B", { field: "predecessors", value: "1" }).error);
});

test("tipo: atividade ↔ marco; resumo não muda de tipo", () => {
  const st = { rows: [R("A", 1, { durationDays: 4 }), R("G", 2), R("C", 3, { parentId: "G" })], deps: [] };
  const m = applyGridEdit(st, "A", { field: "kind", value: "MILESTONE" }).state.rows[0];
  assert.equal(m.kind, "MILESTONE");
  assert.equal(m.durationDays, 0);
  const t = applyGridEdit({ rows: [m], deps: [] }, "A", { field: "kind", value: "TASK" }).state.rows[0];
  assert.equal(t.kind, "TASK");
  assert.equal(t.durationDays, 1);
  assert.ok(applyGridEdit(st, "G", { field: "kind", value: "MILESTONE" }).error);
});
