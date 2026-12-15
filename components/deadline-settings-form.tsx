"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  addHoliday,
  loadNationalHolidays,
  updateOrgDeadlineDefaults,
  updateProjectDeadlineSettings,
  type SettingsFormState,
} from "@/app/actions/deadline-settings";
import { Button, Field, inputClass } from "@/components/ui";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Salvando…" : label}
    </Button>
  );
}

function Feedback({ state }: { state: SettingsFormState }) {
  if (state.error) return <p className="text-sm text-red-700">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-green-700">{state.ok}</p>;
  return null;
}

export interface DeadlineFormValues {
  clientReviewDays: number | null;
  reissueDays: number | null;
  issuedProgressPct: number | null;
  hhPerA1: number | null;
  considerHolidays: boolean | null;
}

/**
 * Prazos e avanço. Na organização, os valores são os padrões. No projeto,
 * campo vazio = herda da organização (o valor herdado aparece no campo).
 */
export function DeadlineSettingsForm({
  projectId,
  values,
  inherited,
}: {
  /** Ausente = padrões da organização. */
  projectId?: string;
  values: DeadlineFormValues;
  /** Valores da organização, mostrados como herdados no projeto. */
  inherited?: DeadlineFormValues;
}) {
  const [state, action] = useActionState<SettingsFormState, FormData>(
    projectId ? updateProjectDeadlineSettings : updateOrgDeadlineDefaults,
    {},
  );
  const ph = (v: number | null | undefined, unit = "") =>
    projectId ? (v == null ? "herda: sem valor" : `herda: ${v}${unit}`) : "";
  const issued = values.issuedProgressPct ?? inherited?.issuedProgressPct ?? 55;

  return (
    <form action={action} className="space-y-5">
      {projectId ? <input type="hidden" name="projectId" value={projectId} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prazo de análise do cliente" hint="Dias úteis após o envio.">
          <input name="clientReviewDays" type="number" min={0} max={365} defaultValue={values.clientReviewDays ?? ""} placeholder={ph(inherited?.clientReviewDays, " dias")} className={inputClass} />
        </Field>
        <Field label="Prazo de reemissão da projetista" hint="Dias úteis após a devolução (comentado, reprovado ou APCR). Vazio = sem sugestão.">
          <input name="reissueDays" type="number" min={0} max={365} defaultValue={values.reissueDays ?? ""} placeholder={ph(inherited?.reissueDays, " dias")} className={inputClass} />
        </Field>
        <Field label="Avanço do marco Emitiu (%)" hint={`1ª emissão para análise = X%. Aprovação do documento = 100% (os outros ${100 - issued}%).`}>
          <input name="issuedProgressPct" type="number" min={0} max={100} defaultValue={values.issuedProgressPct ?? ""} placeholder={ph(inherited?.issuedProgressPct, "%")} className={inputClass} />
        </Field>
        <Field label="HH por A1 equivalente" hint="Converte A1 eq em HH (dia = 8 h).">
          <input name="hhPerA1" inputMode="decimal" defaultValue={values.hhPerA1 ?? ""} placeholder={ph(inherited?.hhPerA1, " HH")} className={inputClass} />
        </Field>
        <Field label="Considerar feriados" hint="Nos cálculos em dias úteis (prazos e, depois, cronograma).">
          <select name="considerHolidays" defaultValue={values.considerHolidays == null ? "" : String(values.considerHolidays)} className={inputClass}>
            {projectId ? (
              <option value="">Herdar da organização ({inherited?.considerHolidays ? "sim" : "não"})</option>
            ) : null}
            <option value="true">Sim</option>
            <option value="false">Não</option>
          </select>
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Submit label="Salvar" />
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function HolidayAddForm({ projectId }: { projectId?: string }) {
  const [state, action] = useActionState<SettingsFormState, FormData>(addHoliday, {});
  return (
    <form action={action} key={state.at} className="flex flex-wrap items-end gap-3">
      {projectId ? <input type="hidden" name="projectId" value={projectId} /> : null}
      <div className="w-40">
        <Field label="Data">
          <input name="date" type="date" required className={inputClass} />
        </Field>
      </div>
      <div className="min-w-[220px] flex-1">
        <Field label="Nome">
          <input name="name" required placeholder="Ex.: Aniversário da cidade, parada do cliente" className={inputClass} />
        </Field>
      </div>
      <Submit label="Incluir data" />
      <div className="w-full">
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function NationalHolidaysForm() {
  const [state, action] = useActionState<SettingsFormState, FormData>(loadNationalHolidays, {});
  const year = new Date().getFullYear();
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div className="w-28">
        <Field label="Ano">
          <input name="year" type="number" defaultValue={year} min={2000} max={2100} className={inputClass} />
        </Field>
      </div>
      <Submit label="Carregar feriados nacionais" />
      <Feedback state={state} />
    </form>
  );
}
