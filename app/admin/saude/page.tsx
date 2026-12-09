import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/authz";
import { formatBytes } from "@/lib/files";
import { storeUsedBytes } from "@/lib/server/files";
import { PageHeader, Stat, StatusPill, Table, Td, stamp } from "@/components/admin/admin-ui";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Limite do Vercel Blob no plano gratuito (ver lib/server/files.ts). */
const STORE_LIMIT_BYTES = 1024 * 1024 * 1024;

const ENV_CHECKS: [string, string][] = [
  ["DATABASE_URL", "Banco de dados"],
  ["CRON_SECRET", "Proteção das rotinas agendadas"],
  ["RESPONDENT_SALT", "Pseudonimização da Camada 2"],
  ["BLOB_READ_WRITE_TOKEN", "Armazenamento de arquivos"],
  ["APS_CLIENT_ID", "Integração ACC (cliente)"],
  ["APS_CLIENT_SECRET", "Integração ACC (segredo)"],
  ["ACC_TOKEN_KEY", "Cifra dos tokens do ACC"],
  ["NEON_API_KEY", "Backup (Neon)"],
  ["NEON_PROJECT_ID", "Backup (Neon)"],
];

const ACC_TONE: Record<string, "ok" | "warn" | "bad" | "neutral"> = {
  OK: "ok",
  NEVER_RUN: "neutral",
  RUNNING: "neutral",
  FAILED: "bad",
  REAUTH_REQUIRED: "bad",
};

interface MigrationRow {
  migration_name: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
  started_at: Date;
}

/** Só leitura: versão, banco, armazenamento, integrações e rotinas. Nenhum dado de negócio. */
export default async function AdminHealthPage() {
  await requirePlatformAdmin();
  const now = new Date();

  const [migrations, dbSize, stored, acc, lastDri] = await Promise.all([
    prisma.$queryRaw<MigrationRow[]>`
      SELECT migration_name, finished_at, rolled_back_at, started_at
      FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 8`.catch(() => [] as MigrationRow[]),
    prisma.$queryRaw<{ size: bigint }[]>`SELECT pg_database_size(current_database()) AS size`
      .then((r) => Number(r[0]?.size ?? 0))
      .catch(() => 0),
    storeUsedBytes(),
    prisma.accConnection.findMany({
      select: {
        id: true,
        hubName: true,
        lastSyncStatus: true,
        lastSyncAt: true,
        lastSyncError: true,
        refreshTokenExpiresAt: true,
        organization: { select: { name: true } },
      },
      orderBy: { organization: { name: "asc" } },
    }),
    prisma.dRIScore.aggregate({ _max: { calculatedAt: true } }),
  ]);

  const failedMigrations = migrations.filter((m) => !m.finished_at && !m.rolled_back_at);
  const storePct = Math.round((stored / STORE_LIMIT_BYTES) * 100);
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  const driAge = lastDri._max.calculatedAt
    ? (now.getTime() - lastDri._max.calculatedAt.getTime()) / 3_600_000
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Saúde do sistema"
        description="Somente leitura. Mostra versão, banco, armazenamento, integrações e rotinas — nunca conteúdo dos workspaces."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Versão"
          value={sha ? sha.slice(0, 7) : "local"}
          hint={process.env.VERCEL_ENV ?? process.env.NODE_ENV}
        />
        <Stat label="Banco" value={formatBytes(dbSize)} hint="tamanho total" />
        <Stat label="Arquivos" value={formatBytes(stored)} hint={`${storePct}% de ${formatBytes(STORE_LIMIT_BYTES)}`} />
        <Stat
          label="Último DRI"
          value={driAge == null ? "—" : `${Math.round(driAge)} h`}
          hint={stamp(lastDri._max.calculatedAt)}
        />
      </div>

      {process.env.VERCEL_GIT_COMMIT_MESSAGE ? (
        <p className="text-sm text-ink-soft">
          Último deploy: <span className="text-ink">{process.env.VERCEL_GIT_COMMIT_MESSAGE.split("\n")[0]}</span>
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle hint="mais recentes">Migrações do banco</SectionTitle>
          {failedMigrations.length ? (
            <p className="mb-2 rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">
              {failedMigrations.length} migração(ões) iniciada(s) e não concluída(s). Rode `npx prisma migrate status`.
            </p>
          ) : null}
          <ul className="space-y-1 text-sm">
            {migrations.map((m) => (
              <li key={m.migration_name} className="flex items-center justify-between gap-3">
                <span className="truncate font-mono text-xs">{m.migration_name}</span>
                {m.finished_at ? (
                  <span className="shrink-0 text-xs text-ink-faint">{stamp(m.finished_at)}</span>
                ) : m.rolled_back_at ? (
                  <StatusPill tone="neutral">revertida</StatusPill>
                ) : (
                  <StatusPill tone="bad">falhou</StatusPill>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <SectionTitle hint="só se estão definidas — nunca o valor">Configuração</SectionTitle>
          <ul className="space-y-1 text-sm">
            {ENV_CHECKS.map(([key, label]) => (
              <li key={key} className="flex items-center justify-between gap-3">
                <span>
                  {label} <span className="font-mono text-xs text-ink-faint">{key}</span>
                </span>
                {process.env[key] ? <StatusPill tone="ok">definida</StatusPill> : <StatusPill tone="warn">ausente</StatusPill>}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div>
        <SectionTitle>Conexões com o ACC</SectionTitle>
        {acc.length === 0 ? (
          <p className="text-sm text-ink-soft">Nenhum workspace conectado ao ACC.</p>
        ) : (
          <Table head={["Workspace", "Hub", "Situação", "Última sincronização", "Autorização vence", "Último erro"]}>
            {acc.map((c) => {
              const daysLeft = (c.refreshTokenExpiresAt.getTime() - now.getTime()) / 86_400_000;
              return (
                <tr key={c.id}>
                  <Td>{c.organization.name}</Td>
                  <Td className="text-xs">{c.hubName ?? "—"}</Td>
                  <Td>
                    <StatusPill tone={ACC_TONE[c.lastSyncStatus] ?? "neutral"}>{c.lastSyncStatus}</StatusPill>
                  </Td>
                  <Td className="whitespace-nowrap text-xs">{stamp(c.lastSyncAt)}</Td>
                  <Td className="whitespace-nowrap text-xs">
                    {daysLeft < 3 ? (
                      <StatusPill tone={daysLeft < 0 ? "bad" : "warn"}>{stamp(c.refreshTokenExpiresAt)}</StatusPill>
                    ) : (
                      stamp(c.refreshTokenExpiresAt)
                    )}
                  </Td>
                  <Td className="max-w-xs truncate text-xs text-ink-soft" >
                    {c.lastSyncError ? c.lastSyncError.slice(0, 160) : "—"}
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </div>
    </div>
  );
}
