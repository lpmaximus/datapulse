import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { projectVisibility } from "@/lib/visibility";
import { pdfResponse } from "@/lib/server/pdf-response";
import { loadSCurve } from "@/lib/server/s-curve-service";
import { loadHHCalibration } from "@/lib/server/hh-calibration-service";
import { ScheduleControlPdf } from "@/components/pdf/schedule-control-report";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** PDF semanal de controle de prazos (curva S × DRI). Fora da visibilidade = 404. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new NextResponse("Não autenticado", { status: 401 });
  const { id } = await params;
  const project = await prisma.project.findFirst({
    where: { id, ...projectVisibility(user) },
    select: { id: true, name: true },
  });
  if (!project) return new NextResponse("Não encontrado", { status: 404 });
  const view = await loadSCurve(project.id, user.organizationId);
  if (!view) return new NextResponse("Não encontrado", { status: 404 });

  const tasks = await prisma.milestone.findMany({
    where: {
      projectId: project.id,
      status: { notIn: ["DONE", "CANCELLED"] },
      OR: [{ critical: true }, { totalFloat: { lte: 0 } }],
      children: { none: {} },
    },
    orderBy: [{ totalFloat: "asc" }, { forecastDate: "asc" }],
    take: 40,
    select: {
      name: true, forecastDate: true, plannedDate: true, totalFloat: true, critical: true, progress: true,
      driScores: { orderBy: { calculatedAt: "desc" }, take: 1, select: { score: true } },
    },
  });
  const calibration = await loadHHCalibration(user.organizationId, view.hhPerA1, project.id);

  return pdfResponse(
    <ScheduleControlPdf
      projectName={project.name}
      view={view}
      critical={tasks.map((t) => ({
        name: t.name,
        finish: t.forecastDate,
        baselineFinish: t.plannedDate,
        totalFloat: t.totalFloat,
        critical: t.critical,
        progress: t.progress,
        dri: t.driScores[0]?.score ?? null,
      }))}
      calibration={calibration}
      generatedAt={new Date()}
    />,
    `controle-prazos-${project.name}`,
    request.nextUrl.searchParams.get("download") === "1",
  );
}
