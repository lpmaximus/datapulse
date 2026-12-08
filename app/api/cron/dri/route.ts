import { NextResponse } from "next/server";
import { denyUnlessCron } from "@/lib/server/cron-guard";
import { recalculateAllProjects } from "@/lib/server/dri-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Recálculo diário do DRI — agendado em vercel.json (06:00 UTC).
 * Substitui a necessidade de fila/Kafka no MVP.
 *
 * A Vercel envia `Authorization: Bearer $CRON_SECRET` automaticamente.
 */
export async function GET(request: Request) {
  const denied = denyUnlessCron(request, "cron/dri");
  if (denied) return denied;

  try {
    const results = await recalculateAllProjects();
    return NextResponse.json({
      ok: true,
      calculatedAt: new Date().toISOString(),
      projects: results,
    });
  } catch (error) {
    console.error("[cron/dri] falha no recálculo", error);
    return NextResponse.json(
      { ok: false, error: "Falha no recálculo do DRI" },
      { status: 500 },
    );
  }
}
