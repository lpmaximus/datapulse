#!/usr/bin/env node
/**
 * Build do app. Na Vercel, em PRODUÇÃO, aplica as migrações pendentes do
 * Prisma antes de compilar (`prisma migrate deploy`, só aplica o que falta,
 * nunca apaga nem recria). Se a migração falhar, o build falha e a versão
 * anterior continua no ar.
 *
 * Preview e build local NÃO migram: o branch do banco de cada preview é
 * copiado da produção e o DIRECT_URL de Preview ainda aponta para produção.
 */
import { spawnSync } from "node:child_process";
import { guard } from "./migration-guard.mjs";

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const env = process.env.VERCEL_ENV;
if (env === "production") {
  if (!process.env.DIRECT_URL) {
    console.error("DIRECT_URL não definida em produção: sem ela não dá para migrar. Build interrompido.");
    process.exit(1);
  }
  const check = await guard(process.env.DIRECT_URL);
  console.log(`Última migração no banco: ${check.lastApplied || "(nenhuma)"}`);
  if (check.unknown.length) console.log(`No banco mas não no código (ignoradas): ${check.unknown.join(", ")}`);
  if (!check.ok) {
    console.error(`Migração automática recusada:\n- ${check.errors.join("\n- ")}`);
    process.exit(1);
  }
  if (check.pending.length) {
    console.log(`Aplicando ${check.pending.length} migração(ões): ${check.pending.join(", ")}`);
    run("npx", ["prisma", "migrate", "deploy"]);
  } else {
    console.log("Nenhuma migração pendente.");
  }
} else {
  console.log(`Migração automática desligada (VERCEL_ENV=${env ?? "local"}).`);
}

run("npx", ["prisma", "generate"]);
run("npx", ["next", "build"]);
