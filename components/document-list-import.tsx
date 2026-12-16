"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { FileSpreadsheet, Download, Upload } from "lucide-react";
import { importDocumentList, type DocumentListImportState } from "@/app/actions/document-list-import";
import { DOCUMENT_LIST_LABELS } from "@/lib/parse-document-list";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
    >
      <Upload size={14} />
      {pending ? "Importando…" : "Importar documentos"}
    </button>
  );
}

/** Botão "Importar lista" que abre um painel com o upload da LD em XLSX. */
export function DocumentListImport({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<DocumentListImportState, FormData>(importDocumentList, {});

  return (
    <div className="px-4 pb-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm text-ink-soft hover:border-accent hover:text-accent"
      >
        <FileSpreadsheet size={14} />
        Importar lista (XLSX)
      </button>

      {open ? (
        <div className="mt-3 space-y-3 rounded-lg border border-line bg-canvas p-4">
          <p className="text-sm text-ink-soft">
            Cadastre vários documentos de uma vez a partir da lista padronizada. Colunas: Nº do cliente, Nº da
            projetista (ao menos um dos dois), Descrição (obrigatória), Disciplina, Tipo, Formato, Folhas, Rev.,
            Prazo e Observações. Documentos que já existem no projeto (mesma descrição e um dos códigos igual)
            são pulados.
          </p>
          <a
            href="/api/templates/lista-documentos"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
          >
            <Download size={14} /> Baixar modelo .xlsx
          </a>
          <form action={action} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="projectId" value={projectId} />
            <input
              type="file"
              name="file"
              accept=".xlsx,.xlsm"
              required
              className="text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-sm"
            />
            <Submit />
          </form>

          {state.error ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
          ) : null}
          {state.ok ? (
            <div className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
              {state.created} documento(s) cadastrado(s)
              {state.skippedExisting ? `, ${state.skippedExisting} já existiam` : ""}.
              {state.warnings && state.warnings.length > 0 ? (
                <details className="mt-1 text-xs text-yellow-700">
                  <summary className="cursor-pointer">{state.warnings.length} aviso(s)</summary>
                  <ul className="mt-1 space-y-0.5">
                    {state.warnings.slice(0, 30).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}
          {state.detectedColumns ? (
            <details className="text-xs text-ink-soft">
              <summary className="cursor-pointer">Colunas reconhecidas</summary>
              <ul className="mt-1 grid gap-0.5 sm:grid-cols-3">
                {Object.entries(state.detectedColumns).map(([f, c]) => (
                  <li key={f}>
                    {DOCUMENT_LIST_LABELS[f] ?? f}: <span className={c ? "text-ink" : "italic"}>{c ?? "não encontrada"}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
