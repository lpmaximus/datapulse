"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { createDocument, type DocumentFormState } from "@/app/actions/documents";
import {
  AddRowTrigger,
  EntryActions,
  EntryBlank,
  EntryCell,
  EntryFeedback,
  cellInput,
  entryRowClass,
  onEntryKeyDown,
} from "@/components/grid-entry";
import { PackageSelect } from "@/components/package-select";
import { SHEET_FORMATS } from "@/lib/documents";
import { ColumnResizeHandle, MIN_COL_WIDTH } from "@/components/table-ui";
import type { DisciplineRow, PackageOption, ProjectOption } from "@/types/models";

/** Largura do campo Nº do documento, lembrada por navegador — mesmo padrão
 * de persistência das colunas de tabela (dp-colw2:), só que para essa
 * divisão interna (nº | nome) dentro da coluna "Documento". */
const NUMBER_WIDTH_KEY = "dp-colw2:document-quick-add-number";
const DEFAULT_NUMBER_WIDTH = 128; // era w-32 (8rem) fixo, agora é só o ponto de partida

function useNumberFieldWidth(): [number, (px: number) => void] {
  const [width, setWidth] = useState(DEFAULT_NUMBER_WIDTH);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(NUMBER_WIDTH_KEY);
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed) && parsed > 0) setWidth(parsed);
    } catch {
      // localStorage indisponível — segue com o padrão.
    }
  }, []);
  function commit(px: number) {
    const next = Math.max(MIN_COL_WIDTH, Math.round(px));
    setWidth(next);
    try {
      window.localStorage.setItem(NUMBER_WIDTH_KEY, String(next));
    } catch {
      // idem — não é crítico persistir.
    }
  }
  return [width, commit];
}

export interface DocumentQuickAddConfig {
  /** Dentro de um projeto ele já é conhecido. */
  projectId?: string;
  /** Na visão geral o projeto é escolhido na própria linha. */
  projects?: ProjectOption[];
  /** Pacotes de revisão (Tarefas) onde o documento pode ser emitido — obrigatório escolher um. */
  packages: PackageOption[];
  disciplines: DisciplineRow[];
  /** Empresas (projetistas) e pessoas dos campos novos da linha. */
  designFirms?: { id: string; name: string }[];
  people?: { id: string; name: string }[];
}

/**
 * Linha de entrada no fim da lista de documentos, como uma linha em branco de
 * planilha: nº e nome na coluna Documento, projeto, disciplina, revisão e prazo
 * cada um na sua coluna. Enter grava, a linha se limpa e o foco volta para o nº.
 * Projeto e disciplina ficam — quem digita uma lista costuma repeti-los.
 * O que faltar (empresa, emissor, link) se completa na tela do documento.
 */
export function DocumentQuickAdd(props: DocumentQuickAddConfig & { showProject: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <AddRowTrigger label="Novo documento" onClick={() => setOpen(true)} />;
  return <DocumentEntryRow {...props} onClose={() => setOpen(false)} />;
}

function DocumentEntryRow({
  projectId,
  projects,
  packages,
  disciplines,
  designFirms = [],
  people = [],
  showProject,
  onClose,
}: DocumentQuickAddConfig & { showProject: boolean; onClose: () => void }) {
  const formId = useId();
  const [state, action, pending] = useActionState<DocumentFormState, FormData>(createDocument, {});
  const rowRef = useRef<HTMLTableRowElement>(null);
  const [numberWidth, setNumberWidth] = useNumberFieldWidth();

  // Gravou: a linha vira registro da lista e a de entrada se fecha.
  useEffect(() => {
    if (state.at) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.at]);

  useEffect(() => {
    rowRef.current?.querySelector<HTMLInputElement>('[name="clientNumber"]')?.focus();
  }, []);

  return (
    <>
      <tr ref={rowRef} className={entryRowClass} onKeyDown={onEntryKeyDown(onClose)}>
        <EntryCell className="w-10 text-center">
          <form id={formId} action={action} className="hidden">
            {!showProject ? <input type="hidden" name="projectId" value={projectId ?? ""} /> : null}
          </form>
          <Plus size={14} className="mx-auto text-ink-faint" aria-hidden />
        </EntryCell>

        <EntryCell>
          <div className="flex">
            <div className="relative shrink-0" style={{ width: numberWidth }}>
              <div className="flex">
                <input
                  form={formId}
                  name="clientNumber"
                  aria-label="Nº do cliente"
                  placeholder="Nº cliente"
                  title="Nº do cliente (informe ao menos um dos dois códigos)"
                  className={cellInput + " w-1/2 min-w-0 border-r border-line"}
                />
                <input
                  form={formId}
                  name="number"
                  aria-label="Nº da projetista"
                  placeholder="Nº projetista"
                  title="Nº da projetista"
                  className={cellInput + " w-1/2 min-w-0 border-r border-line"}
                />
              </div>
              <ColumnResizeHandle
                getStartWidth={(cell) => cell.getBoundingClientRect().width}
                onCommit={setNumberWidth}
              />
            </div>
            <input
              form={formId}
              name="name"
              required
              aria-label="Nome do documento"
              placeholder="Novo documento — digite e tecle Enter"
              className={cellInput + " flex-1"}
            />
          </div>
        </EntryCell>

        {showProject ? (
          <EntryCell>
            <select form={formId} name="projectId" required defaultValue="" aria-label="Projeto" className={cellInput}>
              <option value="">Projeto…</option>
              {(projects ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.osNumber ? `${p.osNumber} — ` : ""}
                  {p.name}
                </option>
              ))}
            </select>
          </EntryCell>
        ) : null}

        <EntryCell>
          <input
            form={formId}
            name="type"
            aria-label="Tipo do documento"
            placeholder="Tipo"
            className={cellInput}
          />
        </EntryCell>

        <EntryCell>
          <select form={formId} name="disciplineId" defaultValue="" aria-label="Disciplina" className={cellInput}>
            <option value="">—</option>
            {disciplines.map((d) => (
              <option key={d.id} value={d.id}>
                {d.tag}
              </option>
            ))}
          </select>
        </EntryCell>

        <EntryCell>
          <div className="flex items-center">
            <select
              form={formId}
              name="sheetFormat"
              defaultValue=""
              aria-label="Formato da folha"
              className={cellInput + " min-w-[72px] flex-1"}
            >
              <option value="">—</option>
              {SHEET_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <span className="shrink-0 px-1.5 text-sm text-ink-faint" aria-hidden>
              ×
            </span>
            <input
              form={formId}
              type="number"
              name="sheetCount"
              min={1}
              step={1}
              defaultValue={1}
              aria-label="Quantidade de folhas"
              title="Quantidade de folhas"
              className={cellInput + " w-24! min-w-[72px] shrink-0 text-center tabular-nums"}
            />
          </div>
        </EntryCell>

        <EntryCell>
          <input
            form={formId}
            name="revisionName"
            defaultValue="A"
            aria-label="Revisão inicial"
            className={cellInput + " w-20! shrink-0 text-center font-mono text-xs"}
          />
        </EntryCell>

        <EntryBlank />
        <EntryBlank />

        <EntryCell>
          <select form={formId} name="designFirmId" defaultValue="" aria-label="Empresa (projetista)" className={cellInput}>
            <option value="">Empresa…</option>
            {designFirms.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </EntryCell>

        <EntryCell>
          <select form={formId} name="responsibleId" defaultValue="" aria-label="Responsável" className={cellInput}>
            <option value="">Responsável…</option>
            {people.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </EntryCell>

        <EntryBlank />

        <EntryCell>
          <input
            form={formId}
            type="date"
            name="dueAt"
            aria-label="Prazo (produção, se sem pacote; 1ª análise, se no pacote)"
            className={cellInput}
          />
        </EntryCell>
        <EntryCell />
      </tr>
      <EntryActions
        formId={formId}
        pending={pending}
        onCancel={onClose}
        extra={
          <label className="flex items-center gap-1.5 text-xs text-ink-soft">
            Pacote
            <PackageSelect
              form={formId}
              packages={packages}
              showProject={showProject}
              className="h-8 rounded-md border border-line bg-surface px-2 text-sm text-ink"
              required={false}
            />
          </label>
        }
      />
      <EntryFeedback error={state.error} />
    </>
  );
}
