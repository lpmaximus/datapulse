import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSCurve, earnedAt, linearFraction, plannedAt } from "../lib/s-curve.ts";
import { WorkCalendar } from "../lib/schedule.ts";

const D = (s) => new Date(s + "T00:00:00.000Z");
const cal = new WorkCalendar();

test("distribuição linear em dias úteis", () => {
  // seg 05/01 a sex 09/01 = 5 dias
  assert.equal(linearFraction(cal, D("2026-01-05"), D("2026-01-09"), D("2026-01-04")), 0);
  assert.equal(linearFraction(cal, D("2026-01-05"), D("2026-01-09"), D("2026-01-06")), 0.4);
  assert.equal(linearFraction(cal, D("2026-01-05"), D("2026-01-09"), D("2026-01-09")), 1);
  assert.equal(linearFraction(cal, D("2026-01-05"), D("2026-01-09"), D("2026-01-10")), 1);
});

const act = (o) => ({
  id: "a", name: "a", hh: 100, baseline: { start: D("2026-01-05"), finish: D("2026-01-09"), hh: 100 },
  current: { start: D("2026-01-05"), finish: D("2026-01-09") }, progress: 0, done: false, actualFinish: null, docs: [], ...o,
});

test("agregado pelos documentos: emitiu 55%, aprovou 100%", () => {
  const a = act({ docs: [
    { hh: 48, issuedAt: D("2026-01-06"), approvedAt: D("2026-01-12") },
    { hh: 52, issuedAt: null, approvedAt: null },
  ] });
  assert.equal(earnedAt([a], 55, D("2026-01-20"), D("2026-01-05")), 0);
  assert.ok(Math.abs(earnedAt([a], 55, D("2026-01-20"), D("2026-01-07")) - 26.4) < 1e-9);
  assert.equal(earnedAt([a], 55, D("2026-01-20"), D("2026-01-12")), 48);
  assert.equal(plannedAt([a], cal, D("2026-01-07")), 60);
});

test("indicadores: IDP, IDC, desvio e término", () => {
  const a = act({ docs: [{ hh: 100, issuedAt: D("2026-01-06"), approvedAt: null }], current: { start: D("2026-01-05"), finish: D("2026-01-16") } });
  const { indicators: i, points } = buildSCurve({
    activities: [a], timeEntries: [{ date: D("2026-01-06"), hours: 110 }], issuedPct: 55, today: D("2026-01-09"),
  });
  assert.equal(i.bac, 100);
  assert.equal(i.plannedHH, 100);
  assert.equal(i.earnedHH, 55);
  assert.equal(i.spi, 0.55);
  assert.equal(i.cpi, 0.5);
  assert.equal(i.deviationPP, -45);
  assert.equal(i.finishSlipDays, 5);
  const last = points.at(-1);
  assert.equal(last.trendPct, 100);
  assert.ok(points.some((p) => p.date === "2026-01-09" && p.earnedPct === 55));
});
