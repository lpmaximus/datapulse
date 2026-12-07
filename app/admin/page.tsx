import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/authz";
import { getActiveNotice, getSystemSettings } from "@/lib/server/system-settings";
import { Card, SectionTitle } from "@/components/ui";
import { PageHeader, Stat, StatusPill, stamp } from "@/components/admin/admin-ui";

export const dynamic = "force-dynamic";

export default async function AdminHome() {
  await requirePlatformAdmin();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);

  const [users, inactiveUsers, workspaces, inactiveWorkspaces, sessions, failures, accProblems, recent, settings, notice] =
    await Promise.all([
      prisma.user.count({ where: { isActive: true, isPlatformAdmin: false } }),
      prisma.user.count({ where: { isActive: false } }),
      prisma.organization.count({ where: { isActive: true } }),
      prisma.organization.count({ where: { isActive: false } }),
      prisma.session.count({ where: { expiresAt: { gt: now } } }),
      prisma.loginAttempt.count({ where: { success: false, createdAt: { gte: dayAgo } } }),
      prisma.accConnection.count({ where: { lastSyncStatus: { in: ["FAILED", "REAUTH_REQUIRED"] } } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
      getSystemSettings(),
      getActiveNotice(),
    ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Visão geral"
        description="Contas, acessos e saúde do DataPulse. Esta área não mostra conteúdo de nenhum workspace."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Usuários ativos" value={users} hint={`${inactiveUsers} desativado(s)`} />
        <Stat label="Workspaces ativos" value={workspaces} hint={`${inactiveWorkspaces} desativado(s)`} />
        <Stat label="Sessões abertas" value={sessions} />
        <Stat label="Falhas de login (24 h)" value={failures} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle>Situação</SectionTitle>
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between">
              <span>Modo manutenção</span>
              {settings?.maintenanceMode ? <StatusPill tone="warn">Ligado</StatusPill> : <StatusPill tone="ok">Desligado</StatusPill>}
            </li>
            <li className="flex items-center justify-between gap-4">
              <span>Aviso geral</span>
              {notice ? <span className="truncate text-ink-soft">{notice}</span> : <StatusPill tone="neutral">Nenhum</StatusPill>}
            </li>
            <li className="flex items-center justify-between">
              <span>Conexões ACC com problema</span>
              {accProblems ? (
                <Link href="/admin/saude">
                  <StatusPill tone="bad">{accProblems}</StatusPill>
                </Link>
              ) : (
                <StatusPill tone="ok">0</StatusPill>
              )}
            </li>
          </ul>
        </Card>

        <Card>
          <SectionTitle hint="últimas 10">Auditoria</SectionTitle>
          {recent.length === 0 ? (
            <p className="text-sm text-ink-soft">Nenhum registro ainda.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex gap-3">
                  <span className="shrink-0 tabular-nums text-ink-faint">{stamp(r.createdAt)}</span>
                  <span className="min-w-0 text-ink">{r.summary}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/admin/auditoria" className="mt-3 inline-block text-sm text-accent hover:underline">
            Ver tudo
          </Link>
        </Card>
      </div>
    </div>
  );
}
