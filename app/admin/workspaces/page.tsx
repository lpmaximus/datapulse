import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/authz";
import { formatBytes } from "@/lib/files";
import { PageHeader, StatusPill, Table, Td, stamp } from "@/components/admin/admin-ui";

export const dynamic = "force-dynamic";

/** Workspaces com metadados (contagens e tamanhos) — nunca o conteúdo. */
export default async function AdminWorkspacesPage() {
  await requirePlatformAdmin();

  const orgs = await prisma.organization.findMany({
    select: {
      id: true,
      name: true,
      isActive: true,
      createdAt: true,
      _count: { select: { users: true, members: true, projects: true } },
      users: { where: { role: "ADMIN", isActive: true }, select: { name: true } },
      members: { where: { role: "ADMIN", user: { isActive: true } }, select: { user: { select: { name: true } } } },
    },
    orderBy: { name: "asc" },
  });

  const [storage, lastLogins] = await Promise.all([
    prisma.projectFile.groupBy({ by: ["organizationId"], _sum: { sizeBytes: true } }),
    prisma.user.groupBy({ by: ["organizationId"], _max: { lastLoginAt: true } }),
  ]);
  const bytes = new Map(storage.map((s) => [s.organizationId, s._sum.sizeBytes ?? 0]));
  const last = new Map(lastLogins.map((l) => [l.organizationId, l._max.lastLoginAt]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspaces"
        description="Workspaces são criados pelos usuários com permissão. Aqui você acompanha, desativa ou recupera um workspace sem administrador."
      />
      <Table head={["Workspace", "Administradores", "Pessoas", "Projetos", "Arquivos", "Último acesso", "Criado"]}>
        {orgs.map((o) => {
          const admins = [...o.users.map((u) => u.name), ...o.members.map((m) => m.user.name)];
          return (
            <tr key={o.id} className="hover:bg-canvas">
              <Td>
                <Link href={`/admin/workspaces/${o.id}`} className="font-medium text-ink hover:text-accent">
                  {o.name}
                </Link>{" "}
                {o.isActive ? null : <StatusPill tone="neutral">desativado</StatusPill>}
              </Td>
              <Td className="text-xs">
                {admins.length ? admins.join(", ") : <StatusPill tone="bad">sem administrador</StatusPill>}
              </Td>
              <Td className="tabular-nums">{o._count.users + o._count.members}</Td>
              <Td className="tabular-nums">{o._count.projects}</Td>
              <Td className="whitespace-nowrap tabular-nums">{formatBytes(bytes.get(o.id) ?? 0)}</Td>
              <Td className="whitespace-nowrap text-xs text-ink-soft">{stamp(last.get(o.id))}</Td>
              <Td className="whitespace-nowrap text-xs text-ink-soft">{stamp(o.createdAt)}</Td>
            </tr>
          );
        })}
      </Table>
      <p className="text-xs text-ink-faint">“Último acesso” considera quem tem o workspace como origem.</p>
    </div>
  );
}
