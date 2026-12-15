import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { canManageSchedule } from "@/lib/authz";
import { buildExport } from "@/lib/server/mspdi-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Cronograma do projeto em XML do MS Project (MSPDI). Gerente/administrador/Planejamento. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new NextResponse("Não autenticado", { status: 401 });
  if (!canManageSchedule(user)) return new NextResponse("Sem permissão", { status: 403 });
  const { id } = await params;
  const out = await buildExport(id, user.organizationId, { id: user.id, name: user.name });
  if (!out) return new NextResponse("Não encontrado", { status: 404 });
  const file = `${out.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_")}.xml`;
  return new NextResponse(out.xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
    },
  });
}
