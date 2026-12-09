import { redirect } from "next/navigation";
import { getSessionIdentity } from "@/lib/session";
import { logout } from "@/app/actions/auth";
import { AdminNav } from "@/components/admin/admin-nav";
import { Logo } from "@/components/logo";
import { getSystemSettings } from "@/lib/server/system-settings";

export const dynamic = "force-dynamic";

/**
 * Área do administrador da plataforma. Fica fora do menu dos workspaces: ele
 * não tem workspace ativo e não enxerga dado de negócio — só contas, acessos
 * e a saúde do sistema.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const identity = await getSessionIdentity();
  if (!identity) redirect("/login?next=/admin");
  if (!identity.isPlatformAdmin) redirect("/");
  const settings = await getSystemSettings();

  return (
    <div className="-mx-6 -my-6 flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 md:flex">
        <div className="mb-1 px-2">
          <Logo size={24} />
        </div>
        <p className="mb-4 px-3 text-xs font-medium uppercase tracking-wider text-ink-faint">
          Administração da plataforma
        </p>
        <AdminNav />
        <div className="mt-auto border-t border-line px-3 pt-3 text-xs text-ink-soft">
          <p className="truncate font-medium text-ink">{identity.name}</p>
          <p className="truncate">{identity.email}</p>
          <form action={logout} className="mt-2">
            <button type="submit" className="underline hover:text-ink">
              Sair
            </button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 flex-1 px-6 py-6">
        <div className="mb-4 md:hidden">
          <AdminNav />
        </div>
        {settings?.maintenanceMode ? (
          <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Modo manutenção ligado: só você consegue entrar no sistema.
          </p>
        ) : null}
        {children}
      </div>
    </div>
  );
}
