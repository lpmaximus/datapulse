/**
 * Conferência antes de `prisma migrate deploy` em produção.
 *
 * Lê a tabela _prisma_migrations e compara com prisma/migrations. Só deixa
 * migrar quando:
 *   - nenhuma migração está marcada como falha (finished_at vazio);
 *   - toda migração pendente é MAIS NOVA que a última aplicada (uma pendente
 *     antiga indica histórico divergente — aplicar às cegas poderia recriar
 *     tabelas que já existem).
 * Caso contrário o build para, e a versão anterior continua no ar.
 */
import { readdirSync } from "node:fs";

/** Função pura (testada): decide a partir dos nomes. */
export function checkMigrations(local, appliedRows) {
  const failed = appliedRows.filter((r) => !r.finished_at && !r.rolled_back_at).map((r) => r.migration_name);
  const applied = new Set(appliedRows.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name));
  const pending = local.filter((m) => !applied.has(m)).sort();
  const lastApplied = [...applied].sort().at(-1) ?? "";
  const outOfOrder = pending.filter((m) => m <= lastApplied);
  const unknown = [...applied].filter((m) => !local.includes(m)).sort();
  const errors = [];
  if (failed.length) errors.push(`migração(ões) com falha no banco: ${failed.join(", ")}`);
  if (outOfOrder.length) errors.push(`pendente(s) mais antiga(s) que a última aplicada (${lastApplied}): ${outOfOrder.join(", ")}`);
  return { ok: errors.length === 0, pending, lastApplied, unknown, errors };
}

export function localMigrations(dir = new URL("../prisma/migrations/", import.meta.url)) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

export async function guard(connectionString) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 30_000 });
  await client.connect();
  try {
    const exists = await client.query("select to_regclass('public._prisma_migrations') as t");
    if (!exists.rows[0].t) throw new Error("_prisma_migrations não existe neste banco — não é o banco esperado.");
    const { rows } = await client.query("select migration_name, finished_at, rolled_back_at from _prisma_migrations");
    return checkMigrations(localMigrations(), rows);
  } finally {
    await client.end();
  }
}
