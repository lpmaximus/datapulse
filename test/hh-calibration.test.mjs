import { test } from "node:test";
import assert from "node:assert/strict";
import { calibrateHHPerA1 } from "../lib/hh-calibration.ts";

test("HH medido por A1, por disciplina, só com documentos emitidos", () => {
  const r = calibrateHHPerA1(
    [
      { discipline: "MEC", a1: 2, hours: 60, issued: true },
      { discipline: "MEC", a1: 1, hours: 18, issued: true },
      { discipline: "TUB", a1: 1, hours: 24, issued: true },
      { discipline: "TUB", a1: 1, hours: 30, issued: false }, // em produção: fora
      { discipline: "TUB", a1: null, hours: 10, issued: true }, // sem formato: fora
    ],
    24,
  );
  const mec = r.rows.find((x) => x.discipline === "MEC");
  assert.equal(mec.hhPerA1, 26);
  assert.equal(mec.deltaPct, 8.3);
  assert.equal(r.total.hhPerA1, 25.5);
  assert.equal(r.skipped, 2);
  assert.equal(r.enough, false);
});
