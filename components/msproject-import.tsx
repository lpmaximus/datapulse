"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { msProjectImport, type MsImportState } from "@/app/actions/msproject";
import { Button, inputClass } from "@/components/ui";

const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

function Buttons({ previewed }: { previewed: boolean }) {
  const { pending } = useFormStatus();
  return (
    <div className="flex gap-2">
      <Button type="submit" name="apply" value="0" variant="outline" disabled={pending}>
        {pending ? "Lendo…" : "Pré-visualizar"}
      </Button>
      <Button type="submit" name="apply" value="1" disabled={pending || !previewed}>
        {pending ? "Importando…" : "Importar"}
      </Button>
    </div>
  );
}

export function MsProjectImport({ projectId }: { projectId: string }) {
  const [state, action] = useActionState<MsImportState, FormData>(msProjectImport, {});
  const previewed = !!state.at && !state.applied && !state.error;
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="file" name="file" accept=".xml" required className={inputClass} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="createBaseline" /> Criar a linha de base do DataPulse a partir da linha de base 0 do Project
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="cancelMissing" /> Cancelar as linhas que vieram do Project e saíram do arquivo
        </label>
        <Buttons previewed={previewed} />
        <p className="text-xs text-ink-faint">
          Pré-visualize primeiro; para importar, mantenha o mesmo arquivo selecionado.
        </p>
      </form>

      {state.error ? <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}

      {state.at && !state.error ? (
        <div className={`space-y-3 rounded-lg border px-4 py-3 text-sm ${state.applied ? "border-green-200 bg-green-50" : "border-line bg-canvas"}`}>
          <p className="font-medium text-ink">
            {state.applied ? "Importado" : "Prévia"} — {state.fileName}
            {state.projectName ? ` · ${state.projectName}` : ""}
          </p>
          <p>
            {state.created} linha(s) nova(s) · {state.updated} atualizada(s) (pelo UID ou nome)
            {state.hasBaseline ? " · o arquivo tem linha de base 0" : " · sem linha de base no arquivo"}
          </p>
          {state.moved?.length ? (
            <details open={!state.applied}>
              <summary className="cursor-pointer text-ink-soft">{state.moved.length} término(s) mudam</summary>
              <ul className="mt-1 max-h-48 overflow-y-auto text-xs">
                {state.moved.map((m, i) => (
                  <li key={i}>{m.name}: {br(m.from)} → {br(m.to)}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {state.newRows?.length ? (
            <details>
              <summary className="cursor-pointer text-ink-soft">Linhas novas ({state.created})</summary>
              <ul className="mt-1 max-h-48 overflow-y-auto text-xs">{state.newRows.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </details>
          ) : null}
          {state.missing?.length ? (
            <details>
              <summary className="cursor-pointer text-amber-700">{state.missing.length} linha(s) vieram do Project e não estão no arquivo</summary>
              <ul className="mt-1 max-h-48 overflow-y-auto text-xs">{state.missing.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </details>
          ) : null}
          {state.warnings?.length ? (
            <details>
              <summary className="cursor-pointer text-amber-700">{state.warnings.length} aviso(s)</summary>
              <ul className="mt-1 max-h-48 overflow-y-auto text-xs">{state.warnings.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
