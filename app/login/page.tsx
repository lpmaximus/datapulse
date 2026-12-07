import { redirect } from "next/navigation";
import { getCurrentUser, getSessionIdentity } from "@/lib/session";
import { LoginForm } from "@/components/login-form";
import { Logo } from "@/components/logo";
import { Card } from "@/components/ui";
import { isMaintenanceMode } from "@/lib/server/system-settings";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect("/");
  // Já autenticado, falta escolher o workspace.
  if (await getSessionIdentity()) redirect("/workspaces");

  return (
    <div className="mx-auto max-w-sm py-12">
      <div className="mb-6 text-center">
        <Logo size={44} className="justify-center" />
        <p className="mt-1 text-sm text-ink-soft">
          Inteligência para projetos em movimento
        </p>
      </div>
      {(await isMaintenanceMode()) ? (
        <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-center text-sm text-amber-800">
          Sistema em manutenção. Só a administração consegue entrar agora.
        </p>
      ) : null}
      <Card>
        <LoginForm next={next} />
      </Card>
    </div>
  );
}
