import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/authz";
import { adminEndSession, adminPurgeExpired } from "@/app/actions/platform-admin";
import { AdminActionForm } from "@/components/admin/action-form";
import { PageHeader, Table, Td, stamp } from "@/components/admin/admin-ui";

export const dynamic = "force-dynamic";

export default async function AdminSessionsPage() {
  const admin = await requirePlatformAdmin();
  const now = new Date();
  const [sessions, expired] = await Promise.all([
    prisma.session.findMany({
      where: { expiresAt: { gt: now } },
      select: {
        id: true,
        createdAt: true,
        expiresAt: true,
        userAgent: true,
        user: { select: { id: true, name: true, email: true } },
        organization: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.session.count({ where: { expiresAt: { lte: now } } }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sessões"
        description="Quem está com sessão aberta e em qual workspace. Encerrar obriga a pessoa a entrar de novo."
      />
      <Table head={["Usuário", "Workspace", "Aberta em", "Expira", "Dispositivo", ""]}>
        {sessions.map((s) => (
          <tr key={s.id}>
            <Td>
              <Link href={`/admin/usuarios/${s.user.id}`} className="text-ink hover:text-accent">
                {s.user.name}
              </Link>
              <p className="text-xs text-ink-soft">{s.user.email}</p>
            </Td>
            <Td>{s.organization?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">{stamp(s.createdAt)}</Td>
            <Td className="whitespace-nowrap text-ink-soft">{stamp(s.expiresAt)}</Td>
            <Td className="max-w-xs truncate text-xs text-ink-soft">{s.userAgent ?? "—"}</Td>
            <Td className="text-right">
              {s.user.id === admin.id ? (
                <span className="text-xs text-ink-faint">você</span>
              ) : (
                <AdminActionForm inline action={adminEndSession} hidden={{ sessionId: s.id }} label="Encerrar" variant="ghost" />
              )}
            </Td>
          </tr>
        ))}
      </Table>

      <div className="flex items-center gap-3 text-sm text-ink-soft">
        <span>{expired} sessão(ões) expirada(s) ainda no banco.</span>
        <AdminActionForm inline action={adminPurgeExpired} label="Limpar expiradas e tentativas antigas" variant="outline" />
      </div>
    </div>
  );
}
