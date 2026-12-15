import { requireRole } from "@/lib/authz";
import { Card, SectionTitle } from "@/components/ui";
import { DeadlineSettingsForm, HolidayAddForm, NationalHolidaysForm } from "@/components/deadline-settings-form";
import { HolidayList } from "@/components/holiday-list";
import { loadHolidayRows, loadOrgDeadlineDefaults } from "@/lib/server/deadline-settings";
import { loadHHCalibration } from "@/lib/server/hh-calibration-service";
import { HHCalibrationTable } from "@/components/hh-calibration-table";

export const dynamic = "force-dynamic";

export default async function OrgDeadlineSettingsPage() {
  const me = await requireRole(["ADMIN", "MANAGER"], "/settings/prazos");
  const [defaults, holidays] = await Promise.all([
    loadOrgDeadlineDefaults(me.organizationId),
    loadHolidayRows(me.organizationId, null),
  ]);
  const calibration = await loadHHCalibration(me.organizationId, defaults.hhPerA1);

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">Prazos e avanço</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Padrões da organização. Cada projeto herda estes valores e pode ter os seus em Projeto › Prazos e avanço.
        </p>
      </section>
      <section>
        <SectionTitle>Padrões</SectionTitle>
        <Card>
          <DeadlineSettingsForm values={defaults} />
        </Card>
      </section>
      <section>
        <SectionTitle hint="Todos os projetos: horas apontadas contra documentos emitidos">Calibração do HH por A1</SectionTitle>
        <Card>
          <HHCalibrationTable result={calibration} configured={defaults.hhPerA1} />
        </Card>
      </section>
      <section>
        <SectionTitle hint="Usados quando “Considerar feriados” está ligado">Calendário — feriados e dias não úteis</SectionTitle>
        <Card className="space-y-5">
          <NationalHolidaysForm />
          <HolidayAddForm />
          <HolidayList rows={holidays} />
        </Card>
      </section>
    </div>
  );
}
