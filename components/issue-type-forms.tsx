"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  createIssueType,
  updateIssueType,
  toggleIssueType,
  seedIssueTypes,
  type IssueTypeState,
} from "@/app/actions/issue-types";
import { Button, Field, inputClass } from "@/components/ui";
import { Td, RowActions, StatusToggle } from "@/components/table-ui";
import { DEFAULT_ISSUE_TYPES } from "@/lib/revision-lifecycle";

export interface IssueTypeRowData {
  id: string;
  code: string;
  description: string;
  closesDocument: boolean;
  phases: string[];
  documentTypes: string[];
  sortOrder: number;
  isActive: boolean;
  _count: { revisions: number };
}

function Feedback({ state }: { state: IssueTypeState }) {
  if (!state.error) return null;
  return <p className="text-[13px] text-st-stuck-fg">{state.error}</p>;
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="px-3 py-1.5 text-xs">
      {pending ? "Salvando…" : label}
    </Button>
  );
}

/** Campos comuns ao cadastro e à edição. */
function IssueTypeFields({ t }: { t?: IssueTypeRowData }) {
  const restricted = t?.phases ?? [];
  const has = (p: string) => restricted.length === 0 || restricted.includes(p);
  return (
    <>
      <Field label="Código">
        <input name="code" required maxLength={12} defaultValue={t?.code ?? ""} placeholder="IFA" className={inputClass} />
      </Field>
      <Field label="Descrição">
        <input name="description" required maxLength={120} defaultValue={t?.description ?? ""} placeholder="Para aprovação" className={inputClass} />
      </Field>
      <Field label="Vale nas fases" hint="As duas marcadas = sem restrição">
        <div className="flex gap-4 py-1.5 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="phases" value="ALPHA" defaultChecked={has("ALPHA")} /> Alfabética
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="phases" value="NUMERIC" defaultChecked={has("NUMERIC")} /> Numérica
          </label>
        </div>
      </Field>
      <Field label="Só para os tipos de documento" hint="Separados por vírgula. Vazio = todos">
        <input name="documentTypes" defaultValue={t?.documentTypes.join(", ") ?? ""} placeholder="Desenho, Memorial" className={inputClass} />
      </Field>
      <Field label="Ordem">
        <input name="sortOrder" type="number" defaultValue={t?.sortOrder ?? 0} className={`${inputClass} w-20!`} />
      </Field>
      <label className="flex items-center gap-1.5 self-center text-sm">
        <input type="checkbox" name="closesDocument" defaultChecked={t?.closesDocument ?? false} /> Encerra o documento
      </label>
    </>
  );
}

export function IssueTypeCreateForm({ clientId }: { clientId: string }) {
  const [state, action] = useActionState<IssueTypeState, FormData>(createIssueType, {});
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (state.ok) setKey((k) => k + 1);
  }, [state]);
  return (
    <form key={key} action={action} className="grid gap-3 sm:grid-cols-3 sm:items-end">
      <input type="hidden" name="clientId" value={clientId} />
      <IssueTypeFields />
      <div className="flex items-center gap-3 sm:col-span-3">
        <SubmitButton label="Adicionar tipo" />
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function IssueTypeSeedForm({ clientId }: { clientId: string }) {
  const [state, action] = useActionState<IssueTypeState, FormData>(seedIssueTypes, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="clientId" value={clientId} />
      <p className="text-sm text-ink-soft">
        Este cliente ainda não tem tipos de emissão. Carregue a lista inicial e ajuste ao selo do cliente:{" "}
        <span className="text-ink">{DEFAULT_ISSUE_TYPES.map((t) => t.code).join(", ")}</span>.
      </p>
      <div className="flex items-center gap-3">
        <SubmitButton label="Carregar lista inicial" />
        <Feedback state={state} />
      </div>
    </form>
  );
}

function restrictionText(t: IssueTypeRowData): string {
  const parts: string[] = [];
  if (t.phases.length === 1) parts.push(t.phases[0] === "ALPHA" ? "só alfabética" : "só numérica");
  if (t.documentTypes.length) parts.push(`só ${t.documentTypes.join(", ")}`);
  return parts.join(" · ") || "todas as fases e tipos";
}

export function IssueTypeRow({ t }: { t: IssueTypeRowData }) {
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState<IssueTypeState, FormData>(updateIssueType, {});
  useEffect(() => {
    if (state.ok) setEditing(false);
  }, [state]);

  if (editing) {
    return (
      <tr className="border-b border-line bg-canvas/40 last:border-0">
        <td colSpan={5} className="px-3 py-2">
          <form action={action} className="grid gap-3 py-1 sm:grid-cols-3 sm:items-end">
            <input type="hidden" name="id" value={t.id} />
            <IssueTypeFields t={t} />
            <div className="flex items-center gap-3 sm:col-span-3">
              <SubmitButton label="Salvar" />
              <button type="button" onClick={() => setEditing(false)} className="text-xs text-ink-soft hover:text-ink">
                Cancelar
              </button>
              <Feedback state={state} />
            </div>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr className="group border-b border-line last:border-0 hover:bg-canvas/60">
      <Td>
        <StatusToggle action={toggleIssueType} id={t.id} fieldName="id" checked={t.isActive} />
      </Td>
      <Td className="font-medium">
        {t.code}
        <RowActions>
          <button type="button" onClick={() => setEditing(true)}>
            Editar
          </button>
        </RowActions>
      </Td>
      <Td>
        {t.description}
        {t.closesDocument ? (
          <span className="ml-2 rounded bg-st-stuck-bg px-1.5 py-0.5 text-[11px] text-st-stuck-fg">encerra o documento</span>
        ) : null}
      </Td>
      <Td className="text-ink-faint">{restrictionText(t)}</Td>
      <Td align="right">{t._count.revisions}</Td>
    </tr>
  );
}
