/**
 * Ciclo de vida do documento de ponta a ponta, com as server actions reais e
 * Postgres real (fluxo de 12/12, claude/fluxo-documental-regras.md):
 *
 * A (autorrevisão P1 → verificação P2, com reprovação e PDF novo → cliente
 * comenta) → B (pendência do cliente respondida, reconferida pelo cliente) →
 * aprovação → sugestão R00.
 *
 * Roda junto com o isolamento: npm run test:isolation.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { LEGAL_VERSION } from "../../lib/legal.ts";
import { PrismaPg } from "@prisma/adapter-pg";
// @ts-ignore — gerado por scripts/test-db-prepare.mjs
import { PrismaClient } from "../.prisma-client/client/index.js";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL não definida — rode via npm run test:isolation.");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }), errorFormat: "minimal" });
(globalThis as any).prisma = prisma;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const tokens = new Map<string, string>();

async function makeUser(orgId: string, name: string, role: string) {
  const u = await prisma.user.create({
    data: {
      name,
      email: `${name.toLowerCase().replace(/\W+/g, ".")}.${randomBytes(3).toString("hex")}@ciclo.test`,
      passwordHash: "x",
      role,
      organizationId: orgId,
      legalAcceptedVersion: LEGAL_VERSION,
    },
  });
  const token = randomBytes(24).toString("base64url");
  await prisma.session.create({
    data: { userId: u.id, organizationId: orgId, tokenHash: sha(token), expiresAt: new Date(Date.now() + 86_400_000) },
  });
  tokens.set(u.id, token);
  return u;
}

function as(user: { id: string }) {
  const jar: Map<string, string> = ((globalThis as any).__TEST_COOKIES__ = new Map());
  jar.set("dp_session", tokens.get(user.id)!);
}

function fd(values: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (Array.isArray(v)) for (const x of v) f.append(k, x);
    else f.set(k, v);
  }
  return f;
}

let org: any, admin: any, p1: any, p2: any, client: any, project: any, pack: any;
let docs: typeof import("../../app/actions/documents.ts");
let cycle: typeof import("../../app/actions/internal-review.ts");
let marks: typeof import("../../app/actions/markups.ts");
let types: typeof import("../../app/actions/issue-types.ts");

before(async () => {
  org = await prisma.organization.create({ data: { name: `Org ciclo de vida ${randomBytes(3).toString("hex")}` } });
  admin = await makeUser(org.id, "Gerente", "ADMIN");
  p1 = await makeUser(org.id, "Projetista Um", "SPECIALIST");
  p2 = await makeUser(org.id, "Verificador Dois", "SPECIALIST");
  client = await prisma.client.create({ data: { organizationId: org.id, name: "Cliente Ciclo" } });
  project = await prisma.project.create({
    data: { organizationId: org.id, name: "Projeto ciclo", clientId: client.id, managerId: admin.id },
  });
  await prisma.projectMember.createMany({ data: [p1, p2].map((u) => ({ projectId: project.id, userId: u.id })) });
  const marco = await prisma.milestone.create({ data: { projectId: project.id, name: "Marco 1" } });
  pack = await prisma.milestone.create({
    data: { projectId: project.id, name: "Pacote 1", type: "Pacote de revisão", parentId: marco.id },
  });
  await prisma.analysisCode.createMany({
    data: [
      { organizationId: org.id, tag: "COM", name: "Comentado", effect: "COMMENTS", sortOrder: 1 },
      { organizationId: org.id, tag: "APR", name: "Aprovado", effect: "APPROVES", sortOrder: 2 },
    ],
  });
  docs = await import("../../app/actions/documents.ts");
  cycle = await import("../../app/actions/internal-review.ts");
  marks = await import("../../app/actions/markups.ts");
  types = await import("../../app/actions/issue-types.ts");
});

after(async () => {
  await prisma.$disconnect();
});

async function attachIssue(revisionId: string, version: number) {
  const f = await prisma.projectFile.create({
    data: {
      organizationId: org.id,
      projectId: project.id,
      title: `PDF v${version}`,
      kind: "PDF da revisão",
      pathname: `projetos/${project.id}/rev-${revisionId}-emissao-v${version}.pdf`,
      fileName: "doc.pdf",
      contentType: "application/pdf",
      sizeBytes: 10,
      sha256: sha(`${revisionId}-${version}`),
      revisionId,
      revisionRole: "ISSUE",
      revisionRound: version,
    },
  });
  await prisma.documentRevision.update({ where: { id: revisionId }, data: { fileVersion: version } });
  return f;
}

const rev = (id: string) => prisma.documentRevision.findUnique({ where: { id } });
const mk = (id: string) => prisma.documentMarkup.findUnique({ where: { id } });

async function mark(revisionId: string, comment: string) {
  const r = await marks.createMarkup(
    fd({ revisionId, kind: "RECT", color: "RED", page: "1", comment, geometry: JSON.stringify({ points: [[10, 10], [90, 90]] }) }),
  );
  assert.equal(r.error, undefined, r.error);
  return r.id!;
}

test("ciclo de vida completo: A com ciclo interno → comentada → B → aprovada → R00", async () => {
  // Cadastro: tipos de emissão do cliente e checklist.
  as(admin);
  assert.deepEqual(await types.seedIssueTypes({}, fd({ clientId: client.id })), { ok: true });
  const ifa = await prisma.issueType.findUniqueOrThrow({ where: { clientId_code: { clientId: client.id, code: "IFA" } } });
  assert.deepEqual(await cycle.saveChecklistTemplate({}, fd({ documentType: "", items: "Carimbo conferido\nCotas" })), { ok: true });

  // Documento novo nasce na A, com ciclo interno.
  const created = await docs.createDocument({}, fd({ projectId: project.id, name: "Planta baixa", number: "DES-001", responsibleId: p1.id }));
  assert.equal(created.error, undefined, created.error);
  const doc = await prisma.document.findFirstOrThrow({ where: { projectId: project.id }, include: { revisions: true } });
  const A = doc.revisions[0];
  assert.equal(A.name, "A");
  assert.equal(A.internalReview, true);

  // Sem verificação, não vai ao cliente.
  as(p1);
  assert.match((await docs.submitRevision({}, fd({ revisionId: A.id, packageId: pack.id }))).error ?? "", /autorrevisão e a verificação/);

  // Autorrevisão exige o PDF.
  assert.match((await cycle.startSelfReview({}, fd({ revisionId: A.id }))).error ?? "", /Anexe o PDF/);
  await attachIssue(A.id, 0);
  assert.deepEqual(await cycle.startSelfReview({}, fd({ revisionId: A.id })), { ok: true });
  assert.equal((await rev(A.id))!.internalStage, "SELF_REVIEW");

  // P1 marca a própria correção (origem autorrevisão): trava o envio até encerrar.
  const self = await mark(A.id, "Corrigir carimbo");
  assert.equal((await mk(self))!.origin, "SELF_REVIEW");
  const send = (o: Record<string, string | string[]> = {}) =>
    cycle.sendToVerification({}, fd({ revisionId: A.id, checklist: ["0", "1"], confirm: "on", verifierId: p2.id, ...o }));
  assert.match((await send()).error ?? "", /1 pendência/);
  assert.deepEqual(await marks.answerMarkup(fd({ markupId: self, answer: "IMPLEMENTED" })), { ok: true });
  assert.match((await send()).error ?? "", /1 pendência/); // respondida ainda não é encerrada
  assert.deepEqual(await marks.recheckMarkup(fd({ markupId: self, verdict: "CLOSE" })), { ok: true });

  // Checklist, confirmação e verificador ≠ P1.
  assert.match((await send({ checklist: ["0"] })).error ?? "", /checklist/);
  assert.match((await send({ confirm: "" })).error ?? "", /Confirme/);
  assert.match((await send({ verifierId: p1.id })).error ?? "", /outra pessoa/);
  assert.deepEqual(await send(), { ok: true });
  let a = (await rev(A.id))!;
  assert.equal(a.internalStage, "VERIFICATION");
  assert.equal(a.verifierId, p2.id);
  assert.equal(a.internalRound, 1);

  // P1 não dá o parecer do revisor nem marca na verificação.
  assert.match((await cycle.giveVerifierOpinion({}, fd({ revisionId: A.id, decision: "APPROVE" }))).error ?? "", /verificador designado/);

  // P2 marca, não consegue aprovar com pendência, reprova.
  as(p2);
  const ver = await mark(A.id, "Cota faltando no eixo 3");
  assert.equal((await mk(ver))!.origin, "VERIFICATION");
  assert.match((await cycle.giveVerifierOpinion({}, fd({ revisionId: A.id, decision: "APPROVE" }))).error ?? "", /1 pendência/);
  assert.match((await cycle.giveVerifierOpinion({}, fd({ revisionId: A.id, decision: "REJECT" }))).error ?? "", /motivo/);
  assert.deepEqual(await cycle.giveVerifierOpinion({}, fd({ revisionId: A.id, decision: "REJECT", comment: "Ver cota" })), { ok: true });
  assert.equal((await rev(A.id))!.internalStage, "SELF_REVIEW");

  // P1 responde; reenviar o mesmo PDF é recusado; com a versão nova, segue.
  as(p1);
  assert.deepEqual(await marks.answerMarkup(fd({ markupId: ver, answer: "IMPLEMENTED", reply: "Cotado" })), { ok: true });
  assert.match((await send()).error ?? "", /PDF corrigido/);
  await attachIssue(A.id, 1);
  assert.deepEqual(await send(), { ok: true });
  assert.equal((await mk(ver))!.status, "AWAITING_RECHECK");
  assert.equal((await rev(A.id))!.internalRound, 2);

  // P2 confere e aprova: pronta para o cliente.
  as(p2);
  assert.deepEqual(await marks.recheckMarkup(fd({ markupId: ver, verdict: "CLOSE" })), { ok: true });
  assert.deepEqual(await cycle.giveVerifierOpinion({}, fd({ revisionId: A.id, decision: "APPROVE" })), { ok: true });
  a = (await rev(A.id))!;
  assert.equal(a.internalStage, "VERIFIED");
  assert.ok(a.verifiedFileId);

  // Envio ao cliente exige o tipo de emissão do cliente.
  as(p1);
  assert.match((await docs.submitRevision({}, fd({ revisionId: A.id, packageId: pack.id }))).error ?? "", /tipo de emissão/);
  assert.deepEqual(await docs.submitRevision({}, fd({ revisionId: A.id, packageId: pack.id, issueTypeId: ifa.id })), { ok: true });
  a = (await rev(A.id))!;
  assert.equal(a.status, "IN_REVIEW");
  assert.equal(a.issueTypeCode, "IFA");

  // Cliente (registrado pelo gerente) marca e comenta.
  as(admin);
  const cli = await mark(A.id, "Incluir legenda");
  assert.equal((await mk(cli))!.origin, "CLIENT");
  const com = await prisma.analysisCode.findFirstOrThrow({ where: { organizationId: org.id, tag: "COM" } });
  assert.deepEqual(await docs.recordAnalysis({}, fd({ revisionId: A.id, analysisCodeId: com.id })), { ok: true });

  // Revisão seguinte: B (antes da 1ª aprovação, letra).
  assert.deepEqual(await docs.createRevision({}, fd({ documentId: doc.id })), { ok: true });
  const B = await prisma.documentRevision.findFirstOrThrow({ where: { documentId: doc.id, name: "B" } });
  assert.equal(B.internalReview, true);

  // Pendência do cliente aberta trava a B; respondida, libera.
  as(p1);
  await attachIssue(B.id, 0);
  assert.deepEqual(await cycle.startSelfReview({}, fd({ revisionId: B.id })), { ok: true });
  const sendB = () =>
    cycle.sendToVerification({}, fd({ revisionId: B.id, checklist: ["0", "1"], confirm: "on", verifierId: p2.id }));
  assert.match((await sendB()).error ?? "", /1 pendência/);
  assert.deepEqual(await marks.answerMarkup(fd({ markupId: cli, answer: "IMPLEMENTED" })), { ok: true });
  assert.deepEqual(await sendB(), { ok: true });
  as(p2);
  assert.deepEqual(await cycle.giveVerifierOpinion({}, fd({ revisionId: B.id, decision: "APPROVE" })), { ok: true });
  as(p1);
  assert.deepEqual(await docs.submitRevision({}, fd({ revisionId: B.id, packageId: pack.id, issueTypeId: ifa.id })), { ok: true });
  // A pendência do cliente volta ao cliente para reconferir.
  assert.equal((await mk(cli))!.status, "AWAITING_RECHECK");

  // O verificador não reconfere pendência do cliente; o gerente (pelo cliente) sim.
  as(p2);
  assert.ok((await marks.recheckMarkup(fd({ markupId: cli, verdict: "CLOSE" }))).error);
  as(admin);
  assert.deepEqual(await marks.recheckMarkup(fd({ markupId: cli, verdict: "CLOSE" })), { ok: true });
  const apr = await prisma.analysisCode.findFirstOrThrow({ where: { organizationId: org.id, tag: "APR" } });
  assert.deepEqual(await docs.recordAnalysis({}, fd({ revisionId: B.id, analysisCodeId: apr.id })), { ok: true });

  // 1ª aprovação: a próxima é a R00, emissão final direta (sem ciclo interno).
  assert.deepEqual(await docs.createRevision({}, fd({ documentId: doc.id })), { ok: true });
  const R00 = await prisma.documentRevision.findFirstOrThrow({ where: { documentId: doc.id, name: "R00" } });
  assert.equal(R00.directIssue, true);
  assert.equal(R00.internalReview, false);
  assert.equal((await rev(B.id))!.status, "SUPERSEDED");

  // Não vai para análise: é entregue, com PDF + original e o tipo do cliente.
  as(p1);
  assert.match((await docs.submitRevision({}, fd({ revisionId: R00.id, packageId: pack.id }))).error ?? "", /Entregar ao cliente/);
  const ifc = await prisma.issueType.findUniqueOrThrow({ where: { clientId_code: { clientId: client.id, code: "IFC" } } });
  assert.match((await docs.deliverRevision({}, fd({ revisionId: R00.id, issueTypeId: ifc.id }))).error ?? "", /PDF/);
  await attachIssue(R00.id, 0);
  assert.match((await docs.deliverRevision({}, fd({ revisionId: R00.id, issueTypeId: ifc.id }))).error ?? "", /original/);
  await prisma.projectFile.create({
    data: {
      organizationId: org.id, projectId: project.id, title: "DES-001 R00 — original", kind: "Arquivo original",
      pathname: `projetos/${project.id}/rev-${R00.id}-original-des.dwg`, fileName: "des.dwg",
      contentType: "application/octet-stream", sizeBytes: 10, sha256: sha("dwg"),
      revisionId: R00.id, revisionRole: "ORIGINAL", revisionRound: 0,
    },
  });
  assert.deepEqual(await docs.deliverRevision({}, fd({ revisionId: R00.id, issueTypeId: ifc.id })), { ok: true });
  const r00 = (await rev(R00.id))!;
  assert.equal(r00.status, "APPROVED");
  assert.equal(r00.issueTypeCode, "IFC");

  // Reabertura pelo cliente: exige motivo; R01 volta ao ciclo completo.
  as(admin);
  assert.match((await docs.createRevision({}, fd({ documentId: doc.id }))).error ?? "", /motivo da reabertura/);
  assert.deepEqual(await docs.createRevision({}, fd({ documentId: doc.id, reason: "Cliente achou erro na cota" })), { ok: true });
  const R01 = await prisma.documentRevision.findFirstOrThrow({ where: { documentId: doc.id, name: "R01" } });
  assert.equal(R01.directIssue, false);
  assert.equal(R01.internalReview, true);
  const reopened = await prisma.documentTransition.findFirstOrThrow({ where: { revisionId: R01.id } });
  assert.equal(reopened.action, "REOPENED");
  assert.match(reopened.comment ?? "", /Cliente achou erro/);

  // Histórico do ciclo interno registrado.
  const actions = (await prisma.documentTransition.findMany({ where: { revisionId: A.id }, orderBy: { createdAt: "asc" } })).map(
    (t: { action: string }) => t.action,
  );
  for (const x of ["SELF_REVIEW_STARTED", "SENT_TO_VERIFICATION", "VERIFICATION_REJECTED", "VERIFICATION_APPROVED", "SUBMITTED", "COMMENTED"]) {
    assert.ok(actions.includes(x), `falta ${x} em ${actions.join(",")}`);
  }
});

test("projeto com o ciclo desligado: revisão vai direto ao cliente", async () => {
  as(admin);
  const solo = await prisma.project.create({
    data: { organizationId: org.id, name: "Projeto solo", managerId: admin.id, internalReview: false },
  });
  await prisma.projectMember.create({ data: { projectId: solo.id, userId: p1.id } });
  const mc = await prisma.milestone.create({ data: { projectId: solo.id, name: "Marco solo" } });
  const pk = await prisma.milestone.create({
    data: { projectId: solo.id, name: "Pacote solo", type: "Pacote de revisão", parentId: mc.id },
  });
  await docs.createDocument({}, fd({ projectId: solo.id, name: "Memorial", clientNumber: "CLI-MC-001", responsibleId: p1.id }));
  const r = await prisma.documentRevision.findFirstOrThrow({ where: { document: { projectId: solo.id } } });
  assert.equal(r.internalReview, false);
  as(p1);
  assert.deepEqual(await docs.submitRevision({}, fd({ revisionId: r.id, packageId: pk.id })), { ok: true });
});

test("cancelamento exige motivo; reativar exige motivo", async () => {
  as(admin);
  const can = await prisma.analysisCode.create({
    data: { organizationId: org.id, tag: "CLD", name: "Cancelado", effect: "CANCELS", sortOrder: 3 },
  });
  const solo = await prisma.project.create({
    data: { organizationId: org.id, name: "Projeto cancelamento", managerId: admin.id, internalReview: false },
  });
  const mc = await prisma.milestone.create({ data: { projectId: solo.id, name: "Marco c" } });
  const pk = await prisma.milestone.create({ data: { projectId: solo.id, name: "Pacote c", type: "Pacote de revisão", parentId: mc.id } });
  await docs.createDocument({}, fd({ projectId: solo.id, name: "Lista", number: "PRJ-LD-001" }));
  const d = await prisma.document.findFirstOrThrow({ where: { projectId: solo.id } });
  const r = await prisma.documentRevision.findFirstOrThrow({ where: { documentId: d.id } });
  assert.deepEqual(await docs.submitRevision({}, fd({ revisionId: r.id, packageId: pk.id })), { ok: true });
  assert.match((await docs.recordAnalysis({}, fd({ revisionId: r.id, analysisCodeId: can.id }))).error ?? "", /motivo do cancelamento/);
  assert.deepEqual(await docs.recordAnalysis({}, fd({ revisionId: r.id, analysisCodeId: can.id, comment: "Escopo retirado" })), { ok: true });
  assert.match((await docs.createRevision({}, fd({ documentId: d.id }))).error ?? "", /reativação/);
  assert.deepEqual(await docs.createRevision({}, fd({ documentId: d.id, reason: "Escopo voltou" })), { ok: true });
  assert.ok(await prisma.documentRevision.findFirst({ where: { documentId: d.id, name: "B" } }));
});
