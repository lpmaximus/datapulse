import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin, ROLE_LABEL } from "@/lib/authz";
import {
  adminDeleteUser,
  adminEndSession,
  adminEndUserSessions,
  adminGrantWorkspaceAccess,
  adminResetPassword,
  adminRevokeWorkspaceAccess,
  adminSetCanCreateWorkspace,
  adminSetUserActive,
  adminUnlockUser,
  adminUpdateUser,
} from "@/app/actions/platform-admin";
import { AdminActionForm } from "@/components/admin/action-form";
import { PageHeader, StatusPill, Table, Td, stamp } from "@/components/admin/admin-ui";
import { Card, Field, SectionTitle, inputClass } from "@/components/ui";
import { failureWindowStart, isLoginBlocked } from "@/lib/platform";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";

export const dynamic = "force-dynamic";

const ROLES = ["ADMIN", "MANAGER", "SPECIALIST", "EXECUTIVE", "PLANNING"] as const;

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  const now = new Date();

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      isPlatformAdmin: true,
      canCreateWorkspace: true,
      mustChangePassword: true,
      lastLoginAt: true,
      legalAcceptedVersion: true,
      legalAcceptedAt: true,
      loginUnlockedAt: true,
      createdAt: true,
      organizationId: true,
      organization: { select: { id: true, name: true, isActive: true } },
      workspaceMemberships: {
        select: { role: true, organization: { select: { id: true, name: true, isActive: true } } },
      },
      sessions: {
        where: { expiresAt: { gt: now } },
        select: { id: true, createdAt: true, expiresAt: true, userAgent: true, organization: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!user || user.isPlatformAdmin) notFound();

  const [allWorkspaces, failures, attempts] = await Promise.all([
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.loginAttempt.count({
      where: { email: user.email, success: false, createdAt: { gte: failureWindowStart(now, user.loginUnlockedAt) } },
    }),
    prisma.loginAttempt.findMany({
      where: { email: user.email },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);
  const blocked = isLoginBlocked(failures, 0);

  const access = [
    ...(user.organization ? [{ org: user.organization, role: user.role, home: true }] : []),
    ...user.workspaceMemberships.map((m) => ({ org: m.organization, role: m.role, home: false })),
  ];
  const hidden = { userId: user.id };

  return (
    <div className="space-y-6">
      <Link href="/admin/usuarios" className="text-sm text-ink-soft hover:text-ink">
        ← Usuários
      </Link>
      <PageHeader title={user.name} description={user.email} />

      <div className="flex flex-wrap gap-2">
        {user.isActive ? <StatusPill tone="ok">Ativo</StatusPill> : <StatusPill tone="neutral">Desativado</StatusPill>}
        {user.canCreateWorkspace ? <StatusPill tone="neutral">Pode criar workspace</StatusPill> : null}
        {user.mustChangePassword ? <StatusPill tone="warn">Senha provisória</StatusPill> : null}
        {blocked ? <StatusPill tone="bad">Login bloqueado</StatusPill> : null}
        <span className="text-xs text-ink-soft">
          Cadastrado em {stamp(user.createdAt)} · último acesso {stamp(user.lastLoginAt)} · termos{" "}
          {user.legalAcceptedVersion ? `aceitos em ${stamp(user.legalAcceptedAt)} (versão ${user.legalAcceptedVersion})` : "não aceitos"}
        </span>
      </div>

      <Card>
        <SectionTitle>Dados</SectionTitle>
        <AdminActionForm action={adminUpdateUser} hidden={hidden} label="Salvar">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome">
              <input name="name" required maxLength={120} defaultValue={user.name} className={inputClass} />
            </Field>
            <Field label="E-mail" hint="É o login. Ao trocar, avise a pessoa.">
              <input name="email" type="email" required defaultValue={user.email} className={inputClass} />
            </Field>
          </div>
        </AdminActionForm>
      </Card>

      <Card>
        <SectionTitle>Senha</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Qualquer das opções encerra as sessões abertas e libera o login se estiver bloqueado.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Gerar senha provisória</p>
            <AdminActionForm
              action={adminResetPassword}
              hidden={hidden}
              label="Gerar e resetar"
              variant="outline"
              confirm={`Gerar senha provisória para ${user.name}? As sessões abertas caem.`}
            >
              <p className="text-xs text-ink-soft">
                Exibida uma única vez. A pessoa troca no próximo acesso.
              </p>
            </AdminActionForm>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Definir uma senha</p>
            <AdminActionForm
              action={adminResetPassword}
              hidden={{ ...hidden, mustChangeSent: "1" }}
              label="Definir senha"
              variant="outline"
              confirm={`Definir a senha de ${user.name}? As sessões abertas caem.`}
            >
              <Field label="Nova senha" hint={`Mínimo de ${MIN_PASSWORD_LENGTH} caracteres.`}>
                <input
                  name="newPassword"
                  type="password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  className={inputClass}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" name="mustChange" defaultChecked />
                Obrigar a trocar no próximo acesso
              </label>
            </AdminActionForm>
          </div>
        </div>
      </Card>

      <Card>
        <SectionTitle>Conta</SectionTitle>
        <div className="flex flex-wrap items-start gap-3">
          <AdminActionForm
            inline
            action={adminSetUserActive}
            hidden={{ ...hidden, active: user.isActive ? "0" : "1" }}
            label={user.isActive ? "Desativar" : "Reativar"}
            variant="outline"
            confirm={user.isActive ? `Desativar ${user.name}? As sessões abertas caem na hora.` : undefined}
          />
          {blocked ? (
            <AdminActionForm inline action={adminUnlockUser} hidden={hidden} label="Desbloquear login" variant="outline" />
          ) : null}
          <AdminActionForm
            inline
            action={adminSetCanCreateWorkspace}
            hidden={{ ...hidden, value: user.canCreateWorkspace ? "0" : "1" }}
            label={user.canCreateWorkspace ? "Retirar criação de workspace" : "Permitir criar workspace"}
            variant="outline"
          />
        </div>
      </Card>

      <Card>
        <SectionTitle hint="só nome e papel — sem conteúdo">Acesso a workspaces</SectionTitle>
        {access.length === 0 ? (
          <p className="mb-4 text-sm text-ink-soft">
            Sem nenhum workspace.{" "}
            {user.canCreateWorkspace ? "Ele cria o primeiro ao entrar." : "Dê acesso abaixo ou permita que crie o próprio."}
          </p>
        ) : (
          <div className="mb-4">
            <Table head={["Workspace", "Papel", "Vínculo", ""]}>
              {access.map((a) => (
                <tr key={a.org.id}>
                  <Td>
                    <Link href={`/admin/workspaces/${a.org.id}`} className="text-ink hover:text-accent">
                      {a.org.name}
                    </Link>{" "}
                    {a.org.isActive ? null : <StatusPill tone="neutral">desativado</StatusPill>}
                  </Td>
                  <Td>{ROLE_LABEL[a.role]}</Td>
                  <Td className="text-xs text-ink-soft">{a.home ? "Origem" : "Membro"}</Td>
                  <Td className="text-right">
                    {a.home ? null : (
                      <AdminActionForm
                        inline
                        action={adminRevokeWorkspaceAccess}
                        hidden={{ ...hidden, organizationId: a.org.id }}
                        label="Retirar"
                        variant="ghost"
                        confirm={`Retirar o acesso de ${user.name} a ${a.org.name}?`}
                      />
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
        )}

        <AdminActionForm action={adminGrantWorkspaceAccess} hidden={hidden} label="Salvar acesso">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Workspace">
              <select name="organizationId" required className={inputClass}>
                {allWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Papel">
              <select name="role" defaultValue="SPECIALIST" className={inputClass}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-xs text-ink-soft">
            Dá acesso ou muda o papel. Para recuperar um workspace sem dono, escolha Administrador.
          </p>
        </AdminActionForm>
      </Card>

      <Card>
        <SectionTitle hint={`${user.sessions.length} aberta(s)`}>Sessões</SectionTitle>
        {user.sessions.length === 0 ? (
          <p className="text-sm text-ink-soft">Nenhuma sessão aberta.</p>
        ) : (
          <>
            <Table head={["Aberta em", "Workspace", "Dispositivo", ""]}>
              {user.sessions.map((s) => (
                <tr key={s.id}>
                  <Td className="whitespace-nowrap">{stamp(s.createdAt)}</Td>
                  <Td>{s.organization?.name ?? "—"}</Td>
                  <Td className="max-w-xs truncate text-xs text-ink-soft">{s.userAgent ?? "—"}</Td>
                  <Td className="text-right">
                    <AdminActionForm inline action={adminEndSession} hidden={{ sessionId: s.id }} label="Encerrar" variant="ghost" />
                  </Td>
                </tr>
              ))}
            </Table>
            <AdminActionForm
              className="mt-3"
              action={adminEndUserSessions}
              hidden={hidden}
              label="Encerrar todas"
              variant="outline"
              confirm={`Encerrar todas as sessões de ${user.name}?`}
            />
          </>
        )}
      </Card>

      <Card>
        <SectionTitle hint="últimas 10">Tentativas de login</SectionTitle>
        {attempts.length === 0 ? (
          <p className="text-sm text-ink-soft">Nenhuma tentativa registrada.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {attempts.map((a) => (
              <li key={a.id} className="flex gap-3">
                <span className="w-28 shrink-0 tabular-nums text-ink-faint">{stamp(a.createdAt)}</span>
                {a.success ? <StatusPill tone="ok">ok</StatusPill> : <StatusPill tone="bad">{a.reason ?? "falha"}</StatusPill>}
                <span className="text-xs text-ink-soft">{a.ip ?? ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="border-red-200">
        <SectionTitle>Excluir usuário</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Remove a conta de vez. Só é possível para quem não tem histórico de trabalho (horas, avaliações,
          tarefas, documentos, projetos…). Quem já trabalhou deve ser <strong>desativado</strong>: perde o acesso e o
          histórico fica preservado. A auditoria continua registrando o e-mail.
        </p>
        <AdminActionForm
          action={adminDeleteUser}
          hidden={hidden}
          label="Excluir definitivamente"
          variant="outline"
          pendingLabel="Excluindo…"
          confirm={`Excluir ${user.name} de vez? Não tem volta.`}
        >
          <Field label={`Para confirmar, digite ${user.email}`}>
            <input name="confirmEmail" required autoComplete="off" className={inputClass} />
          </Field>
        </AdminActionForm>
      </Card>
    </div>
  );
}
