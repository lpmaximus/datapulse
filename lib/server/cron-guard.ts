import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";

/**
 * Devolve a resposta de recusa quando a chamada não é um cron autorizado,
 * ou `null` quando pode seguir. Uso:
 *
 *   const denied = denyUnlessCron(request, "cron/dri");
 *   if (denied) return denied;
 */
export function denyUnlessCron(request: Request, label: string): NextResponse | null {
  const result = checkCronAuth(process.env.CRON_SECRET, request.headers.get("authorization"));
  if (result.ok) return null;

  if (result.reason === "misconfigured") {
    console.error(`[${label}] CRON_SECRET ausente ou curto demais — rota bloqueada (fail-closed)`);
    return NextResponse.json({ error: "Cron não configurado" }, { status: 503 });
  }
  return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
}
