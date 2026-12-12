"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { saveChecklistTemplate, type CycleState } from "@/app/actions/internal-review";
import { Button, Field, inputClass } from "@/components/ui";

function Save() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="px-3 py-1.5 text-xs">
      {pending ? "Salvando…" : "Salvar checklist"}
    </Button>
  );
}

/** Um checklist: tipo de documento (vazio = padrão) e itens, um por linha. */
export function ChecklistForm({
  documentType,
  items,
  fixedType,
  typeOptions = [],
}: {
  documentType: string;
  items: string[];
  /** Tipo já gravado: não muda (para trocar, crie outro e apague este). */
  fixedType?: boolean;
  typeOptions?: string[];
}) {
  const [state, action] = useActionState<CycleState, FormData>(saveChecklistTemplate, {});
  return (
    <form action={action} className="space-y-3">
      {fixedType ? (
        <input type="hidden" name="documentType" value={documentType} />
      ) : (
        <Field label="Tipo de documento" hint="O mesmo texto do campo Tipo do documento. Vazio = checklist padrão.">
          <input name="documentType" list="checklist-doc-types" defaultValue={documentType} className={inputClass} />
          <datalist id="checklist-doc-types">
            {typeOptions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
      )}
      <Field label="Itens" hint="Um por linha. Deixe vazio e salve para apagar o checklist.">
        <textarea name="items" rows={Math.max(4, items.length + 1)} defaultValue={items.join("\n")} className={inputClass} />
      </Field>
      <div className="flex items-center gap-3">
        <Save />
        {state.ok ? <span className="text-xs text-green-700">Salvo.</span> : null}
        {state.error ? <span className="text-xs text-st-stuck-fg">{state.error}</span> : null}
      </div>
    </form>
  );
}
