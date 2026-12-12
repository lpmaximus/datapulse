import Link from "next/link";
import { Button, Field, inputClass } from "@/components/ui";
import type { ProjectFormOptions } from "@/lib/server/project-options";

export type ProjectFormValues = {
  name?: string;
  osNumber?: string | null;
  cost?: string | number | null;
  a1Price?: string | number | null;
  serviceNumber?: string | null;
  seOsg?: string | null;
  clientId?: string | null;
  sectorId?: string | null;
  designFirmId?: string | null;
  managerId?: string | null;
  startsAt?: string | null; // yyyy-mm-dd
  endsAt?: string | null;
  /** Ciclo interno (autorrevisão + verificação) nas revisões novas. Padrão: ligado. */
  internalReview?: boolean;
};

/** Formulário compartilhado por "Novo projeto" e "Editar projeto". */
export function ProjectForm({
  action,
  options,
  values = {},
  hiddenId,
  submitLabel,
  cancelHref,
  autoFocus,
}: {
  action: (formData: FormData) => Promise<void>;
  options: ProjectFormOptions;
  values?: ProjectFormValues;
  hiddenId?: string;
  submitLabel: string;
  cancelHref: string;
  autoFocus?: boolean;
}) {
  const { managers, clients, sectors, firms } = options;
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      {hiddenId ? <input type="hidden" name="projectId" value={hiddenId} /> : null}
      <div className="sm:col-span-2">
        <Field label="Nome do projeto">
          <input
            name="name"
            required
            autoFocus={autoFocus}
            defaultValue={values.name ?? ""}
            className={inputClass}
            placeholder="Ex.: Subestação Norte — Fase 2"
          />
        </Field>
      </div>
      <Field label="Nº da OS">
        <input name="osNumber" defaultValue={values.osNumber ?? ""} className={inputClass} placeholder="OS-2026-014" />
      </Field>
      <Field label="Custo contratado">
        <input
          name="cost"
          inputMode="numeric"
          defaultValue={values.cost ?? ""}
          className={inputClass}
          placeholder="1500000"
        />
      </Field>

      <Field label="Valor do A1 equivalente (R$)" hint="Acertado com o contratante — base do boletim de medição.">
        <input
          name="a1Price"
          inputMode="decimal"
          defaultValue={values.a1Price != null && values.a1Price !== "" ? String(values.a1Price).replace(".", ",") : ""}
          className={inputClass}
          placeholder="900,00"
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Nº do serviço" hint="Coluna do BM.">
          <input name="serviceNumber" defaultValue={values.serviceNumber ?? ""} className={inputClass} placeholder="0511" />
        </Field>
        <Field label="SE/OSG" hint="Coluna do BM.">
          <input name="seOsg" defaultValue={values.seOsg ?? ""} className={inputClass} placeholder="0004" />
        </Field>
      </div>

      <Field label="Cliente">
        <select name="clientId" defaultValue={values.clientId ?? ""} className={inputClass}>
          <option value="">Não definir</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Setor">
        <select name="sectorId" defaultValue={values.sectorId ?? ""} className={inputClass}>
          <option value="">Não definir</option>
          {sectors.map((sec) => (
            <option key={sec.id} value={sec.id}>
              {sec.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="sm:col-span-2">
        <Field label="Empresa" hint="Empresa/contratada responsável pelos projetos.">
          <select name="designFirmId" defaultValue={values.designFirmId ?? ""} className={inputClass}>
            <option value="">Não definir</option>
            {firms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
                {f.coordinatorName ? ` — ${f.coordinatorName}` : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="sm:col-span-2">
        <input type="hidden" name="internalReviewField" value="1" />
        <label className="flex items-start gap-2 rounded-md border border-line px-3 py-2 text-sm">
          <input type="checkbox" name="internalReview" defaultChecked={values.internalReview ?? true} className="mt-0.5" />
          <span>
            <span className="font-medium text-ink">Ciclo interno obrigatório</span>
            <span className="block text-xs text-ink-soft">
              Toda revisão nova passa pela autorrevisão do projetista e pela verificação de outra pessoa antes de ir ao
              cliente. Desligue só em equipe de uma pessoa. Revisões já cadastradas não mudam.
            </span>
          </span>
        </label>
      </div>
      <div className="sm:col-span-2">
        <Field label="Gerente do projeto" hint="Responsável por convocar avaliações e responder pelo DRI.">
          <select name="managerId" defaultValue={values.managerId ?? ""} className={inputClass}>
            <option value="">Definir depois</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.function ? ` — ${m.function.name}` : ""}
              </option>
            ))}
          </select>
        </Field>
        {managers.length === 0 ? (
          <p className="mt-1 text-xs text-amber-700">
            Nenhum usuário com papel de Gerente ou Administrador cadastrado ainda. Crie um em Usuários.
          </p>
        ) : null}
      </div>
      <Field label="Início">
        <input type="date" name="startsAt" defaultValue={values.startsAt ?? ""} className={inputClass} />
      </Field>
      <Field label="Término previsto">
        <input type="date" name="endsAt" defaultValue={values.endsAt ?? ""} className={inputClass} />
      </Field>
      <div className="flex gap-3 sm:col-span-2">
        <Button type="submit">{submitLabel}</Button>
        <Link href={cancelHref}>
          <Button type="button" variant="outline">Cancelar</Button>
        </Link>
      </div>
    </form>
  );
}
