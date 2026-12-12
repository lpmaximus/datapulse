import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAttachRevisionFile, canRemoveRevisionFile, fileRound, revisionBlobName, revisionFileTitle,
} from "../lib/revision-files.ts";

const base = { isManager: false, isResponsible: false, isAnalyst: false, hasExisting: false };
const issue = (o) => canAttachRevisionFile({ role: "ISSUE", ...base, ...o });
const comm = (o) => canAttachRevisionFile({ role: "COMMENTED", ...base, ...o });

test("PDF da revisão: projetista ou gerente; analista não", () => {
  assert.equal(issue({ status: "DRAFT", isResponsible: true }).ok, true);
  assert.equal(issue({ status: "DRAFT", isManager: true }).ok, true);
  assert.equal(issue({ status: "DRAFT", isAnalyst: true }).ok, false);
});

test("PDF da revisão: troca livre em produção, trava depois de emitida", () => {
  assert.deepEqual(issue({ status: "DRAFT", isResponsible: true, hasExisting: true }), { ok: true, replaces: true });
  const locked = issue({ status: "IN_REVIEW", isResponsible: true, hasExisting: true });
  assert.equal(locked.ok, false);
  assert.match(locked.error, /nova revisão/);
  // legado: em análise sem PDF aceita anexar uma vez
  assert.deepEqual(issue({ status: "IN_REVIEW", isManager: true }), { ok: true, replaces: false });
  for (const status of ["APPROVED", "COMMENTED", "REJECTED", "SUPERSEDED", "CANCELLED"]) {
    assert.equal(issue({ status, isManager: true }).ok, false, status);
  }
});

test("remover PDF da revisão só em produção", () => {
  assert.equal(canRemoveRevisionFile({ role: "ISSUE", ...base, status: "DRAFT", isResponsible: true }).ok, true);
  assert.equal(canRemoveRevisionFile({ role: "ISSUE", ...base, status: "IN_REVIEW", isResponsible: true }).ok, false);
});

test("PDF comentado: analista ou gerente; projetista não", () => {
  assert.equal(comm({ status: "IN_REVIEW", isAnalyst: true }).ok, true);
  assert.equal(comm({ status: "IN_REVIEW", isManager: true }).ok, true);
  assert.equal(comm({ status: "IN_REVIEW", isResponsible: true }).ok, false);
});

test("PDF comentado: troca durante a análise; depois do parecer só anexa se faltava", () => {
  assert.deepEqual(comm({ status: "IN_REVIEW", isAnalyst: true, hasExisting: true }), { ok: true, replaces: true });
  assert.deepEqual(comm({ status: "COMMENTED", isAnalyst: true }), { ok: true, replaces: false });
  assert.equal(comm({ status: "COMMENTED", isAnalyst: true, hasExisting: true }).ok, false);
  assert.equal(comm({ status: "DRAFT", isAnalyst: true }).ok, false);
  assert.equal(comm({ status: "SUPERSEDED", isAnalyst: true }).ok, false);
  assert.equal(canRemoveRevisionFile({ role: "COMMENTED", ...base, status: "APPROVED", isAnalyst: true }).ok, false);
  assert.equal(canRemoveRevisionFile({ role: "COMMENTED", ...base, status: "IN_REVIEW", isAnalyst: true }).ok, true);
});

test("passagem, nome do blob e título", () => {
  assert.equal(fileRound("ISSUE", 3), 0);
  assert.equal(fileRound("COMMENTED", 2), 2);
  assert.equal(fileRound("COMMENTED", 0), 1);
  assert.equal(revisionBlobName("abc", "ISSUE", "x.pdf"), "rev-abc-emissao-x.pdf");
  assert.match(revisionBlobName("abc", "COMMENTED", "x.pdf"), /^[A-Za-z0-9._-]+$/);
  assert.equal(revisionFileTitle({ number: "FL-001", name: "Caderno" }, "R00", "COMMENTED", 1), "FL-001 R00 — comentado (passagem 1)");
});

test("ciclo interno: PDF em versões na autorrevisão, travado na verificação e depois", async () => {
  const { canAttachRevisionFile, canRemoveRevisionFile, fileRound, revisionFileTitle } = await import("../lib/revision-files.ts");
  const base = { role: "ISSUE", status: "DRAFT", isManager: false, isResponsible: true, isAnalyst: false };
  assert.deepEqual(canAttachRevisionFile({ ...base, hasExisting: true }), { ok: true, replaces: true });
  assert.deepEqual(canAttachRevisionFile({ ...base, internalStage: "SELF_REVIEW", hasExisting: true }), {
    ok: true, replaces: false, newVersion: true,
  });
  assert.deepEqual(canAttachRevisionFile({ ...base, internalStage: "SELF_REVIEW", hasExisting: false }), { ok: true, replaces: false });
  assert.equal(canAttachRevisionFile({ ...base, internalStage: "VERIFICATION", hasExisting: true }).ok, false);
  assert.equal(canAttachRevisionFile({ ...base, internalStage: "VERIFIED", hasExisting: true }).ok, false);
  assert.equal(canRemoveRevisionFile({ ...base, internalStage: "SELF_REVIEW" }).ok, false);
  assert.equal(canRemoveRevisionFile({ ...base }).ok, true);
  assert.equal(fileRound("ISSUE", 3, 2), 2);
  assert.equal(fileRound("COMMENTED", 3, 2), 3);
  assert.equal(revisionFileTitle({ number: "D-1", name: "x" }, "A", "ISSUE", 1), "D-1 A — versão 2");
  assert.equal(revisionFileTitle({ number: "D-1", name: "x" }, "A", "ISSUE", 0), "D-1 A");
});

test("teto por arquivo na fase beta: 10 MB", async () => {
  const { MAX_FILE_BYTES, formatBytes } = await import("../lib/files.ts");
  assert.equal(MAX_FILE_BYTES, 10 * 1024 * 1024);
  assert.match(formatBytes(MAX_FILE_BYTES), /10/);
});
