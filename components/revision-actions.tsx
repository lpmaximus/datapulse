"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  submitRevision,
  recordAnalysis,
  createRevision,
  deliverRevision,
  rescheduleRevision,
  type RescheduleRevisionState,
  type TransitionState,
} from "@/app/actions/documents";
import { Button, Field, inputClass } from "@/components/ui";
import { CLIENT_OPINION_GROUP, localDay, type AnalysisCodeLike } from "@/lib/documents";
import { MODE_LABEL, modeNeedsReason, type NewRevisionMode } from "@/lib/revision-lifecycle";
import { clientReviewDue, type DeadlineRules } from "@/lib/deadline-settings";

/** Campo de data da ação: padrão hoje, sem datas futuras. */
function ActionDateField({
  label,
  hint,
  onChange,
}: {
  label: string;
  hint: string;
  onChange?: (value: string) => void;
}) {
  const today = localDay(new Date());
  return (
    <Field label={label} hint={hint}>
      <input
        type="date"
        name="occurredAt"
        defaultValue={today}
        max={today}
        required
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        className={inputClass}
      />
    </Field>
  );
}

/** AAAA-MM-DD do envio + prazo de análise do projeto (mesma regra do servidor). */
function reviewDueFrom(day: string, rules?: DeadlineRules): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return clientReviewDue(new Date(day + "T00:00:00.000Z"), rules).toISOString().slice(0, 10);
}
import { PackageSelect } from "@/components/package-select";
import type { PackageOption, UserOption } from "@/types/models";

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
  );
}

function Feedback({ state, okText }: { state: TransitionState; okText: string }) {
  if (state.error) {
    return (
      <p className="rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
        {okText}
      </p>
    );
  }
  return null;
}

/** Emissão da revisão para análise — ato do emissor. */
export function SubmitRevisionForm({
  revisionId,
  specialists,
  defaultDueAt,
  canEditDueAt,
  packages,
  issueTypes = [],
  rules,
}: {
  revisionId: string;
  /** Prazo de análise e feriados do projeto (Prazos e avanço). */
  rules?: DeadlineRules;
  specialists: UserOption[];
  /** Tipos de emissão do cliente que valem para esta revisão. Vazio = não exigido. */
  issueTypes?: { id: string; label: string; closesDocument: boolean }[];
  /** Presente quando a revisão está em produção: o pacote é escolhido no envio. */
  packages?: PackageOption[];
  /** Vencimento padrão (AAAA-MM-DD): entrada + 5 dias úteis. */
  defaultDueAt: string;
  /** Só o gerente altera o vencimento; para os demais o campo é informativo. */
  canEditDueAt: boolean;
}) {
  const [state, formAction] = useActionState<TransitionState, FormData>(
    submitRevision,
    {},
  );
  // O prazo acompanha a data de envio (envio + 5 dias úteis) até o gerente
  // digitar um prazo de exceção — senão um envio passado herdaria o prazo
  // calculado a partir de hoje.
  const [dueAt, setDueAt] = useState(defaultDueAt);
  const [dueTouched, setDueTouched] = useState(false);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="revisionId" value={revisionId} />

      <ActionDateField
        label="Enviado em"
        hint="Data em que o documento foi de fato enviado para análise. Pode ser passada, para documentos já enviados antes do cadastro."
        onChange={(day) => {
          if (dueTouched) return;
          const next = reviewDueFrom(day, rules);
          if (next) setDueAt(next);
        }}
      />

      {issueTypes.length > 0 ? (
        <Field label="Tipo de emissão" hint="Código do selo do cliente para esta emissão.">
          <select name="issueTypeId" required defaultValue="" className={inputClass}>
            <option value="" disabled>
              Escolha o tipo de emissão
            </option>
            {issueTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
                {t.closesDocument ? " (encerra o documento)" : ""}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      {packages ? (
        <Field
          label="Pacote de envio"
          hint="O documento estava em produção. Escolha a emissão em que ele segue para o cliente."
        >
          <PackageSelect packages={packages} className={inputClass} />
        </Field>
      ) : null}

      <Field label="Especialista designado" hint="Quem dará o parecer técnico.">
        <select name="specialistId" defaultValue="" className={inputClass}>
          <option value="">Não designar agora</option>
          {specialists.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.function ? ` — ${u.function.name}` : ""}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Prazo para a análise"
        hint={
          canEditDueAt
            ? `Padrão: data de envio + ${rules?.clientReviewDays ?? 5} dias úteis (prazo do projeto). Altere só em caso de exceção.`
            : `Data de envio + ${rules?.clientReviewDays ?? 5} dias úteis. Só o gerente altera.`
        }
      >
        <input
          type="date"
          name="dueAt"
          value={dueAt}
          onChange={(e) => {
            setDueAt(e.target.value);
            setDueTouched(true);
          }}
          disabled={!canEditDueAt}
          className={inputClass}
        />
      </Field>

      <Field label="Observação">
        <textarea name="comment" rows={2} className={inputClass} />
      </Field>

      <Feedback state={state} okText="Revisão emitida para análise." />
      <Submit label="Emitir para análise" pendingLabel="Emitindo…" />
    </form>
  );
}

/** Registro do parecer — ato do especialista. */
export function AnalysisForm({
  revisionId,
  codes,
}: {
  revisionId: string;
  codes: AnalysisCodeLike[];
}) {
  const [state, formAction] = useActionState<TransitionState, FormData>(
    recordAnalysis,
    {},
  );

  if (codes.length === 0) {
    return (
      <p className="text-sm text-ink-faint">
        Nenhum código de análise cadastrado. Configure em Cadastros.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="revisionId" value={revisionId} />

      <Field label="Parecer do cliente" hint="Aprova, comenta (nova revisão) ou cancela (com motivo).">
        <select name="analysisCodeId" required className={inputClass}>
          {(["Aprova", "Comenta", "Cancela"] as const).map((group) => {
            const inGroup = codes.filter((c) => CLIENT_OPINION_GROUP[c.effect] === group);
            return inGroup.length ? (
              <optgroup key={group} label={group}>
                {inGroup.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.tag} — {c.name}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </Field>

      <ActionDateField
        label="Data do retorno"
        hint="Data em que o parecer foi dado (aprovação, comentário, reprovação)."
      />

      <Field label="Justificativa" hint="O que sustenta esta decisão? Obrigatória para cancelar.">
        <textarea name="comment" rows={3} className={inputClass} />
      </Field>

      <Feedback state={state} okText="Parecer registrado no histórico." />
      <Submit label="Registrar parecer" pendingLabel="Registrando…" />
    </form>
  );
}

/** Emissão de nova revisão do documento. */
export function NewRevisionForm({
  documentId,
  suggestedName,
  packages,
  modes = ["NORMAL"],
  defaultProductionDueAt,
}: {
  documentId: string;
  /** Sugestão de prazo de produção: devolução + prazo de reemissão do projeto. */
  defaultProductionDueAt?: string;
  suggestedName: string;
  packages: PackageOption[];
  /** Como a revisão pode nascer, pelo desfecho da anterior (o primeiro é o padrão). */
  modes?: NewRevisionMode[];
}) {
  const [state, formAction] = useActionState<TransitionState, FormData>(
    createRevision,
    {},
  );
  const [mode, setMode] = useState<NewRevisionMode>(modes[0]);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="documentId" value={documentId} />
      {modes.length > 1 ? (
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs font-medium text-ink-soft">Tipo</legend>
          {modes.map((m) => (
            <label key={m} className="flex items-start gap-2 text-sm text-ink-body">
              <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-0.5" />
              {MODE_LABEL[m]}
            </label>
          ))}
        </fieldset>
      ) : (
        <input type="hidden" name="mode" value={mode} />
      )}
      {mode !== "NORMAL" && modes.length === 1 ? <p className="text-sm font-medium text-ink">{MODE_LABEL[mode]}</p> : null}
      {mode === "DIRECT" ? (
        <p className="text-xs text-ink-soft">
          Depois da aprovação do cliente, a emissão vai direto: sem verificação e sem trava. Anexe o PDF e o arquivo original e
          entregue ao cliente pelo sistema.
        </p>
      ) : null}
      {modeNeedsReason(mode) ? (
        <Field label={mode === "REOPEN" ? "Motivo da reabertura" : "Motivo da reativação"}>
          <textarea name="reason" rows={2} required className={inputClass} />
        </Field>
      ) : null}

      <Field label="Identificador da revisão">
        <input
          name="name"
          defaultValue={suggestedName}
          className={inputClass}
          placeholder="R01"
        />
      </Field>

      <Field
        label="Pacote de revisão"
        hint="Em branco: a revisão fica em produção e o pacote é escolhido no envio."
      >
        <PackageSelect packages={packages} className={inputClass} required={false} />
      </Field>

      <Field
        label="Prazo de produção"
        hint={
          defaultProductionDueAt
            ? "Só para revisão em produção (sem pacote). Sugerido: devolução + prazo de reemissão do projeto; pode alterar."
            : "Só para revisão em produção (sem pacote)."
        }
      >
        <input type="date" name="dueAt" defaultValue={defaultProductionDueAt} className={inputClass} />
      </Field>

      <Field label="Emitida em">
        <input type="date" name="issuedAt" className={inputClass} />
      </Field>

      <Field label="Link do arquivo desta revisão">
        <input name="externalUrl" type="url" className={inputClass} />
      </Field>

      <Field label="O que mudou">
        <textarea name="notes" rows={2} className={inputClass} />
      </Field>

      <Feedback state={state} okText="Nova revisão criada." />
      <Submit label={mode === "DIRECT" ? "Criar emissão final" : "Emitir nova revisão"} pendingLabel="Criando…" />
    </form>
  );
}

/**
 * Reprograma o prazo da revisão vigente (só gerente). Grava no histórico
 * "era X, passou para Y" em vez de só sobrescrever.
 */
export function RevisionRescheduleForm({
  revisionId,
  currentDueAt,
}: {
  revisionId: string;
  /** Prazo atual em AAAA-MM-DD, para já abrir preenchido. */
  currentDueAt: string | null;
}) {
  const [state, action] = useActionState<RescheduleRevisionState, FormData>(rescheduleRevision, {});
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.at) {
      formRef.current?.reset();
      setOpen(false);
    }
  }, [state.at]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-accent hover:underline">
        Alterar prazo
      </button>
    );
  }

  return (
    <form ref={formRef} action={action} className="space-y-2">
      <input type="hidden" name="revisionId" value={revisionId} />
      <div className="flex flex-wrap items-end gap-2">
        <input
          type="date"
          name="dueAt"
          required
          defaultValue={currentDueAt ?? undefined}
          aria-label="Novo prazo"
          className={inputClass + " w-auto"}
        />
        <input name="reason" placeholder="Motivo (opcional)" className={inputClass + " min-w-0 flex-1"} />
      </div>
      <div className="flex items-center gap-3">
        <Submit label="Salvar" pendingLabel="Salvando…" />
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink-faint hover:underline">
          Cancelar
        </button>
        {state.error ? <p className="text-sm text-red-600">{state.error}</p> : null}
      </div>
    </form>
  );
}


/** Entrega da emissão final direta ao cliente (após a aprovação). */
export function DeliverRevisionForm({
  revisionId,
  issueTypes = [],
  ready,
}: {
  revisionId: string;
  issueTypes?: { id: string; label: string; closesDocument: boolean }[];
  /** PDF e original anexados. */
  ready: boolean;
}) {
  const [state, formAction] = useActionState<TransitionState, FormData>(deliverRevision, {});
  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="revisionId" value={revisionId} />
      {issueTypes.length > 0 ? (
        <Field label="Tipo de emissão" hint="Código do selo do cliente (ex.: IFC — Para construção).">
          <select name="issueTypeId" required defaultValue="" className={inputClass}>
            <option value="" disabled>
              Escolha o tipo de emissão
            </option>
            {issueTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
                {t.closesDocument ? " (encerra o documento)" : ""}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <ActionDateField label="Entregue em" hint="Data da entrega ao cliente." />
      <Field label="Observação (opcional)">
        <textarea name="comment" rows={2} className={inputClass} />
      </Field>
      {!ready ? <p className="text-[13px] text-ink-soft">Anexe o PDF (lista de revisões) e o arquivo original para entregar.</p> : null}
      <Feedback state={state} okText="Emissão final entregue ao cliente." />
      <Submit label="Entregar ao cliente" pendingLabel="Entregando…" />
    </form>
  );
}
