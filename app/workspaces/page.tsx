import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { getCurrentUser, getSessionIdentity } from "@/lib/session";
import { listAccessibleWorkspaces } from "@/lib/server/workspace-service";
import { isMaintenanceMode } from "@/lib/server/system-settings";
import { selectWorkspace } from "@/app/actions/workspaces";
import { logout } from "@/app/actions/auth";
import { ROLE_LABEL } from "@/lib/authz";
import { safeNext } from "@/lib/workspaces";
import { WorkspaceCreateForm } from "@/components/workspace-create-form";
import { Logo } from "@/components/logo";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  const identity = await getSessionIdentity();
  if (!identity) redirect("/login");
  // O administrador da plataforma não escolhe workspace: a área dele é /admin.
  if (identity.isPlatformAdmin) redirect("/admin");
  if (await isMaintenanceMode()) redirect("/manutencao");

  const [workspaces, current] = await Promise.all([
    listAccessibleWorkspaces(identity.id),
    getCurrentUser(),
  ]);
  const dest = safeNext(next);

  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="mb-6 text-center">
        <Logo size={40} className="items-center" />
        <h1 className="mt-3 text-lg font-semibold text-ink">Escolha o workspace</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {identity.name} · {identity.email}
        </p>
      </div>

      {error === "sem-acesso" ? (
        <p className="mb-4 rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">
          Você não tem acesso a esse workspace.
        </p>
      ) : null}

      <Card>
        {workspaces.length === 0 ? (
          <p className="text-sm text-ink-soft">
            {identity.canCreateWorkspace
              ? "Você ainda não participa de nenhum workspace. Crie o primeiro abaixo."
              : "Nenhum workspace disponível para este usuário."}
          </p>
        ) : (
          <ul className="space-y-2">
            {workspaces.map((w) => (
              <li key={w.id}>
                <form action={selectWorkspace}>
                  <input type="hidden" name="organizationId" value={w.id} />
                  <input type="hidden" name="next" value={dest} />
                  <button
                    type="submit"
                    className="flex w-full items-center gap-3 rounded-md border border-line px-3 py-3 text-left transition-colors hover:border-accent hover:bg-canvas"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-white">
                      <Building2 size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{w.name}</span>
                      <span className="block text-xs text-ink-soft">
                        {ROLE_LABEL[w.role]}
                      </span>
                    </span>
                    {current?.organizationId === w.id ? (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-ink">
                        atual
                      </span>
                    ) : null}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {identity.canCreateWorkspace ? (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-ink">Criar novo workspace</h2>
          <Card>
            <WorkspaceCreateForm />
          </Card>
        </div>
      ) : null}

      <form action={logout} className="mt-6 text-center">
        <button type="submit" className="text-sm text-ink-soft underline hover:text-ink">
          Sair
        </button>
      </form>
    </div>
  );
}
