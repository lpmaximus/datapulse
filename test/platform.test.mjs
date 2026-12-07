import { test } from "node:test";
import assert from "node:assert/strict";
import {
  failureWindowStart,
  isLoginBlocked,
  isNoticeActive,
  findOrphans,
  backupBranchName,
  csvCell,
  MAX_FAILURES_PER_EMAIL,
  MAX_FAILURES_PER_IP,
} from "../lib/platform.ts";

const now = new Date("2026-12-07T12:00:00Z");

test("janela de falhas: 15 min, ou desde o desbloqueio manual se mais recente", () => {
  assert.equal(failureWindowStart(now, null).toISOString(), "2026-12-07T11:45:00.000Z");
  const unlocked = new Date("2026-12-07T11:55:00Z");
  assert.equal(failureWindowStart(now, unlocked).toISOString(), unlocked.toISOString());
  const old = new Date("2026-12-07T10:00:00Z");
  assert.equal(failureWindowStart(now, old).toISOString(), "2026-12-07T11:45:00.000Z");
});

test("bloqueio por e-mail ou por IP", () => {
  assert.equal(isLoginBlocked(MAX_FAILURES_PER_EMAIL - 1, 0), false);
  assert.equal(isLoginBlocked(MAX_FAILURES_PER_EMAIL, 0), true);
  assert.equal(isLoginBlocked(0, MAX_FAILURES_PER_IP), true);
});

test("aviso geral respeita texto e janela", () => {
  assert.equal(isNoticeActive(null, now), false);
  assert.equal(isNoticeActive({ noticeText: "  ", noticeStartsAt: null, noticeEndsAt: null }, now), false);
  assert.equal(isNoticeActive({ noticeText: "Manutenção", noticeStartsAt: null, noticeEndsAt: null }, now), true);
  assert.equal(
    isNoticeActive({ noticeText: "x", noticeStartsAt: new Date("2026-12-08T00:00:00Z"), noticeEndsAt: null }, now),
    false,
  );
  assert.equal(
    isNoticeActive({ noticeText: "x", noticeStartsAt: null, noticeEndsAt: new Date("2026-12-07T11:00:00Z") }, now),
    false,
  );
});

test("órfãos: blob sem registro (fora da carência) e registro sem blob", () => {
  const blobs = [
    { pathname: "projetos/p1/a.pdf", size: 100, uploadedAt: new Date("2026-12-01T00:00:00Z") },
    { pathname: "projetos/p1/orfao.pdf", size: 300, uploadedAt: new Date("2026-12-01T00:00:00Z") },
    { pathname: "projetos/p1/subindo.pdf", size: 50, uploadedAt: new Date("2026-12-07T11:50:00Z") },
  ];
  const records = [
    { id: "f1", pathname: "projetos/p1/a.pdf", fileName: "a.pdf" },
    { id: "f2", pathname: "projetos/p1/sumiu.pdf", fileName: "sumiu.pdf" },
  ];
  const r = findOrphans(blobs, records, now);
  assert.deepEqual(r.blobsWithoutRecord.map((b) => b.pathname), ["projetos/p1/orfao.pdf"]);
  assert.deepEqual(r.recordsWithoutBlob.map((x) => x.id), ["f2"]);
  assert.equal(r.orphanBytes, 300);
});

test("nome da branch de backup e CSV", () => {
  assert.equal(backupBranchName(new Date("2026-03-04T05:06:00Z")), "backup-20260304-0506");
  assert.equal(csvCell('a;b "c"'), '"a;b ""c"""');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell("simples"), "simples");
});

import { deletionBlockers, normalizeEmail } from "../lib/platform.ts";

test("exclusão só para quem não tem histórico de trabalho", () => {
  const zero = {
    timeEntries: 0, signalRequests: 0, delegations: 0, tasks: 0, documents: 0, revisions: 0,
    projectsManaged: 0, impediments: 0, requests: 0, files: 0, measurements: 0, statusChanges: 0,
  };
  assert.deepEqual(deletionBlockers(zero), []);
  assert.deepEqual(deletionBlockers({ ...zero, timeEntries: 3, tasks: 1 }), [
    "3 lançamento(s) de horas",
    "1 tarefa(s) como responsável",
  ]);
});

test("normalizeEmail", () => {
  assert.equal(normalizeEmail("  Fulano@L2Techs.com "), "fulano@l2techs.com");
  assert.equal(normalizeEmail("sem-arroba"), null);
  assert.equal(normalizeEmail("a@b"), null);
});
