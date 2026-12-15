"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import clsx from "clsx";
import { ChevronDown, RefreshCw, Search } from "lucide-react";

/**
 * Barra de ações do quadro, no padrão do monday.com: ação principal,
 * busca que expande ao focar e atualizar. A busca escreve `?<searchParam>=` na URL (debounced) para o
 * Server Component da página refazer a query filtrada — sem duplicar os
 * dados no cliente.
 */
export function Toolbar({
  placeholder = "Pesquisar",
  searchParam = "q",
  leftSlot,
  rightSlot,
}: {
  placeholder?: string;
  searchParam?: string;
  /** Ação principal à esquerda (ex.: botão "Criar"), como no monday. */
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [value, setValue] = useState(searchParams.get(searchParam) ?? "");

  useEffect(() => {
    setValue(searchParams.get(searchParam) ?? "");
    // Só ao trocar de página — não queremos sobrescrever o que o usuário digita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  function push(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set(searchParam, next);
    else params.delete(searchParam);
    startTransition(() => {
      router.replace(params.size ? `${pathname}?${params}` : pathname);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1 py-3">
      {leftSlot ? <div className="mr-2 flex items-center">{leftSlot}</div> : null}

      <label className="group relative flex items-center">
        <Search
          size={15}
          className="pointer-events-none absolute left-2.5 text-ink-soft group-focus-within:text-accent"
        />
        <input
          value={value}
          placeholder={placeholder}
          aria-label="Pesquisar"
          onChange={(e) => {
            const v = e.currentTarget.value;
            setValue(v);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => push(v), 300);
          }}
          className={clsx(
            "h-[30px] rounded-lg border pl-8 pr-3 text-[13px] text-ink transition-[width,border-color,box-shadow] duration-[180ms] placeholder:text-ink-faint focus:outline-none",
            value
              ? "w-72 border-accent bg-surface shadow-[0_0_0_3px_rgba(37,99,235,0.18)]"
              : "w-40 border-line bg-surface shadow-xs hover:border-line-strong focus:w-72 focus:border-accent focus:shadow-[0_0_0_3px_rgba(37,99,235,0.18)]",
          )}
        />
      </label>

      <button
        type="button"
        aria-label="Atualizar"
        onClick={() => router.refresh()}
        className="flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
      >
        <RefreshCw size={14} className={clsx(pending && "animate-spin text-accent")} />
        Atualizar
      </button>

      {rightSlot ? <div className="ml-auto flex items-center gap-2">{rightSlot}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Colunas redimensionáveis (arrastar a borda do cabeçalho, como no Excel) */
/* ------------------------------------------------------------------ */

export const MIN_COL_WIDTH = 44;

interface ColumnWidthsCtx {
  get: (key: string) => number | undefined;
  set: (key: string, px: number) => void;
}

const ColumnWidthsContext = createContext<ColumnWidthsCtx | null>(null);

// `useLayoutEffect` não roda no servidor (Next.js avisa se for usado sem
// essa guarda); o efeito abaixo só faz sentido no cliente mesmo.
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Envolve um `<table>` e guarda a largura de cada coluna (por chave estável,
 * normalmente derivada do texto do cabeçalho) em `localStorage`, por
 * `id` da tabela — cada tabela do app lembra seus próprios ajustes.
 *
 * A tabela nasce em `table-layout: auto` (o navegador mede cada coluna pelo
 * conteúdo, exatamente como antes de existir redimensionamento). Assim que
 * monta — antes do navegador pintar a tela, então sem "pulo" visível — a
 * gente mede a largura natural de cada coluna e trava a tabela em
 * `table-layout: fixed` com essas larguras (ou as salvas em `localStorage`,
 * quando existirem). Sem essa medição, uma coluna sem `min-w-`/`w-` no
 * cabeçalho ficaria sem largura nenhuma sob `fixed`, e o navegador reparte o
 * espaço restante em partes iguais — ignorando o conteúdo.
 */
export function ResizableTable({
  id,
  className,
  children,
}: {
  /** Identificador estável da tabela (não muda por projeto/linha — só por "tipo" de tabela). */
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  const storageKey = `dp-colw2:${id}`;
  const tableRef = useRef<HTMLTableElement>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [laidOut, setLaidOut] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useIsomorphicLayoutEffect(() => {
    const table = tableRef.current;
    if (!table) return;

    let saved: Record<string, number> = {};
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) saved = JSON.parse(raw);
    } catch {
      // localStorage indisponível (modo privado, quota) — segue sem salvos.
    }

    // Mede a largura natural (ainda em table-layout: auto) de cada coluna
    // que não tem largura salva — respeita o conteúdo, como a tabela
    // sempre fez, e vira o ponto de partida do redimensionamento manual.
    const next: Record<string, number> = { ...saved };
    const headerRow = table.tHead?.rows[0];
    if (headerRow) {
      for (const cell of Array.from(headerRow.cells)) {
        const key = (cell as HTMLElement).dataset.colKey;
        if (!key || next[key] != null) continue;
        next[key] = Math.ceil(cell.getBoundingClientRect().width);
      }
    }

    setWidths(next);
    setLaidOut(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const ctx = useMemo<ColumnWidthsCtx>(
    () => ({
      get: (key) => widths[key],
      set: (key, px) => {
        setWidths((prev) => {
          const next = { ...prev, [key]: px };
          clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(() => {
            try {
              window.localStorage.setItem(storageKey, JSON.stringify(next));
            } catch {
              // idem — não é crítico persistir.
            }
          }, 200);
          return next;
        });
      },
    }),
    [widths, storageKey],
  );

  return (
    <ColumnWidthsContext.Provider value={ctx}>
      <table
        ref={tableRef}
        style={laidOut ? { tableLayout: "fixed" } : undefined}
        className={className}
      >
        {children}
      </table>
    </ColumnWidthsContext.Provider>
  );
}

function parseDefaultWidth(className?: string): number | undefined {
  if (!className) return undefined;
  const px = className.match(/w-\[(\d+)px\]/);
  if (px) return Number(px[1]);
  const n = className.match(/(?:^|\s)w-(\d+)(?:\s|$)/);
  if (n) return Number(n[1]) * 4;
  return undefined;
}

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "");
}

/**
 * A alça arrastável na borda direita de uma célula — arrasta e redimensiona
 * o elemento pai dela (via `style.width`) e avisa o valor final em
 * `onCommit`. Usada pelo `ResizableCell`/`Th` (dentro de um
 * `ResizableTable`) e, exportada, por qualquer outro par de campos lado a
 * lado que precise da mesma divisória arrastável (ex.: nº/nome do
 * documento no cadastro rápido).
 */
export function ColumnResizeHandle({
  onCommit,
  getStartWidth,
}: {
  onCommit: (px: number) => void;
  getStartWidth: (cell: HTMLElement) => number;
}) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionar coluna"
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const cell = e.currentTarget.parentElement as HTMLElement | null;
        if (!cell) return;
        const startX = e.clientX;
        const startWidth = getStartWidth(cell);
        const handle = e.currentTarget;
        handle.setPointerCapture(e.pointerId);

        function widthAt(ev: PointerEvent) {
          return Math.max(MIN_COL_WIDTH, Math.round(startWidth + (ev.clientX - startX)));
        }
        function onMove(ev: PointerEvent) {
          cell!.style.width = `${widthAt(ev)}px`;
        }
        function onUp(ev: PointerEvent) {
          onCommit(widthAt(ev));
          handle.removeEventListener("pointermove", onMove);
          handle.removeEventListener("pointerup", onUp);
        }
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onUp, { once: true });
      }}
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none select-none hover:bg-accent/60 active:bg-accent"
    />
  );
}

/**
 * Célula de cabeçalho genérica e redimensionável — usada pelo `Th` abaixo e
 * por tabelas que não usam `Th`/`Td` (ex.: grades com `<th>` cru), passando
 * `as="th"` e a própria classe visual.
 */
export function ResizableCell({
  as: As = "th",
  resizeKey,
  defaultWidth,
  resizable = true,
  className,
  children,
}: {
  as?: "th" | "td";
  /** Chave estável da coluna dentro da tabela. Sem ela, a célula não fica redimensionável. */
  resizeKey?: string;
  defaultWidth?: number;
  resizable?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const ctx = useContext(ColumnWidthsContext);
  const width = resizeKey ? ctx?.get(resizeKey) ?? defaultWidth : defaultWidth;
  const canResize = resizable && !!ctx && !!resizeKey;

  return (
    <As
      data-col-key={resizeKey || undefined}
      style={width != null ? { width } : undefined}
      className={clsx("relative overflow-hidden", className)}
    >
      {children}
      {canResize ? (
        <ColumnResizeHandle
          getStartWidth={(cell) => cell.getBoundingClientRect().width}
          onCommit={(px) => ctx!.set(resizeKey!, px)}
        />
      ) : null}
    </As>
  );
}

export function Th({
  children,
  align = "left",
  className,
  resizeKey,
  resizable = true,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  className?: string;
  /** Chave estável para lembrar a largura ajustada. Por padrão, deriva do texto do cabeçalho. */
  resizeKey?: string;
  /** false para colunas utilitárias (checkbox, ações) que não fazem sentido redimensionar. */
  resizable?: boolean;
}) {
  const key = resizeKey ?? (typeof children === "string" ? slugify(children) : undefined);

  return (
    <ResizableCell
      as="th"
      resizeKey={key}
      defaultWidth={parseDefaultWidth(className)}
      resizable={resizable}
      className={clsx(
        "whitespace-nowrap border-b border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-soft",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      <span className="block truncate">{children}</span>
    </ResizableCell>
  );
}

export function Td({
  children,
  align = "left",
  className,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  return (
    <td
      className={clsx(
        "overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2 text-[13px] text-ink",
        align === "right" ? "text-right tabular-nums" : "text-left",
        className,
      )}
    >
      {children}
    </td>
  );
}

/**
 * Checkbox de linha/cabeçalho. Sem `onChange` fica decorativa (uso original:
 * seleção em massa para quando houver ação em lote, ex. pausar vários
 * projetos — a caixa já existia para não redesenhar a tabela quando essa
 * ação chegasse). Com `onChange`, fica controlada: usada pela seleção em
 * massa de `document-board.tsx` ("Imprimir lista").
 */
export function RowCheckbox({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel,
}: {
  checked?: boolean;
  /** Cabeçalho "selecionar todos" quando só parte das linhas está marcada. */
  indeterminate?: boolean;
  onChange?: (checked: boolean) => void;
  ariaLabel?: string;
} = {}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  if (onChange) {
    return (
      <input
        ref={ref}
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked ?? false}
        onChange={(e) => onChange(e.target.checked)}
        onClick={(e) => e.stopPropagation()}
        className="h-3.5 w-3.5 rounded-[4px] border-line-strong accent-[#2563eb]"
      />
    );
  }

  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      className="h-3.5 w-3.5 rounded-[4px] border-line-strong accent-[#2563eb]"
    />
  );
}

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-st-done",
  PAUSED: "bg-st-gray",
  CLOSED: "bg-navy",
  ERROR: "bg-st-stuck",
  NEW: "bg-accent",
};

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Ativo",
  PAUSED: "Pausado",
  CLOSED: "Encerrado",
  ERROR: "Sem sinais",
  NEW: "Novo",
};

export function StatusDot({ status }: { status: keyof typeof STATUS_LABEL }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-body">
      <span className={clsx("h-1.5 w-1.5 rounded-full", STATUS_STYLE[status])} />
      {STATUS_LABEL[status]}
    </span>
  );
}

/**
 * Toggle ativar/pausar que se autossubmete via Server Action — replica o
 * comportamento do "Ativar/des" da tabela de referência sem exigir um
 * cliente de estado global.
 */
export function StatusToggle({
  action,
  id,
  fieldName,
  checked,
  disabled,
  extraFields,
}: {
  action: (formData: FormData) => void | Promise<void>;
  id: string;
  fieldName: string;
  checked: boolean;
  disabled?: boolean;
  /** Campos ocultos extras (ex.: discriminador de tabela). */
  extraFields?: Record<string, string>;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <form
      action={action}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const form = e.currentTarget;
        startTransition(() => {
          action(new FormData(form));
        });
      }}
    >
      <input type="hidden" name={fieldName} value={id} />
      {extraFields
        ? Object.entries(extraFields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))
        : null}
      <input
        type="checkbox"
        name="active"
        defaultChecked={checked}
        disabled={disabled || pending}
        className="dp-toggle"
      />
    </form>
  );
}

/** Linhas escondidas por padrão, com contador — igual ao grupo de "rascunhos". */
export function CollapsibleGroup({
  label,
  count,
  children,
  defaultOpen = false,
}: {
  label: string;
  count: number;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (count === 0) return null;

  return (
    <>
      <tr
        onClick={() => setOpen((v) => !v)}
        className="cursor-pointer border-b border-line transition-colors hover:bg-canvas"
      >
        <td colSpan={99} className="px-3 py-2.5 text-[13px] font-medium text-st-purple-fg">
          <span className="inline-flex items-center gap-1.5">
            <ChevronDown
              size={16}
              className={clsx("transition-transform", !open && "-rotate-90")}
            />
            Você tem {count} {label}
          </span>
        </td>
      </tr>
      {open ? children : null}
    </>
  );
}

/** Ações que só aparecem no hover da linha (padrão "Ver relatório / Editar / Duplicar"). */
export function RowActions({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-1 hidden items-center gap-3 text-xs text-accent group-hover:flex">
      {children}
    </div>
  );
}
