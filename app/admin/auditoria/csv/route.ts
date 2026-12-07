import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionIdentity } from "@/lib/session";
import { csvCell } from "@/lib/platform";

export const dynamic = "force-dynamic";

/**
 * Exporta a auditoria em CSV (`;`, UTF-8 com BOM para o Excel abrir certo).
 * Route Handler: `redirect()` não vale aqui, então a checagem é na mão.
 */
export async function GET(request: Request) {
  const identity = await getSessionIdentity();
  if (!identity?.isPlatformAdmin || identity.mustChangePassword) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 403 });
  }

  const url = new URL(request.url);
  const grupo = url.searchParams.get("grupo") ?? "";
  const term = (url.searchParams.get("q") ?? "").trim();

  const rows = await prisma.auditLog.findMany({
    where: {
      ...(grupo ? { action: { startsWith: grupo } } : {}),
      ...(term
        ? {
            OR: [
              { summary: { contains: term, mode: "insensitive" } },
              { actorEmail: { contains: term, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 20_000,
  });

  const header = ["data_utc", "quem", "acao", "alvo_tipo", "alvo_id", "resumo", "ip"];
  const lines = [
    header.join(";"),
    ...rows.map((r) =>
      [r.createdAt, r.actorEmail, r.action, r.targetType, r.targetId, r.summary, r.ip].map(csvCell).join(";"),
    ),
  ];
  const stampName = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="auditoria-datapulse-${stampName}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
