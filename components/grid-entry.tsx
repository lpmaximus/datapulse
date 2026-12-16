"use client";

import clsx from "clsx";
import { Plus, X } from "lucide-react";

/**
 * Peças da linha de entrada "estilo planilha": cada campo vive numa célula da
 * própria tabela, alinhado à coluna que vai preencher. O <form> fica escondido
 * na primeira célula e os campos apontam para ele pelo atributo `form`, o que
 * permite Enter em qualquer célula gravar a linha (um <form> não pode envolver
 * <td>s).
 */
export const cellInput =
  "block w-full min-w-0 bg-transparent px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:bg-surface focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent";

export function EntryCell({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return <td className={clsx("border-r border-line p-0 last:border-r-0", className)}>{children}</td>;
}

/** Célula vazia — coluna que não se preenche na entrada (status, avanço…). */
export function EntryBlank() {
  return (
    <EntryCell>
      <span className="block px-3 py-2 text-center text-sm text-ink-faint">—</span>
    </EntryCell>
  );
}

export function EntryAddButton({
  formId,
  pending,
  label = "Cadastrar",
}: {
  formId: string;
  pending: boolean;
  label?: string;
}) {
  return (
    <button
      type="submit"
      form={formId}
      disabled={pending}
      title="Adicionar (Enter)"
      className="m-1 flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
    >
      <Plus size={14} />
      {pending ? "…" : label}
    </button>
  );
}

/**
 * Barra de ações da linha de entrada, numa linha própria logo abaixo dela e
 * ocupando a largura toda da tabela. Fica fora das colunas de propósito: as
 * larguras de coluna são travadas (e lembradas) pelo ResizableTable, e botão
 * dentro de uma coluna estreita acabava cortado ou espremido sobre o campo.
 */
export function EntryActions({
  formId,
  pending,
  onCancel,
  submitLabel = "Cadastrar",
  extra,
}: {
  formId: string;
  pending: boolean;
  onCancel: () => void;
  submitLabel?: string;
  /** Campos da entrada que não têm coluna na tabela (ex.: o pacote). */
  extra?: React.ReactNode;
}) {
  return (
    <tr className="border-b border-line bg-accent-soft/20">
      <td colSpan={99} className="px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            type="submit"
            form={formId}
            disabled={pending}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-sm font-medium text-white shadow-xs hover:opacity-90 disabled:opacity-50"
          >
            <Plus size={15} />
            {pending ? "Gravando…" : submitLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm text-ink-soft hover:border-red-300 hover:bg-red-50 hover:text-red-700"
          >
            <X size={15} />
            Cancelar
          </button>
          {extra ? <div className="ml-2 flex items-center gap-2">{extra}</div> : null}
          <span className="ml-auto text-xs text-ink-faint">Enter grava · Esc cancela</span>
        </div>
      </td>
    </tr>
  );
}

/** Linha de mensagem sob a entrada: erro ou confirmação. */
export function EntryFeedback({ error, ok }: { error?: string; ok?: string }) {
  if (!error && !ok) return null;
  return (
    <tr>
      <td colSpan={99} className="px-4 py-1.5 text-sm">
        {error ? <span className="text-red-700">{error}</span> : <span className="text-green-700">{ok}</span>}
      </td>
    </tr>
  );
}

/** Marca a linha de entrada: fundo levemente tingido e ícone no lugar do checkbox. */
export const entryRowClass = "border-b border-dashed border-line-strong bg-accent-soft/20";

/**
 * Última linha da tabela: o botão que cria uma linha nova. Só ele aparece até
 * o usuário querer cadastrar — nada de formulário ocupando a tela.
 */
export function AddRowTrigger({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <tr className="border-b border-line">
      <td colSpan={99} className="p-0">
        <button
          type="button"
          onClick={onClick}
          className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-ink-soft hover:bg-canvas hover:text-accent"
        >
          <Plus size={14} />
          {label}
        </button>
      </td>
    </tr>
  );
}

export function EntryCancel({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Cancelar (Esc)"
      aria-label="Cancelar"
      className="m-1 mx-auto flex h-8 w-8 items-center justify-center rounded-md border border-line text-ink-soft hover:border-red-300 hover:bg-red-50 hover:text-red-700"
    >
      <X size={15} />
    </button>
  );
}

/** Esc dentro da linha de entrada cancela o cadastro. */
export function onEntryKeyDown(cancel: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.key === "Escape") cancel();
  };
}
