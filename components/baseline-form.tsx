"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { saveBaselineAction, type BaselineState } from "@/app/actions/baseline";
import { Button, inputClass } from "@/components/ui";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? "Salvando…" : label}</Button>;
}

export function BaselineForm({ projectId, next }: { projectId: string; next: number }) {
  const [state, action] = useActionState<BaselineState, FormData>(saveBaselineAction, {});
  return (
    <form action={action} key={state.at} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <label className="min-w-[260px] flex-1 text-xs text-ink-soft">
        {next === 0 ? "Observação (opcional)" : "Motivo da nova linha de base (obrigatório)"}
        <input name="reason" required={next > 0} placeholder={next === 0 ? "Linha de base inicial" : "Ex.: aditivo de escopo aprovado pelo cliente"} className={inputClass + " mt-1"} />
      </label>
      <Submit label={`Salvar LB${next}`} />
      {state.error ? <p className="w-full text-sm text-red-700">{state.error}</p> : null}
      {state.ok ? <p className="w-full text-sm text-green-700">{state.ok}</p> : null}
    </form>
  );
}
