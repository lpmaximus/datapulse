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
    <div className="relative flex min-h-[calc(100vh-3rem)] items-center justify-center">
      {/* Halo azul discreto atrás do card — o único gradiente do produto. */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(37,99,235,0.14),transparent)]"
      />
      <div className="relative w-full max-w-[380px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <Logo size={36} />
          <p className="mt-2.5 text-[13px] text-ink-soft">Inteligência para projetos em movimento</p>
        </div>
        {(await isMaintenanceMode()) ? (
          <p className="mb-4 rounded-lg border border-st-working/25 bg-st-working-bg px-3 py-2 text-center text-[13px] text-st-working-fg">
            Sistema em manutenção. Só a administração consegue entrar agora.
          </p>
        ) : null}
        <Card className="p-6 shadow-md">
          <h1 className="mb-5 text-lg font-semibold tracking-[-0.01em] text-ink">Entrar</h1>
          <LoginForm next={next} />
        </Card>
        <p className="mt-5 text-center text-xs text-ink-faint">
          Acesso por convite. Fale com o administrador da sua organização.
        </p>
        <p className="mt-2 text-center text-xs text-ink-faint">
          <a href="/termos" className="underline">Termos de Uso</a>
          {" · "}
          <a href="/privacidade" className="underline">Política de Privacidade</a>
        </p>
      </div>
    </div>
  );
}
