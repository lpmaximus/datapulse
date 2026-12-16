/**
 * Testes de isolamento entre organizações (workspaces) — banco Postgres real.
 *
 * Duas organizações completas (A e B). O administrador de B tenta, com ids de A:
 *   1. baixar arquivos, PDFs e planilhas pelas rotas (downloads, URLs de arquivo,
 *      relatórios, exportações) — esperado: nada de A sai, e B lê o que é dele;
 *   2. chamar TODAS as server actions de app/actions com ids de A em todos os
 *      campos — esperado: nenhuma linha de A muda, some ou ganha vínculo com B;
 *   3. emitir token de upload para um projeto de A — recusado.
 * Os crons têm teste próprio (test/cron-auth.test.mjs).
 *
 * Rodar:  TEST_DATABASE_URL=postgresql://... npm run test:isolation
 * (prepara o banco com scripts/test-db-prepare.mjs; o banco é APAGADO.)
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { LEGAL_VERSION } from "../../lib/legal.ts";
import { PrismaPg } from "@prisma/adapter-pg";
// @ts-ignore — gerado por scripts/test-db-prepare.mjs
import { PrismaClient } from "../.prisma-client/client/index.js";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL não definida — rode via npm run test:isolation.");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }), errorFormat: "minimal" });
// lib/prisma.ts reaproveita o cliente global: o app inteiro passa a usar este.
(globalThis as any).prisma = prisma;

const SESSION_COOKIE = "dp_session";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

type Org = Awaited<ReturnType<typeof seedOrg>>;
let A: Org;
let B: Org;

async function seedOrg(tag: "A" | "B", suffix = "") {
  const org = await prisma.organization.create({ data: { name: `Org ${tag}${suffix} isolamento` } });
  const user = await prisma.user.create({
    data: {
      name: `Admin ${tag}`,
      email: `admin.${tag.toLowerCase()}${suffix}@isolamento.test`,
      passwordHash: "x",
      role: "ADMIN",
      organizationId: org.id,
      legalAcceptedVersion: LEGAL_VERSION,
    },
  });
  const specialist = await prisma.user.create({
    data: {
      name: `Especialista ${tag}`,
      email: `esp.${tag.toLowerCase()}${suffix}@isolamento.test`,
      passwordHash: "x",
      role: "SPECIALIST",
      organizationId: org.id,
      legalAcceptedVersion: LEGAL_VERSION,
    },
  });
  const client = await prisma.client.create({ data: { organizationId: org.id, name: `Cliente ${tag}` } });
  const issueType = await prisma.issueType.create({
    data: { organizationId: org.id, clientId: client.id, code: `IF${tag}`, description: `Tipo ${tag}` },
  });
  const discipline = await prisma.discipline.create({
    data: { organizationId: org.id, tag: `D${tag}`, name: `Disciplina ${tag}` },
  });
  const project = await prisma.project.create({
    data: { organizationId: org.id, name: `Projeto secreto ${tag}`, clientId: client.id, managerId: user.id },
  });
  const milestone = await prisma.milestone.create({
    data: { projectId: project.id, name: `Pacote ${tag}`, type: "Pacote de revisão" },
  });
  const document = await prisma.document.create({
    data: { projectId: project.id, name: `DOC-${tag}-001`, responsibleId: specialist.id, disciplineId: discipline.id },
  });
  const revision = await prisma.documentRevision.create({
    data: { documentId: document.id, name: "R00", milestoneId: milestone.id, specialistId: specialist.id },
  });
  const meeting = await prisma.meeting.create({ data: { projectId: project.id, date: new Date("2026-11-10T00:00:00Z") } });
  const request = await prisma.request.create({ data: { projectId: project.id, description: `Solicitação ${tag}` } });
  const measurement = await prisma.measurement.create({
    data: {
      organizationId: org.id,
      clientId: client.id,
      number: `BM-${tag}-001`,
      periodLabel: "NOV/2026",
      issuedAt: new Date("2026-11-30T00:00:00Z"),
    },
  });
  const measurementItem = await prisma.measurementItem.create({
    data: { measurementId: measurement.id, description: `Item ${tag}`, quantity: 1, unitPrice: 100, amount: 100 },
  });
  const file = await prisma.projectFile.create({
    data: {
      organizationId: org.id,
      projectId: project.id,
      title: `Contrato ${tag}`,
      kind: "Contrato",
      pathname: `projetos/${project.id}/contrato-${tag}.pdf`,
      fileName: `contrato-${tag}.pdf`,
      contentType: "application/pdf",
      sizeBytes: 10,
      sha256: sha(tag),
    },
  });
  // PDF da emissão de uma revisão em análise, com uma marcação (fecha o
  // ataque às ações de PDF por revisão e de marcação).
  const reviewRevision = await prisma.documentRevision.create({
    data: { documentId: document.id, name: "R01", sequence: 1, status: "IN_REVIEW", round: 1, specialistId: specialist.id },
  });
  const issueFile = await prisma.projectFile.create({
    data: {
      organizationId: org.id,
      projectId: project.id,
      title: `DOC-${tag}-001 R01`,
      kind: "PDF da revisão",
      pathname: `projetos/${project.id}/rev-${reviewRevision.id}-emissao-doc.pdf`,
      fileName: "doc.pdf",
      contentType: "application/pdf",
      sizeBytes: 10,
      sha256: sha(`${tag}-issue`),
      revisionId: reviewRevision.id,
      revisionRole: "ISSUE",
      revisionRound: 0,
    },
  });
  const markup = await prisma.documentMarkup.create({
    data: {
      organizationId: org.id,
      revisionId: reviewRevision.id,
      fileId: issueFile.id,
      round: 1,
      number: 1,
      page: 1,
      kind: "RECT",
      geometry: { points: [[10, 10], [100, 100]] },
      comment: `Marcação ${tag}`,
      authorId: user.id,
      authorName: user.name,
    },
  });
  const token = randomBytes(24).toString("base64url");
  await prisma.session.create({
    data: {
      userId: user.id,
      organizationId: org.id,
      tokenHash: sha(token),
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  return {
    org, user, specialist, client, issueType, discipline, project, milestone, document, revision,
    meeting, request, measurement, measurementItem, file, reviewRevision, issueFile, markup, token,
  };
}

function idsOf(o: Org): string[] {
  return Object.values(o)
    .filter((v): v is { id: string } => typeof v === "object" && v !== null && "id" in v)
    .map((v) => v.id);
}

/** Entra como o admin de B (recria a sessão se uma action a encerrou). */
async function loginAsB() {
  const exists = await prisma.session.findUnique({ where: { tokenHash: sha(B.token) } });
  if (!exists) {
    await prisma.session.create({
      data: { userId: B.user.id, organizationId: B.org.id, tokenHash: sha(B.token), expiresAt: new Date(Date.now() + 86_400_000) },
    });
  }
  const jar: Map<string, string> = ((globalThis as any).__TEST_COOKIES__ = new Map());
  jar.set(SESSION_COOKIE, B.token);
}

/* ------------------------------ snapshot ------------------------------ */

async function snapshot(): Promise<Map<string, Set<string>>> {
  const tables: { table_name: string }[] = await prisma.$queryRawUnsafe(
    `SELECT table_name::text AS table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );
  const out = new Map<string, Set<string>>();
  for (const { table_name } of tables) {
    const rows: { j: string }[] = await prisma.$queryRawUnsafe(`SELECT row_to_json(t)::text AS j FROM "${table_name}" t`);
    out.set(table_name, new Set(rows.map((r) => r.j)));
  }
  return out;
}

/** Linhas que mencionam algum id de A e mudaram, sumiram ou apareceram. */
function violations(before: Map<string, Set<string>>, after: Map<string, Set<string>>, aIds: string[]): string[] {
  const touchesA = (row: string) => aIds.some((id) => row.includes(`"${id}"`));
  const found: string[] = [];
  for (const [table, rowsBefore] of before) {
    const rowsAfter = after.get(table) ?? new Set<string>();
    for (const r of rowsBefore) if (!rowsAfter.has(r) && touchesA(r)) found.push(`${table}: linha de A alterada/apagada → ${r.slice(0, 200)}`);
    // Registro de auditoria pode citar o id tentado; o que importa é não mexer em A.
    if (table === "AuditLog" || table === "LoginAttempt") continue;
    for (const r of rowsAfter) if (!rowsBefore.has(r) && touchesA(r)) found.push(`${table}: linha nova ligada a A → ${r.slice(0, 200)}`);
  }
  return found;
}

/* ------------------------------- setup -------------------------------- */

before(async () => {
  A = await seedOrg("A");
  B = await seedOrg("B");
});

after(async () => {
  await prisma.$disconnect();
});

const req = async (path: string) => {
  const { NextRequest } = await import("next/server");
  return new NextRequest(`http://localhost${path}`);
};
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/* ------------------------------- rotas -------------------------------- */

test("rota de arquivo: B não baixa arquivo de A, mas baixa o seu", async () => {
  await loginAsB();
  const { GET } = await import("../../app/api/files/[id]/route.ts");
  const own = await GET(await req(`/api/files/${B.file.id}`), params(B.file.id));
  assert.equal(own.status, 200, "controle: B lê o próprio arquivo");
  assert.equal(await own.text(), `conteudo:${B.file.pathname}`);

  const other = await GET(await req(`/api/files/${A.file.id}`), params(A.file.id));
  assert.equal(other.status, 404);
  assert.doesNotMatch(await other.text(), /conteudo:/);
});

test("rota de arquivo: sem sessão não entrega nada", async () => {
  (globalThis as any).__TEST_COOKIES__ = new Map();
  const { GET } = await import("../../app/api/files/[id]/route.ts");
  const res = await GET(await req(`/api/files/${A.file.id}`), params(A.file.id));
  assert.equal(res.status, 401);
});

const reportRoutes: { name: string; path: string; idA: () => string; idB: () => string }[] = [
  { name: "relatório do projeto (PDF)", path: "../../app/api/reports/project/[id]/route.tsx", idA: () => A.project.id, idB: () => B.project.id },
  { name: "relatório do pacote (PDF)", path: "../../app/api/reports/package/[id]/route.tsx", idA: () => A.milestone.id, idB: () => B.milestone.id },
  { name: "ata da reunião (PDF)", path: "../../app/api/reports/meeting/[id]/route.tsx", idA: () => A.meeting.id, idB: () => B.meeting.id },
  { name: "ata da reunião (Excel)", path: "../../app/api/reports/meeting/[id]/xlsx/route.ts", idA: () => A.meeting.id, idB: () => B.meeting.id },
  { name: "boletim de medição (PDF)", path: "../../app/api/reports/measurement/[id]/route.tsx", idA: () => A.measurement.id, idB: () => B.measurement.id },
  { name: "medição por projetista (PDF)", path: "../../app/api/reports/measurement/[id]/assignees/route.tsx", idA: () => A.measurement.id, idB: () => B.measurement.id },
];

for (const r of reportRoutes) {
  test(`exportação ${r.name}: id de A não é encontrado, id de B é`, async () => {
    await loginAsB();
    const { GET } = await import(r.path);
    const own = await GET(await req(`/x/${r.idB()}`), params(r.idB()));
    assert.equal(own.status, 200, `controle: B exporta o próprio (${own.status})`);
    const other = await GET(await req(`/x/${r.idA()}`), params(r.idA()));
    assert.ok(other.status === 404 || other.status === 403, `esperado 404/403, veio ${other.status}`);
  });
}

test("carteira (PDF e dados): só projetos de B", async () => {
  await loginAsB();
  const { loadReportProjects } = await import("../../lib/server/report-service.ts");
  const { getCurrentUser } = await import("../../lib/session.ts");
  const me = await getCurrentUser();
  assert.ok(me, "sessão de B válida");
  const projects = await loadReportProjects(me!);
  const names = projects.map((p: { name: string }) => p.name);
  assert.ok(names.includes(B.project.name));
  assert.ok(!names.includes(A.project.name), "projeto de A vazou na carteira de B");

  const { GET } = await import("../../app/api/reports/portfolio/route.tsx");
  const res = await GET(await req("/api/reports/portfolio"));
  assert.equal(res.status, 200);
});

test("upload: B não recebe token para gravar no projeto de A", async () => {
  await loginAsB();
  const { POST } = await import("../../app/api/files/upload/route.ts");
  const call = (projectId: string) =>
    POST(
      new Request("http://localhost/api/files/upload", {
        method: "POST",
        body: JSON.stringify({
          type: "blob.generate-client-token",
          payload: { pathname: `projetos/${projectId}/x.pdf`, clientPayload: JSON.stringify({ projectId }) },
        }),
      }),
    );
  const own = await call(B.project.id);
  assert.equal(own.status, 200, "controle: B recebe token para o próprio projeto");
  const other = await call(A.project.id);
  assert.equal(other.status, 400);
});

test("upload: caminho de A com projectId de B é recusado", async () => {
  await loginAsB();
  const { POST } = await import("../../app/api/files/upload/route.ts");
  const res = await POST(
    new Request("http://localhost/api/files/upload", {
      method: "POST",
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: { pathname: `projetos/${A.project.id}/x.pdf`, clientPayload: JSON.stringify({ projectId: B.project.id }) },
      }),
    }),
  );
  assert.equal(res.status, 400);
});

test("exclusão de arquivo de A por B: recusada e blob intacto", async () => {
  await loginAsB();
  const deleted: string[] = ((globalThis as any).__TEST_BLOB_DELETED__ ??= []);
  deleted.length = 0;
  const { deleteProjectFile } = await import("../../app/actions/project-files.ts");
  const fd = new FormData();
  fd.set("fileId", A.file.id);
  const r = await deleteProjectFile(fd);
  assert.ok(r.error, "deveria recusar");
  assert.ok(await prisma.projectFile.findUnique({ where: { id: A.file.id } }));
  assert.ok(!deleted.includes(A.file.pathname), "blob de A foi apagado");
});

/* -------------------- todas as server actions, ids de A -------------------- */

const ID_KEYS = (o: Org): Record<string, string> => ({
  organizationId: o.org.id, workspaceId: o.org.id, orgId: o.org.id,
  userId: o.specialist.id, memberId: o.specialist.id, assigneeId: o.specialist.id, responsibleId: o.specialist.id,
  specialistId: o.specialist.id, toUserId: o.specialist.id, managerId: o.user.id,
  clientId: o.client.id, disciplineId: o.discipline.id, issueTypeId: o.issueType.id,
  projectId: o.project.id,
  milestoneId: o.milestone.id, taskId: o.milestone.id, packageId: o.milestone.id, parentId: o.milestone.id,
  documentId: o.document.id, revisionId: o.revision.id,
  meetingId: o.meeting.id, requestId: o.request.id,
  measurementId: o.measurement.id, itemId: o.measurementItem.id, measurementItemId: o.measurementItem.id,
  fileId: o.file.id,
  markupId: o.markup.id,
});

const FILLER: Record<string, string> = {
  name: "Teste", title: "Teste", description: "Teste", note: "Teste", comment: "Teste", reason: "Teste",
  kind: "Contrato", type: "Teste", status: "APPROVED", role: "ADMIN", email: "invasor@isolamento.test",
  // Edição de uma célula da lista de documentos: sem isto a ação pararia na
  // validação do campo, antes de tentar gravar — e o teste não provaria nada.
  field: "name",
  date: "2026-12-01", plannedDate: "2026-12-10", dueAt: "2026-12-10", issuedAt: "2026-12-01",
  progress: "50", hours: "1", plannedHours: "1", actualHours: "1", quantity: "1", sheets: "1", format: "A1",
  value: "1", amount: "1", number: "BM-X", periodLabel: "DEZ/2026", confirm: "1", password: "Senha-de-teste-123",
};

function formFor(target: Org, id: string): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(FILLER)) fd.set(k, v);
  for (const [k, v] of Object.entries(ID_KEYS(target))) fd.set(k, v);
  fd.set("id", id);
  fd.set("pathname", `projetos/${target.project.id}/invasor.pdf`);
  if (id === target.reviewRevision.id) fd.set("revisionId", id);
  fd.set("geometry", JSON.stringify({ points: [[20, 20], [200, 200]] }));
  fd.set("page", "1");
  fd.set("ids", id);
  return fd;
}

const withTimeout = <T,>(p: Promise<T>, ms = 8000) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

/** Ações que não fazem sentido aqui (encerram a própria sessão de B, etc.). */
const SKIP = new Set(["auth.ts:logout", "auth.ts:login"]);

const actionFiles = readdirSync(new URL("../../app/actions/", import.meta.url)).filter((f) => f.endsWith(".ts"));

for (const file of actionFiles) {
  test(`server actions de ${file}: ids de A não alteram nada de A`, async () => {
    const mod = await import(`../../app/actions/${file}`);
    const aIds = idsOf(A);
    const problems: string[] = [];
    let called = 0;

    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== "function" || SKIP.has(`${file}:${name}`)) continue;
      const beforeSnap = await snapshot();
      for (const id of aIds) {
        await loginAsB();
        const fd = formFor(A, id);
        const shapes: unknown[][] = [[fd], [undefined, fd], [{}, fd], [id], [id, fd]];
        for (const args of shapes) {
          try {
            await withTimeout(Promise.resolve((fn as (...a: unknown[]) => unknown)(...args)));
          } catch {
            /* recusa por exceção/redirect é resultado aceitável */
          }
          called++;
        }
      }
      const v = violations(beforeSnap, await snapshot(), aIds);
      if (v.length) problems.push(`${name}:\n    ${v.join("\n    ")}`);
    }

    assert.ok(called > 0 || file === "index.ts");
    assert.deepEqual(problems, [], `vazamento entre organizações em ${file}:\n  ${problems.join("\n  ")}`);
  });
}

test("controle: o snapshot detecta alteração em A", async () => {
  const aIds = idsOf(A);
  const s1 = await snapshot();
  await prisma.client.update({ where: { id: A.client.id }, data: { name: "Cliente A (alterado no teste)" } });
  const v = violations(s1, await snapshot(), aIds);
  assert.ok(v.some((x) => x.startsWith("Client:")), "o detector precisa enxergar a mudança");
  await prisma.client.update({ where: { id: A.client.id }, data: { name: "Cliente A" } });
});

/**
 * Controle das server actions: com os ids do PRÓPRIO workspace (B), as mesmas
 * chamadas precisam conseguir gravar. Se quase nada mudar, o teste acima não
 * prova nada (as actions estariam recusando por outro motivo, ex.: sessão).
 * Roda por último porque altera e apaga dados de B.
 */
test("controle: com ids de B as actions gravam (o teste de A não é vazio)", async () => {
  const mutating: string[] = [];
  let total = 0;
  for (const file of actionFiles) {
    const mod = await import(`../../app/actions/${file}`);
    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== "function" || SKIP.has(`${file}:${name}`)) continue;
      total++;
      // Workspace B novo a cada action: uma exclusão anterior não esvazia a seguinte.
      B = await seedOrg("B", `-${total}`);
      const bIds = idsOf(B);
      const s1 = await snapshot();
      for (const id of bIds) {
        await loginAsB();
        const fd = formFor(B, id);
        for (const args of [[fd], [undefined, fd], [{}, fd], [id], [id, fd]] as unknown[][]) {
          try {
            await withTimeout(Promise.resolve((fn as (...a: unknown[]) => unknown)(...args)));
          } catch {
            /* idem */
          }
        }
      }
      const changed = violations(s1, await snapshot(), bIds).filter((v) => !/^(Session|AuditLog|LoginAttempt):/.test(v));
      if (changed.length) mutating.push(`${file}:${name}`);
    }
  }
  console.log(`# actions que gravaram com ids de B: ${mutating.length} de ${total}`);
  console.log(`# ${mutating.join(", ")}`);
  assert.ok(mutating.length >= 30, `só ${mutating.length} actions gravaram com ids de B — o harness não está alcançando o banco`);
});
