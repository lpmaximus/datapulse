import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { checkCronAuth, MIN_CRON_SECRET_LENGTH } from "../lib/cron-auth.ts";

const SECRET = "s3gredo-de-teste-bem-comprido";

test("cron: sem segredo configurado nega sempre (fail-closed)", () => {
  for (const secret of [undefined, null, "", "   "]) {
    const r = checkCronAuth(secret, "Bearer undefined");
    assert.equal(r.ok, false);
    assert.equal(r.status, 503);
  }
  // Mesmo um cabeçalho "Bearer " vazio não passa quando o segredo falta.
  assert.equal(checkCronAuth("", "Bearer ").ok, false);
});

test("cron: segredo curto demais é tratado como mal configurado", () => {
  const short = "x".repeat(MIN_CRON_SECRET_LENGTH - 1);
  const r = checkCronAuth(short, `Bearer ${short}`);
  assert.equal(r.ok, false);
  assert.equal(r.status, 503);
});

test("cron: cabeçalho ausente, errado ou com outro esquema → 401", () => {
  for (const header of [null, "", `Bearer ${SECRET}x`, `bearer ${SECRET}`, SECRET, `Basic ${SECRET}`]) {
    const r = checkCronAuth(SECRET, header);
    assert.equal(r.ok, false, String(header));
    assert.equal(r.status, 401);
  }
});

test("cron: cabeçalho correto passa", () => {
  assert.deepEqual(checkCronAuth(SECRET, `Bearer ${SECRET}`), { ok: true });
});

test("cron: toda rota em app/api/cron usa o guarda fail-closed", () => {
  const base = new URL("../app/api/cron/", import.meta.url);
  const dirs = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory());
  assert.ok(dirs.length >= 2);
  for (const d of dirs) {
    const src = readFileSync(new URL(`${d.name}/route.ts`, base), "utf8");
    assert.match(src, /denyUnlessCron\(request/, `${d.name} sem denyUnlessCron`);
    assert.doesNotMatch(src, /if \(secret &&/, `${d.name} ainda tem o padrão fail-open`);
  }
});
