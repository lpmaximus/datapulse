"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { Gavel, Printer, Trash2, X } from "lucide-react";
import { batchDocuments, type BatchState } from "@/app/actions/documents";
import { CLIENT_OPINION_GROUP, localDay, type AnalysisCodeLike } from "@/lib/documents";

const smallInput =
  "rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink focus:border-accent focus:outline-none";

function SubmitButton({ label, pending: pendingLabel, danger = false }: { label: string; pending: string; danger?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={
        danger
          ? "rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
          : "rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white hover:bg-accent/90 disabled:opacity-60"
      }
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

/**
 * Barra de ações sobre os documentos selecionados: imprimir, parecer em lote
 * (aprova / comenta / reprova / cancela, conforme o código) e excluir.
 * O servidor aplica as mesmas regras da ação individual em cada documento e
 * devolve os que foram pulados, com o motivo.
 */
export function DocumentBatchBar({
  ids,
  inReviewCount,
  analysisCodes,
  canDelete,
  onClear,
}: {
  ids: string[];
  /** Quantos dos selecionados estão com a revisão vigente em análise. */
  inReviewCount: number;
  /** Ausente: o usuário não registra parecer. */
  analysisCodes?: AnalysisCodeLike[];
  canDelete: boolean;
  onClear: () => void;
}) {
  const [mode, setMode] = useState<"none" | "analysis" | "delete">("none");
  const [state, formAction] = useActionState<BatchState, FormData>(batchDocuments, {});
  const [codeId, setCodeId] = useState("");
  const today = localDay(new Date());
  const n = ids.length;
  const plural = n === 1 ? "" : "s";
  const chosen = analysisCodes?.find((c) => c.id === codeId);
  const cancels = chosen?.effect === "CANCELS";

  // Concluída a ação, a seleção é limpa — o resultado continua visível.
  useEffect(() => {
    if (state.at) {
      setMode("none");
      onClear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.at]);

  const result =
    state.error || state.at ? (
      <div className="w-full text-xs">
        {state.error ? <p className="text-red-700">{state.error}</p> : null}
        {state.at ? (
          <p className="text-ink">
            {state.done} documento{state.done === 1 ? "" : "s"} atualizado{state.done === 1 ? "" : "s"}.
            {state.skipped?.length ? ` ${state.skipped.length} pulado${state.skipped.length === 1 ? "" : "s"}:` : ""}
          </p>
        ) : null}
        {state.skipped?.length ? (
          <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-ink-soft">
            {state.skipped.map((s, i) => (
              <li key={i}>
                <span className="font-medium text-ink">{s.label}</span> — {s.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    ) : null;

  if (n === 0) {
    return result ? (
      <div className="rounded-lg border border-line bg-canvas px-3 py-2">{result}</div>
    ) : null;
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm">
      <span className="font-medium text-ink">
        {n} documento{plural} selecionado{plural}
      </span>
      <a
        href={`/api/reports/documents?ids=${ids.join(",")}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 rounded-md bg-ink px-2.5 py-1 text-xs font-medium text-white hover:bg-ink/90"
      >
        <Printer size={13} />
        Imprimir lista
      </a>
      {analysisCodes && analysisCodes.length > 0 ? (
        <button
          type="button"
          onClick={() => setMode(mode === "analysis" ? "none" : "analysis")}
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
        >
          <Gavel size={13} />
          Dar parecer
        </button>
      ) : null}
      {canDelete ? (
        <button
          type="button"
          onClick={() => setMode(mode === "delete" ? "none" : "delete")}
          className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-surface px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
        >
          <Trash2 size={13} />
          Excluir
        </button>
      ) : null}
      <button
        type="button"
        onClick={onClear}
        className="inline-flex items-center gap-1 text-xs text-ink-faint hover:text-ink"
      >
        <X size={13} />
        Limpar seleção
      </button>

      {mode === "analysis" && analysisCodes ? (
        <form action={formAction} className="flex w-full flex-wrap items-end gap-2 border-t border-accent/20 pt-2">
          <input type="hidden" name="op" value="analysis" />
          {ids.map((id) => (
            <input key={id} type="hidden" name="documentId" value={id} />
          ))}
          <label className="flex flex-col gap-0.5 text-[11px] text-ink-soft">
            Parecer do cliente
            <select
              name="analysisCodeId"
              required
              value={codeId}
              onChange={(e) => setCodeId(e.target.value)}
              className={smallInput}
            >
              <option value="" disabled>
                Escolha…
              </option>
              {(["Aprova", "Comenta", "Cancela"] as const).map((group) => {
                const inGroup = analysisCodes.filter((c) => CLIENT_OPINION_GROUP[c.effect] === group);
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
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-ink-soft">
            Data do retorno
            <input type="date" name="occurredAt" defaultValue={today} max={today} required className={smallInput} />
          </label>
          <label className="flex min-w-[220px] flex-1 flex-col gap-0.5 text-[11px] text-ink-soft">
            {cancels ? "Motivo do cancelamento (obrigatório)" : "Justificativa / comentário (vale para todos)"}
            <input name="comment" required={cancels} className={smallInput} />
          </label>
          <SubmitButton label={`Aplicar a ${n}`} pending="Aplicando…" />
          <p className="w-full text-[11px] text-ink-faint">
            Vale só para revisão em análise ({inReviewCount} de {n}). As demais são puladas e listadas.
          </p>
        </form>
      ) : null}

      {mode === "delete" && canDelete ? (
        <form action={formAction} className="flex w-full flex-wrap items-center gap-2 border-t border-red-200 pt-2">
          <input type="hidden" name="op" value="delete" />
          <input type="hidden" name="confirm" value="EXCLUIR" />
          {ids.map((id) => (
            <input key={id} type="hidden" name="documentId" value={id} />
          ))}
          <p className="text-xs text-red-800">
            Excluir {n} documento{plural} com todas as revisões, histórico e PDFs. Não pode ser desfeito.
          </p>
          <SubmitButton label={`Confirmar exclusão de ${n}`} pending="Excluindo…" danger />
          <button type="button" onClick={() => setMode("none")} className="text-xs text-ink-faint hover:text-ink">
            Cancelar
          </button>
        </form>
      ) : null}

      {result}
    </div>
  );
}
