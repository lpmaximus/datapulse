import { redirect } from "next/navigation";
import { Wrench } from "lucide-react";
import { getSystemSettings } from "@/lib/server/system-settings";
import { getSessionIdentity } from "@/lib/session";
import { logout } from "@/app/actions/auth";
import { Logo } from "@/components/logo";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Página exibida a todos (menos o administrador da plataforma) durante a manutenção. */
export default async function MaintenancePage() {
  const settings = await getSystemSettings();
  const identity = await getSessionIdentity();
  if (identity?.isPlatformAdmin) redirect("/admin");
  if (!settings?.maintenanceMode) redirect(identity ? "/" : "/login");

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <Logo size={44} className="justify-center" />
      <Card className="mt-6">
        <Wrench className="mx-auto text-ink-soft" size={28} />
        <h1 className="mt-3 text-lg font-semibold text-ink">Sistema em manutenção</h1>
        <p className="mt-2 text-sm text-ink-soft">
          {settings.maintenanceMessage ?? "Voltamos em breve. Sua sessão continua válida quando a manutenção terminar."}
        </p>
        {identity ? (
          <form action={logout} className="mt-4">
            <button type="submit" className="text-sm text-ink-soft underline hover:text-ink">
              Sair
            </button>
          </form>
        ) : null}
      </Card>
    </div>
  );
}
