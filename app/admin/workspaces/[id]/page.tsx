import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin, ROLE_LABEL } from "@/lib/authz";
import { formatBytes } from "@/lib/files";
import { adminGrantWorkspaceAccess, adminSetWorkspaceActive } from "@/app/actions/platform-admin";
import { AdminActionForm } from "@/components/admin/action-form";
import { PageHeader, Stat, StatusPill, Table, Td, stamp } from "@/components/admin/admin-ui";
import { Card, Field, SectionTitle, inputClass } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;

  const org = await prisma.organization.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      isActive: true,
      createdAt: true,
      _count: { select: { projects: true } },
      users: {
        select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true },
        orderBy: { name: "asc" },
      },
      members: {
        select: {
          role: true,
          user: { select: { id: true, name: true, email: true, isActive: true, lastLoginAt: true } },
        },
      },
    },
  });
  if (!org) notFound();

  const [bytes, sessions, candidates] = await Promise.all([
    prisma.projectFile.aggregate({ where: { organizationId: org.id }, _sum: { sizeBytes: true } }),
    prisma.session.count({ where: { organizationId: org.id, expiresAt: { gt: new Date() } } }),
    prisma.user.findMany({
      where: { isActive: true, isPlatformAdmin: false },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const people = [
    ...org.users.map((u) => ({ ...u, home: true })),
    ...org.members.map((m) => ({ ...m.user, role: m.role, home: false })),
  ].filter((p) => p.role !== "EXTERNAL");
  const externals = org.users.filter((u) => u.role === "EXTERNAL").length;
  const admins = people.filter((p) => p.role === "ADMIN" && p.isActive);

  return (
    <div className="space-y-6">
      <Link href="/admin/workspaces" className="text-sm text-ink-soft hover:text-ink">
        ← Workspaces
      </Link>
      <PageHeader title={org.name} description={`Criado em ${stamp(org.createdAt)}`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pessoas com acesso" value={people.length} hint={`+ ${externals} terceirizado(s) sem login`} />
        <Stat label="Projetos" value={org._count.projects} />
        <Stat label="Arquivos" value={formatBytes(bytes._sum.sizeBytes ?? 0)} />
        <Stat label="Sessões abertas" value={sessions} />
      </div>

      <Card>
        <SectionTitle>Situação</SectionTitle>
        <div className="flex flex-wrap items-center gap-3">
          {org.isActive ? <StatusPill tone="ok">Ativo</StatusPill> : <StatusPill tone="neutral">Desativado</StatusPill>}
          {admins.length === 0 ? <StatusPill tone="bad">Sem administrador ativo</StatusPill> : null}
          <AdminActionForm
            inline
            action={adminSetWorkspaceActive}
            hidden={{ organizationId: org.id, active: org.isActive ? "0" : "1" }}
            label={org.isActive ? "Desativar workspace" : "Reativar workspace"}
            variant="outline"
            confirm={
              org.isActive
                ? `Desativar "${org.name}"? Ninguém entra até reativar. Os dados ficam preservados.`
                : undefined
            }
          />
        </div>
      </Card>

      <Card>
        <SectionTitle hint="quem acessa e com que papel">Pessoas</SectionTitle>
        <Table head={["Nome", "Papel", "Vínculo", "Último acesso"]}>
          {people.map((p) => (
            <tr key={p.id}>
              <Td>
                <Link href={`/admin/usuarios/${p.id}`} className="text-ink hover:text-accent">
                  {p.name}
                </Link>
                <p className="text-xs text-ink-soft">{p.email}</p>
              </Td>
              <Td>
                {ROLE_LABEL[p.role]} {p.isActive ? null : <StatusPill tone="neutral">desativado</StatusPill>}
              </Td>
              <Td className="text-xs text-ink-soft">{p.home ? "Origem" : "Membro"}</Td>
              <Td className="whitespace-nowrap text-xs text-ink-soft">{stamp(p.lastLoginAt)}</Td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <SectionTitle>Definir administrador</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Quando o dono sai ou fica sem acesso: escolha a pessoa que passa a administrar este workspace.
          Ela recebe o papel de Administrador aqui (os demais administradores continuam).
        </p>
        <AdminActionForm
          action={adminGrantWorkspaceAccess}
          hidden={{ organizationId: org.id, role: "ADMIN" }}
          label="Tornar administrador"
          confirm="Dar papel de Administrador neste workspace?"
        >
          <Field label="Pessoa">
            <select name="userId" required className={inputClass}>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.email}
                </option>
              ))}
            </select>
          </Field>
        </AdminActionForm>
      </Card>
    </div>
  );
}
