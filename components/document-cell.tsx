"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { updateDocumentCell, type DocumentCellField } from "@/app/actions/documents";

/**
 * Edição na própria linha da lista, como numa planilha: o campo parece texto
 * até o mouse passar por cima, grava sozinho ao sair da célula (Enter também
 * grava, Esc desfaz) e volta ao valor anterior se o servidor recusar. É o
 * mesmo cadastro da tela do documento — só o campo editado é gravado.
 */
function useCell(documentId: string, field: DocumentCellField) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save(value: string, revert: () => void) {
    setError(null);
    start(async () => {
      const fd = new FormData();
      fd.set("documentId", documentId);
      fd.set("field", field);
      fd.set("value", value);
      const result = await updateDocumentCell(fd);
      if (result.error) {
        setError(result.error);
        revert();
        return;
      }
      // O resto da tela depende do valor novo (soma em A1, totais do grupo).
      router.refresh();
    });
  }

  return { save, pending, error };
}

const FIELD =
  "w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-1 text-sm text-ink hover:border-line focus:border-accent focus:bg-surface focus:outline-none";

function tone(pending: boolean, error: string | null) {
  return clsx(pending && "opacity-50", error && "border-red-400! bg-red-50");
}

/** Recusado pelo servidor: o campo volta ao valor anterior e diz por quê. */
function withError(field: React.ReactNode, error: string | null) {
  if (!error) return field;
  return (
    <span className="block">
      {field}
      <span className="block truncate text-[11px] text-red-700" title={error}>
        {error}
      </span>
    </span>
  );
}

export function CellText({
  documentId,
  field,
  value,
  label,
  placeholder,
  className,
}: {
  documentId: string;
  field: DocumentCellField;
  value: string | null;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const { save, pending, error } = useCell(documentId, field);
  const original = value ?? "";

  return withError(
    <input
      ref={ref}
      defaultValue={original}
      aria-label={label}
      title={error ?? label}
      aria-invalid={error ? true : undefined}
      placeholder={placeholder ?? "—"}
      className={clsx(FIELD, tone(pending, error), className)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.currentTarget.value = original;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (next === original) return;
        save(next, () => {
          if (ref.current) ref.current.value = original;
        });
      }}
    />,
    error,
  );
}

export function CellNumber({
  documentId,
  field,
  value,
  label,
  min = 1,
  className,
}: {
  documentId: string;
  field: DocumentCellField;
  value: number;
  label: string;
  min?: number;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const { save, pending, error } = useCell(documentId, field);
  const original = String(value);

  return withError(
    <input
      ref={ref}
      type="number"
      min={min}
      step={1}
      defaultValue={original}
      aria-label={label}
      title={error ?? label}
      aria-invalid={error ? true : undefined}
      className={clsx(FIELD, "text-center tabular-nums", tone(pending, error), className)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.currentTarget.value = original;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (next === original) return;
        save(next, () => {
          if (ref.current) ref.current.value = original;
        });
      }}
    />,
    error,
  );
}

export function CellSelect({
  documentId,
  field,
  value,
  label,
  options,
  empty = "—",
  className,
}: {
  documentId: string;
  field: DocumentCellField;
  value: string | null;
  label: string;
  options: { value: string; label: string }[];
  /** Texto da opção vazia. */
  empty?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSelectElement>(null);
  const { save, pending, error } = useCell(documentId, field);
  const original = value ?? "";

  return withError(
    <select
      ref={ref}
      defaultValue={original}
      aria-label={label}
      title={error ?? label}
      aria-invalid={error ? true : undefined}
      className={clsx(FIELD, "cursor-pointer", tone(pending, error), className)}
      onChange={(e) => {
        const next = e.currentTarget.value;
        if (next === original) return;
        save(next, () => {
          if (ref.current) ref.current.value = original;
        });
      }}
    >
      <option value="">{empty}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>,
    error,
  );
}
