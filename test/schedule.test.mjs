import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WorkCalendar,
  computeSchedule,
  diffSchedule,
  durationFromHH,
  formatPredecessors,
  parsePredecessors,
} from "../lib/schedule.ts";

const D = (s) => new Date(s + "T00:00:00.000Z");
const iso = (d) => d.toISOString().slice(0, 10);
const T = (id, o = {}) => ({
  id, name: id, parentId: null, milestone: false, mode: "AUTO", durationDays: 1,
  start: null, finish: null, constraint: "ASAP", constraintDate: null,
  done: false, cancelled: false, actualStart: null, actualFinish: null, ...o,
});
// seg 05/01/2026
const BASE = { projectStart: D("2026-01-05"), statusDate: D("2026-01-05"), holidays: [] };

test("calendário: dias úteis, feriados, diferença", () => {
  const c = new WorkCalendar(["2026-01-07"]);
  assert.equal(iso(c.add(D("2026-01-05"), 2)), "2026-01-08"); // pula qua 07 (feriado)
  assert.equal(iso(c.add(D("2026-01-09"), 1)), "2026-01-12"); // sex → seg
  assert.equal(iso(c.add(D("2026-01-12"), -1)), "2026-01-09");
  assert.equal(c.diff(D("2026-01-05"), D("2026-01-12")), 4);
  assert.equal(c.span(D("2026-01-05"), D("2026-01-05")), 1);
});

test("HH → duração: 528 HH com 3 pessoas = 22 dias", () => {
  assert.equal(durationFromHH(528, 3), 22);
  assert.equal(durationFromHH(24, 1), 3);
  assert.equal(durationFromHH(0, 1), 1);
});

test("cadeia TI com defasagem, folga e caminho crítico", () => {
  const r = computeSchedule({
    ...BASE,
    tasks: [T("A", { durationDays: 3 }), T("B", { durationDays: 2 }), T("C", { durationDays: 1 })],
    dependencies: [
      { predecessorId: "A", successorId: "B", type: "FS", lagDays: 0 },
      { predecessorId: "A", successorId: "C", type: "FS", lagDays: 0 },
    ],
  });
  const a = r.tasks.get("A"), b = r.tasks.get("B"), c = r.tasks.get("C");
  assert.equal(iso(a.start), "2026-01-05");
  assert.equal(iso(a.finish), "2026-01-07");
  assert.equal(iso(b.start), "2026-01-08");
  assert.equal(iso(b.finish), "2026-01-09");
  assert.equal(iso(c.finish), "2026-01-08");
  assert.equal(c.totalFloat, 1);
  assert.ok(a.critical && b.critical && !c.critical);
  assert.equal(iso(r.projectFinish), "2026-01-09");
});

test("II, TT e IT", () => {
  const r = computeSchedule({
    ...BASE,
    tasks: [T("A", { durationDays: 5 }), T("B", { durationDays: 2 }), T("C", { durationDays: 2 }), T("D", { durationDays: 1 })],
    dependencies: [
      { predecessorId: "A", successorId: "B", type: "SS", lagDays: 2 },
      { predecessorId: "A", successorId: "C", type: "FF", lagDays: 0 },
      { predecessorId: "B", successorId: "D", type: "SF", lagDays: 0 },
    ],
  });
  assert.equal(iso(r.tasks.get("B").start), "2026-01-07");
  assert.equal(iso(r.tasks.get("C").finish), "2026-01-09");
  assert.equal(iso(r.tasks.get("C").start), "2026-01-08");
  assert.equal(iso(r.tasks.get("D").finish), "2026-01-06"); // termina antes de B começar
});

test("manual não se move; restrição NAO_INICIAR_ANTES segura; resumo soma filhas", () => {
  const r = computeSchedule({
    ...BASE,
    tasks: [
      T("G", {}),
      T("A", { parentId: "G", durationDays: 2 }),
      T("M", { parentId: "G", mode: "MANUAL", start: D("2026-01-05"), finish: D("2026-01-06") }),
      T("S", { parentId: "G", durationDays: 1, constraint: "SNET", constraintDate: D("2026-01-20") }),
    ],
    dependencies: [{ predecessorId: "A", successorId: "M", type: "FS", lagDays: 0 }],
  });
  assert.equal(iso(r.tasks.get("M").start), "2026-01-05");
  assert.equal(iso(r.tasks.get("S").start), "2026-01-20");
  const g = r.tasks.get("G");
  assert.ok(g.summary);
  assert.equal(iso(g.start), "2026-01-05");
  assert.equal(iso(g.finish), "2026-01-20");
});

test("data de status: não iniciada não começa no passado; concluída fica nas datas reais", () => {
  const r = computeSchedule({
    projectStart: D("2026-01-05"),
    statusDate: D("2026-01-14"),
    tasks: [
      T("A", { durationDays: 2, done: true, actualStart: D("2026-01-05"), actualFinish: D("2026-01-06") }),
      T("B", { durationDays: 3 }),
    ],
    dependencies: [{ predecessorId: "A", successorId: "B", type: "FS", lagDays: 0 }],
  });
  assert.equal(iso(r.tasks.get("A").finish), "2026-01-06");
  assert.equal(iso(r.tasks.get("B").start), "2026-01-14");
  assert.equal(iso(r.tasks.get("B").finish), "2026-01-16");
});

test("ciclo vira aviso e o cálculo segue", () => {
  const r = computeSchedule({
    ...BASE,
    tasks: [T("A"), T("B")],
    dependencies: [
      { predecessorId: "A", successorId: "B", type: "FS", lagDays: 0 },
      { predecessorId: "B", successorId: "A", type: "FS", lagDays: 0 },
    ],
  });
  assert.equal(r.tasks.size, 2);
  assert.ok(r.warnings.some((w) => w.includes("ciclo")));
});

test("prévia lista só o que mudou, com deslocamento em dias úteis", () => {
  const tasks = [T("A", { durationDays: 3, start: D("2026-01-05"), finish: D("2026-01-07") }), T("B", { durationDays: 2, start: D("2026-01-08"), finish: D("2026-01-09") })];
  tasks[0].durationDays = 5;
  const r = computeSchedule({ ...BASE, tasks, dependencies: [{ predecessorId: "A", successorId: "B", type: "FS", lagDays: 0 }] });
  const ch = diffSchedule(tasks, r);
  assert.deepEqual(ch.map((c) => [c.id, c.finishShift]), [["A", 2], ["B", 2]]);
});

test("predecessoras em texto", () => {
  const p = parsePredecessors("3; 1.5.2II+2, 1.5.1.1.4tt-1");
  assert.equal(p.error, null);
  assert.deepEqual(p.items, [
    { ref: "3", type: "FS", lagDays: 0 },
    { ref: "1.5.2", type: "SS", lagDays: 2 },
    { ref: "1.5.1.1.4", type: "FF", lagDays: -1 },
  ]);
  assert.equal(formatPredecessors(p.items), "3; 1.5.2II+2; 1.5.1.1.4TT-1");
  assert.ok(parsePredecessors("abc").error);
});
