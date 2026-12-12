import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMigrations, localMigrations } from "../scripts/migration-guard.mjs";

const done = (name) => ({ migration_name: name, finished_at: new Date(), rolled_back_at: null });
const local = ["20260101_a", "20260201_b", "20260301_c"];

test("nada pendente", () => {
  const r = checkMigrations(local, local.map(done));
  assert.equal(r.ok, true);
  assert.deepEqual(r.pending, []);
});

test("pendente mais nova que a última aplicada: pode migrar", () => {
  const r = checkMigrations(local, [done("20260101_a"), done("20260201_b")]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.pending, ["20260301_c"]);
});

test("buraco no histórico: recusa", () => {
  const r = checkMigrations(local, [done("20260101_a"), done("20260301_c")]);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /20260201_b/);
});

test("migração com falha no banco: recusa", () => {
  const r = checkMigrations(local, [done("20260101_a"), { migration_name: "20260201_b", finished_at: null, rolled_back_at: null }]);
  assert.equal(r.ok, false);
});

test("migração revertida conta como pendente", () => {
  const r = checkMigrations(local, [done("20260101_a"), done("20260201_b"), { migration_name: "20260301_c", finished_at: null, rolled_back_at: new Date() }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.pending, ["20260301_c"]);
});

test("lê as pastas de prisma/migrations em ordem", () => {
  const m = localMigrations();
  assert.ok(m.length >= 30);
  assert.deepEqual(m, [...m].sort());
  assert.ok(!m.includes("migration_lock.toml"));
});
