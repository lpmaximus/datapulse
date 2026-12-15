import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { Card, SectionTitle } from "@/components/ui";
import { DeadlineSettingsForm, HolidayAddForm } from "@/components/deadline-settings-form";
import { HolidayList } from "@/components/holiday-list";
import { loadHolidayRows, loadOrgDeadlineDefaults } from "@/lib/server/deadline-settings";

export const dynamic = "force-dynamic";

export default async function ProjectDeadlineSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireRole(["ADMIN", "MANAGER"], `/projects/${id}/prazos`);
  const project = await prisma.project.findFirst({
    where: { id, organizationId: me.organizationId },
    select: {
      id: true,
      name: true,
      clientReviewDays: true,
      reissueDays: true,
      issuedProgressPct: true,
      hhPerA1: true,
      considerHolidays: true,
    },
  });
  if (!project) notFound();
  const [org, holidays] = await Promise.all([
    loadOrgDeadlineDefaults(me.organizationId),
    loadHolidayRows(me.organizationId, id),
  ]);

  return (
    <div className="space-y-8">
      <section>
        <Link href={`/projects/${id}`} className="text-xs text-ink-faint hover:text-ink-soft">
          ← {project.name}
        </Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Prazos e avanço do projeto</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Prazos estratégicos do cliente, critério de avanço e calendário deste projeto. Campo vazio herda o padrão da{" "}
          <Link href="/settings/prazos" className="text-accent hover:underline">organização</Link>. Os prazos calculados
          são sugestões: continuam editáveis em cada revisão.
        </p>
      </section>
      <section>
        <SectionTitle>Configuração</SectionTitle>
        <Card>
          <DeadlineSettingsForm
            projectId={id}
            values={{
              clientReviewDays: project.clientReviewDays,
              reissueDays: project.reissueDays,
              issuedProgressPct: project.issuedProgressPct,
              hhPerA1: project.hhPerA1 == null ? null : Number(project.hhPerA1),
              considerHolidays: project.considerHolidays,
            }}
            inherited={org}
          />
        </Card>
      </section>
      <section>
        <SectionTitle hint="Feriados da organização + datas só deste projeto">Calendário do projeto</SectionTitle>
        <Card className="space-y-5">
          <HolidayAddForm projectId={id} />
          <HolidayList rows={holidays} projectId={id} />
        </Card>
      </section>
    </div>
  );
}
