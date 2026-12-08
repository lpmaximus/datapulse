/**
 * Prepara o banco dos testes de isolamento (npm run test:isolation).
 *
 * 1. Gera um cliente Prisma de teste em test/.prisma-client, com engineType
 *    "client" (compilador em WASM + driver pg): roda sem baixar engine nativo,
 *    no CI e em qualquer máquina.
 * 2. Recria o banco de TEST_DATABASE_URL do zero e aplica todas as migrações
 *    de prisma/migrations, em ordem — o mesmo SQL que vai para produção.
 *
 * NUNCA aponte TEST_DATABASE_URL para produção: o banco é apagado.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error("Defina TEST_DATABASE_URL (ex.: postgresql://postgres:pg@localhost:5432/datapulse_test).");
  process.exit(1);
}
const dbName = new URL(url).pathname.slice(1);
if (!/test/i.test(dbName)) {
  console.error(`Recusado: o nome do banco ("${dbName}") precisa conter "test" — ele será apagado.`);
  process.exit(1);
}
if (/neon\.tech/i.test(url)) {
  console.error("Recusado: TEST_DATABASE_URL aponta para o Neon. Use um Postgres local ou o serviço do CI.");
  process.exit(1);
}

// 1. Cliente de teste
const schema = readFileSync("prisma/schema.prisma", "utf8").replace(
  /generator client \{[^}]*\}/,
  `generator client {
  provider        = "prisma-client-js"
  engineType      = "client"
  output          = "./client"
}`,
);
mkdirSync("test/.prisma-client", { recursive: true });
writeFileSync("test/.prisma-client/schema.prisma", schema);
execFileSync("npx", ["prisma", "generate", "--schema", "test/.prisma-client/schema.prisma"], {
  stdio: ["ignore", "ignore", "inherit"],
  shell: process.platform === "win32",
});

// 2. Banco zerado + migrações
const admin = new URL(url);
admin.pathname = "/postgres";
const root = new pg.Client({ connectionString: admin.toString() });
await root.connect();
await root.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
await root.query(`CREATE DATABASE "${dbName}"`);
await root.end();

const db = new pg.Client({ connectionString: url });
await db.connect();
const dirs = readdirSync("prisma/migrations", { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
for (const d of dirs) {
  const sql = readFileSync(join("prisma/migrations", d, "migration.sql"), "utf8");
  try {
    await db.query(sql);
  } catch (err) {
    console.error(`Migração ${d} falhou: ${err.message}`);
    process.exit(1);
  }
}
await db.end();
console.log(`Banco de teste pronto: ${dirs.length} migrações aplicadas.`);
