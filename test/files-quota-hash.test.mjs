import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  remainingQuota,
  workspaceQuotaBytes,
  storeCapBytes,
  isSha256Hex,
  DEFAULT_WORKSPACE_QUOTA_MB,
  DEFAULT_STORE_CAP_MB,
} from "../lib/files.ts";

const MB = 1024 * 1024;

test("cota: vale o menor entre o workspace e a plataforma", () => {
  assert.deepEqual(remainingQuota({ storeUsed: 100 * MB, storeCap: 900 * MB, orgUsed: 450 * MB, orgQuota: 500 * MB }), {
    bytes: 50 * MB,
    scope: "workspace",
  });
  assert.deepEqual(remainingQuota({ storeUsed: 880 * MB, storeCap: 900 * MB, orgUsed: 10 * MB, orgQuota: 500 * MB }), {
    bytes: 20 * MB,
    scope: "store",
  });
});

test("cota: estourada nunca devolve negativo", () => {
  const r = remainingQuota({ storeUsed: 0, storeCap: 900 * MB, orgUsed: 600 * MB, orgQuota: 500 * MB });
  assert.equal(r.bytes, 0);
  assert.equal(r.scope, "workspace");
});

test("cota do workspace: própria da organização, senão env, senão padrão", () => {
  assert.equal(workspaceQuotaBytes(2048, {}), 2048 * MB);
  assert.equal(workspaceQuotaBytes(null, { WORKSPACE_QUOTA_MB: "1000" }), 1000 * MB);
  assert.equal(workspaceQuotaBytes(null, {}), DEFAULT_WORKSPACE_QUOTA_MB * MB);
  assert.equal(workspaceQuotaBytes(0, { WORKSPACE_QUOTA_MB: "lixo" }), DEFAULT_WORKSPACE_QUOTA_MB * MB);
});

test("teto da plataforma: env ou padrão", () => {
  assert.equal(storeCapBytes({}), DEFAULT_STORE_CAP_MB * MB);
  assert.equal(storeCapBytes({ BLOB_STORE_CAP_MB: "100000" }), 100000 * MB);
  assert.equal(storeCapBytes({ BLOB_STORE_CAP_MB: "-5" }), DEFAULT_STORE_CAP_MB * MB);
});

test("hash: formato SHA-256 hex", () => {
  const h = createHash("sha256").update("x").digest("hex");
  assert.ok(isSha256Hex(h));
  assert.ok(!isSha256Hex(h.toUpperCase()));
  assert.ok(!isSha256Hex(h.slice(1)));
});

test("hash por fluxo bate com o hash do conteúdo inteiro", async () => {
  // Mesma lógica de sha256OfStream (lib/server/files.ts), que importa o Prisma
  // e não roda isolada no teste: conferimos o algoritmo e o uso no registro.
  const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array(70_000).fill(7), new Uint8Array([9])];
  const stream = new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      c.close();
    },
  });
  const h = createHash("sha256");
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    h.update(value);
  }
  const whole = createHash("sha256").update(Buffer.concat(chunks.map((c) => Buffer.from(c)))).digest("hex");
  assert.equal(h.digest("hex"), whole);

  const src = readFileSync(new URL("../app/actions/project-files.ts", import.meta.url), "utf8");
  assert.match(src, /sha256OfBlob\(pathname\)/, "o registro calcula o hash lendo o blob");
  assert.match(src, /sha256,\n/, "o hash é gravado na criação do arquivo");
});
