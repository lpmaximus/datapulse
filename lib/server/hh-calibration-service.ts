import { prisma } from "@/lib/prisma";
import { a1Equivalent, type SheetFormat } from "@/lib/documents";
import { calibrateHHPerA1, type CalibrationResult } from "@/lib/hh-calibration";

/** HH medido por A1 a partir das horas apontadas contra documentos (organização ou um projeto). */
export async function loadHHCalibration(
  organizationId: string,
  configured: number,
  projectId?: string | null,
): Promise<CalibrationResult> {
  if (typeof organizationId !== "string" || !organizationId) return calibrateHHPerA1([], configured);
  const entries = await prisma.timeEntry.groupBy({
    by: ["documentId"],
    where: {
      documentId: { not: null },
      document: { project: { organizationId, ...(projectId ? { id: projectId } : {}) } },
    },
    _sum: { actualHours: true, plannedHours: true },
  });
  const ids = entries.map((e) => e.documentId).filter((x): x is string => !!x);
  if (!ids.length) return calibrateHHPerA1([], configured);
  // Horas que valem: realizado quando ajustado; senão previsto (mesma regra da grade de carga).
  const realByDoc = new Map<string, number>();
  const rows = await prisma.timeEntry.findMany({
    where: { documentId: { in: ids } },
    select: { documentId: true, actualHours: true, plannedHours: true },
  });
  for (const r of rows) {
    const h = Number(r.actualHours ?? r.plannedHours);
    realByDoc.set(r.documentId!, (realByDoc.get(r.documentId!) ?? 0) + h);
  }
  const docs = await prisma.document.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      sheetFormat: true,
      sheetCount: true,
      discipline: { select: { tag: true } },
      revisions: { select: { transitions: { where: { action: "SUBMITTED" }, select: { id: true }, take: 1 } } },
    },
  });
  return calibrateHHPerA1(
    docs.map((d) => ({
      discipline: d.discipline?.tag ?? null,
      a1: a1Equivalent(d.sheetFormat as SheetFormat | null, d.sheetCount),
      hours: realByDoc.get(d.id) ?? 0,
      issued: d.revisions.some((r) => r.transitions.length > 0),
    })),
    configured,
  );
}
