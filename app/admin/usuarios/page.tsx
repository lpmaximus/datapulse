import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin, ROLE_LABEL } from "@/lib/authz";
import { adminCreateUser, adminResetPassword } from "@/app/actions/platform-admin";
import { AdminActionForm } from "@/components/admin/action-form";
import { PageHeader, StatusPill, Table, Td, stamp } from "@/components/admin/admin-ui";
import { Card, Field, SectionTitle, inputClass } from "@/components/ui";
import { failureWindowStart, isLoginBlocked } from "@/lib/platform";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  await requirePlatformAdmin();
  const { q = "", status = "ativos" } = await searchParams;
  const term = q.trim();

  const users = await prisma.user.findMany({
    where: {
      isPlatformAdmin: false,
      ...(status === "ativos" ? { isActive: true } : status === "inativos" ? { isActive: false } : {}),
      ...(term
        ? {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { email: { contains: term, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      canCreateWorkspace: true,
      lastLoginAt: true,
      loginUnlockedAt: true,
      organization: { select: { name: true } },
      workspaceMemberships: { select: { role: true, organization: { select: { name: true } } } },
    },
    orderBy: { name: "asc" },
    take: 500,
  });

  // Quem está com login bloqueado agora (falhas recentes por e-mail).
  const now = new Date();
  const failures = await prisma.loginAttempt.groupBy({
    by: ["email"],
    where: { success: false, createdAt: { gte: failureWindowStart(now, null) } },
    _count: { _all: true },
  });
  const failMap = new Map(failures.map((f) => [f.email, f._count._all]));

  const tabs = [
    ["ativos", "Ativos"],
    ["inativos", "Desativados"],
    ["todos", "Todos"],
  ] as const;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usuários"
        description="Todas as contas do sistema. Cadastre quem vai criar um workspace, ou dê a alguém acesso a um workspace existente na página do usuário."
      />

      <Card>
        <SectionTitle>Cadastrar usuário</SectionTitle>
        <AdminActionForm action={adminCreateUser} label="Cadastrar">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome">
              <input name="name" required className={inputClass} />
            </Field>
            <Field label="E-mail">
              <input name="email" type="email" required className={inputClass} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" name="canCreateWorkspace" defaultChecked />
            Pode criar workspace (vira administrador do que criar)
          </label>
        </AdminActionForm>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1">
          {tabs.map(([value, label]) => (
            <Link
              key={value}
              href={`/admin/usuarios?status=${value}${term ? `&q=${encodeURIComponent(term)}` : ""}`}
              className={
                status === value
                  ? "rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-ink"
                  : "rounded-md px-3 py-1.5 text-sm text-ink-soft hover:bg-canvas"
              }
            >
              {label}
            </Link>
          ))}
        </div>
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="status" value={status} />
          <input name="q" defaultValue={term} placeholder="Buscar nome ou e-mail" className={`${inputClass} w-64`} />
        </form>
      </div>

      <Table head={["Nome", "Workspaces", "Situação", "Último acesso", "Ações"]}>
        {users.map((u) => {
          const unlockedRecently = u.loginUnlockedAt && u.loginUnlockedAt > failureWindowStart(now, null);
          const blocked = !unlockedRecently && isLoginBlocked(failMap.get(u.email) ?? 0, 0);
          return (
            <tr key={u.id} className="hover:bg-canvas">
              <Td>
                <Link href={`/admin/usuarios/${u.id}`} className="font-medium text-ink hover:text-accent">
                  {u.name}
                </Link>
                <p className="text-xs text-ink-soft">{u.email}</p>
              </Td>
              <Td className="text-xs text-ink-soft">
                {u.organization ? (
                  <p>
                    {u.organization.name} · {ROLE_LABEL[u.role]}
                  </p>
                ) : null}
                {u.workspaceMemberships.map((m) => (
                  <p key={m.organization.name}>
                    {m.organization.name} · {ROLE_LABEL[m.role]}
                  </p>
                ))}
                {!u.organization && u.workspaceMemberships.length === 0 ? <p>—</p> : null}
              </Td>
              <Td>
                <div className="flex flex-wrap gap-1">
                  {u.isActive ? <StatusPill tone="ok">Ativo</StatusPill> : <StatusPill tone="neutral">Desativado</StatusPill>}
                  {u.canCreateWorkspace ? <StatusPill tone="neutral">Cria workspace</StatusPill> : null}
                  {blocked ? <StatusPill tone="bad">Login bloqueado</StatusPill> : null}
                </div>
              </Td>
              <Td className="whitespace-nowrap text-xs text-ink-soft">{stamp(u.lastLoginAt)}</Td>
              <Td className="whitespace-nowrap">
                <div className="flex items-start gap-1">
                  <Link
                    href={`/admin/usuarios/${u.id}`}
                    className="rounded-md px-2 py-1.5 text-sm text-ink-soft hover:bg-canvas hover:text-ink"
                  >
                    Editar
                  </Link>
                  {u.isActive ? (
                    <AdminActionForm
                      inline
                      action={adminResetPassword}
                      hidden={{ userId: u.id }}
                      label="Resetar senha"
                      variant="ghost"
                      confirm={`Gerar senha provisória para ${u.name}? As sessões abertas caem.`}
                    />
                  ) : null}
                </div>
              </Td>
            </tr>
          );
        })}
      </Table>
      {users.length === 0 ? <p className="text-sm text-ink-soft">Nenhum usuário encontrado.</p> : null}
    </div>
  );
}
