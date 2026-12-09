/**
 * Roda uma vez, depois da migração 20261208120000_hash_arquivo_cota_workspace.
 *
 * Uso (precisa de BLOB_READ_WRITE_TOKEN no .env, além do banco):
 *   npx tsx --env-file=.env scripts/backfill-file-hashes.ts            # simulação: só conta
 *   npx tsx --env-file=.env scripts/backfill-file-hashes.ts --aplicar  # calcula e grava
 *
 * Calcula o SHA-256 dos arquivos de projeto registrados antes do hash existir,
 * lendo cada blob. Idempotente: só toca linhas com `sha256` vazio. Blob que não
 * existe mais é listado e deixado como está.
 */
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { get } from "@vercel/blob";

const prisma = new PrismaClient();
const APPLY = process.argv.slice(2).includes("--aplicar");

async function sha256Of(pathname: string): Promise<string | null> {
  const result = await get(pathname, { access: "private" });
  if (!result || !result.stream) return null;
  const hash = createHash("sha256");
  const reader = result.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) hash.update(value);
  }
  return hash.digest("hex");
}

async function main() {
  const files = await prisma.projectFile.findMany({
    where: { sha256: null },
    select: { id: true, pathname: true, fileName: true, organization: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  console.log(`${files.length} arquivo(s) sem hash.`);
  if (!APPLY) {
    for (const f of files) console.log(`  ${f.organization.name} · ${f.fileName}`);
    console.log("\nSimulação: nada gravado. Rode com --aplicar para calcular e gravar.");
    return;
  }

  let done = 0;
  const missing: string[] = [];
  for (const f of files) {
    const sha = await sha256Of(f.pathname).catch(() => null);
    if (!sha) {
      missing.push(`${f.organization.name} · ${f.fileName} (${f.pathname})`);
      continue;
    }
    await prisma.projectFile.updateMany({ where: { id: f.id, sha256: null }, data: { sha256: sha } });
    done++;
  }
  console.log(`${done} hash(es) gravado(s).`);
  if (missing.length) {
    console.log(`\n${missing.length} blob(s) não encontrado(s) — conferir:`);
    for (const m of missing) console.log(`  ${m}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
