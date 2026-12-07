import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/authz";
import {
  LOGIN_WINDOW_MINUTES,
  MAX_FAILURES_PER_EMAIL,
  MAX_FAILURES_PER_IP,
  failureWindowStart,
} from "@/lib/platform";
import { PageHeader, StatusPill, Table, Td, stamp } from "@/components/admin/admin-ui";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const REASON: Record<string, string> = {
  senha: "senha errada",
  inativo: "usuário desativado",
  bloqueado: "bloqueado",
  manutencao: "manutenção",
  "sem-acesso": "sem workspace",
};

export default async function AdminSecurityPage() {
  await requirePlatformAdmin();
  const now = new Date();
  const windowStart = failureWindowStart(now, null);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);

  const [byEmail, byIp, recent] = await Promise.all([
    prisma.loginAttempt.groupBy({
      by: ["email"],
      where: { success: false, createdAt: { gte: windowStart } },
      _count: { _all: true },
      orderBy: { _count: { email: "desc" } },
    }),
    prisma.loginAttempt.groupBy({
      by: ["ip"],
      where: { success: false, createdAt: { gte: weekAgo }, ip: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { ip: "desc" } },
      take: 10,
    }),
    prisma.loginAttempt.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
  ]);

  // Desbloqueio manual zera a contagem do e-mail — respeita isso na lista.
  const unlocked = await prisma.user.findMany({
    where: { email: { in: byEmail.map((b) => b.email) }, loginUnlockedAt: { gte: windowStart } },
    select: { email: true },
  });
  const unlockedSet = new Set(unlocked.map((u) => u.email));
  const blocked = byEmail.filter((b) => b._count._all >= MAX_FAILURES_PER_EMAIL && !unlockedSet.has(b.email));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Segurança"
        description={`Bloqueio automático: ${MAX_FAILURES_PER_EMAIL} falhas no mesmo e-mail ou ${MAX_FAILURES_PER_IP} no mesmo IP em ${LOGIN_WINDOW_MINUTES} minutos. Para liberar antes, use Desbloquear na página do usuário.`}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle hint={`últimos ${LOGIN_WINDOW_MINUTES} min`}>E-mails bloqueados agora</SectionTitle>
          {blocked.length === 0 ? (
            <p className="text-sm text-ink-soft">Nenhum.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {blocked.map((b) => (
                <li key={b.email} className="flex justify-between">
                  <span>{b.email}</span>
                  <StatusPill tone="bad">{b._count._all} falhas</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <SectionTitle hint="7 dias">IPs com mais falhas</SectionTitle>
          {byIp.length === 0 ? (
            <p className="text-sm text-ink-soft">Nenhuma falha registrada.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {byIp.map((b) => (
                <li key={b.ip} className="flex justify-between">
                  <span className="font-mono text-xs">{b.ip}</span>
                  <span className="tabular-nums text-ink-soft">{b._count._all}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div>
        <SectionTitle hint="últimas 100">Tentativas de login</SectionTitle>
        <Table head={["Quando", "E-mail", "Resultado", "IP"]}>
          {recent.map((a) => (
            <tr key={a.id}>
              <Td className="whitespace-nowrap">{stamp(a.createdAt)}</Td>
              <Td>{a.email}</Td>
              <Td>
                {a.success ? (
                  <StatusPill tone="ok">entrou</StatusPill>
                ) : (
                  <StatusPill tone="bad">{REASON[a.reason ?? ""] ?? a.reason ?? "falha"}</StatusPill>
                )}
              </Td>
              <Td className="font-mono text-xs text-ink-soft">{a.ip ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
