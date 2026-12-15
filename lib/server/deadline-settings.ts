import { prisma } from "@/lib/prisma";
import {
  FALLBACK_DEFAULTS,
  resolveDeadlineSettings,
  type DeadlineDefaults,
  type DeadlineSettings,
  type HolidayRow,
} from "@/lib/deadline-settings";

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Padrões da organização (prazos, % Emitiu, HH/A1, calendário). */
export async function loadOrgDeadlineDefaults(organizationId: string): Promise<DeadlineDefaults> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      clientReviewDays: true,
      reissueDays: true,
      issuedProgressPct: true,
      hhPerA1: true,
      considerHolidays: true,
    },
  });
  if (!org) return FALLBACK_DEFAULTS;
  return {
    clientReviewDays: org.clientReviewDays,
    reissueDays: org.reissueDays,
    issuedProgressPct: org.issuedProgressPct,
    hhPerA1: Number(org.hhPerA1),
    considerHolidays: org.considerHolidays,
  };
}

export async function loadHolidayRows(organizationId: string, projectId: string | null): Promise<(HolidayRow & { id: string })[]> {
  const rows = await prisma.holiday.findMany({
    where: {
      organizationId,
      OR: [{ projectId: null }, ...(projectId ? [{ projectId }] : [])],
    },
    orderBy: { date: "asc" },
    select: { id: true, date: true, name: true, projectId: true, excluded: true },
  });
  return rows.map((r) => ({ ...r, date: r.date.toISOString().slice(0, 10) }));
}

/**
 * Configuração em vigor para um projeto (ou só a da organização, sem projeto).
 * O projeto é sempre conferido contra a organização.
 */
export async function loadDeadlineSettings(
  organizationId: string,
  projectId: string | null,
): Promise<DeadlineSettings> {
  const [org, project, holidays] = await Promise.all([
    loadOrgDeadlineDefaults(organizationId),
    projectId
      ? prisma.project.findFirst({
          where: { id: projectId, organizationId },
          select: {
            clientReviewDays: true,
            reissueDays: true,
            issuedProgressPct: true,
            hhPerA1: true,
            considerHolidays: true,
          },
        })
      : Promise.resolve(null),
    loadHolidayRows(organizationId, projectId),
  ]);
  return resolveDeadlineSettings(
    org,
    project
      ? {
          clientReviewDays: project.clientReviewDays,
          reissueDays: project.reissueDays,
          issuedProgressPct: project.issuedProgressPct,
          hhPerA1: num(project.hhPerA1),
          considerHolidays: project.considerHolidays,
        }
      : null,
    holidays,
    projectId,
  );
}
