import clsx from "clsx";
import { BAND_LABEL, driBand } from "@/lib/dri";

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={clsx(
        "rounded-xl border border-line bg-surface p-5 shadow-xs",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Rótulo de seção: 11px em maiúsculas + dica "o que contém — como está ordenado". */
export function SectionTitle({
  children,
  hint,
}: {
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-4">
      <h2 className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-soft">
        {children}
      </h2>
      {hint ? <span className="text-xs text-ink-faint">{hint}</span> : null}
    </div>
  );
}

const BAND_CLASS: Record<string, string> = {
  low: "bg-st-done-bg text-st-done-fg ring-st-done/30",
  watch: "bg-st-yellow-bg text-st-yellow-fg ring-st-yellow/40",
  high: "bg-st-alert-bg text-st-alert-fg ring-st-alert/30",
  critical: "bg-st-stuck-bg text-st-stuck-fg ring-st-stuck/30",
};

export function DRIBadge({
  score,
  showLabel = true,
}: {
  score: number;
  showLabel?: boolean;
}) {
  const band = driBand(score);
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-[9px] py-[3px] ring-1 ring-inset",
        BAND_CLASS[band],
      )}
    >
      <span className="font-mono text-[13px] font-semibold tabular-nums">{score.toFixed(1)}</span>
      {showLabel ? <span className="text-xs font-normal">{BAND_LABEL[band]}</span> : null}
    </span>
  );
}

export function Bar({ value }: { value: number }) {
  const band = driBand(value);
  const color = {
    low: "bg-st-done",
    watch: "bg-st-yellow",
    high: "bg-st-alert",
    critical: "bg-st-stuck",
  }[band];
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunken">
      <div
        className={clsx("h-full rounded-full transition-[width] duration-[180ms]", color)}
        style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
      />
    </div>
  );
}

/**
 * Botão: primário (azul), outline/secundário (branco com borda), ghost,
 * danger e dark (navy). Altura 34, raio 8; clique desce 0,5px.
 */
export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "outline" | "secondary" | "danger" | "dark";
  size?: "sm" | "md" | "lg";
}) {
  return (
    <button
      {...props}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border font-medium tracking-[-0.005em] transition-[background-color,border-color,color,transform] duration-[120ms] active:translate-y-[0.5px] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:transform-none",
        size === "sm" && "h-7 px-2.5 text-xs",
        size === "md" && "min-h-[34px] px-3.5 py-1.5 text-[13px]",
        size === "lg" && "h-10 px-[18px] text-sm",
        variant === "primary" &&
          "border-transparent bg-accent text-white shadow-[var(--shadow-xs),inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-accent-strong",
        (variant === "outline" || variant === "secondary") &&
          "border-line bg-surface text-ink shadow-xs hover:border-line-strong hover:bg-canvas",
        variant === "ghost" && "border-transparent text-ink-soft hover:bg-sunken hover:text-ink",
        variant === "danger" && "border-transparent bg-st-stuck text-white shadow-xs hover:bg-red-600",
        variant === "dark" && "border-transparent bg-navy text-white shadow-xs hover:bg-navy-800",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  // flex-col + mt-auto no controle: em grids/flex de altura esticada
  // (o padrão sem items-end), um campo vizinho com hint fica mais alto —
  // isso gruda o campo (select/input) sempre no rodapé do rótulo, então
  // todos os controles da linha ficam alinhados entre si, com ou sem hint.
  return (
    <label className="flex h-full flex-col gap-1.5">
      <span className="block text-[13px] font-medium text-ink">{label}</span>
      {hint ? <span className="block text-xs text-ink-faint">{hint}</span> : null}
      <div className="mt-auto">{children}</div>
    </label>
  );
}

export const inputClass =
  "w-full rounded-xl border border-line bg-surface shadow-xs px-3 py-2 text-[13px] text-ink shadow-xs transition-[border-color,box-shadow] duration-[120ms] placeholder:text-ink-faint focus:border-accent focus:shadow-[0_0_0_3px_rgba(37,99,235,0.18)] focus:outline-none disabled:bg-sunken disabled:text-ink-soft";

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-line-strong bg-canvas px-4 py-8 text-center text-[13px] text-ink-soft">
      {children}
    </p>
  );
}

export function Chip({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "accent";
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-4",
        tone === "accent"
          ? "border-accent-soft bg-accent-subtle text-accent-strong"
          : "border-line bg-surface text-ink-soft",
      )}
    >
      {children}
    </span>
  );
}

const CRITICALITY_LABEL: Record<string, string> = {
  LOW: "Baixa",
  MEDIUM: "Média",
  HIGH: "Alta",
  CRITICAL: "Crítica",
};

export function CriticalityChip({ value }: { value: string }) {
  return <PriorityMark value={value} label={CRITICALITY_LABEL[value] ?? value} />;
}

/* ------------------------------------------------------------------ */
/* Status em pílula suave — padrão do design system                    */
/* ------------------------------------------------------------------ */

/** Tons de status. A chave é a mesma classe sólida usada nos mapas de cor. */
const SOFT: Record<string, { pill: string; dot: string; fill: string }> = {
  "bg-st-done": { pill: "bg-st-done-bg text-st-done-fg", dot: "bg-st-done", fill: "bg-st-done" },
  "bg-st-working": { pill: "bg-st-working-bg text-st-working-fg", dot: "bg-st-working", fill: "bg-st-working" },
  "bg-st-stuck": { pill: "bg-st-stuck-bg text-st-stuck-fg", dot: "bg-st-stuck", fill: "bg-st-stuck" },
  "bg-st-alert": { pill: "bg-st-alert-bg text-st-alert-fg", dot: "bg-st-alert", fill: "bg-st-alert" },
  "bg-st-blue": { pill: "bg-st-blue-bg text-st-blue-fg", dot: "bg-st-blue", fill: "bg-st-blue" },
  "bg-st-purple": { pill: "bg-st-purple-bg text-st-purple-fg", dot: "bg-st-purple", fill: "bg-st-purple" },
  "bg-st-gray": { pill: "bg-st-gray-bg text-st-gray-fg", dot: "bg-st-gray", fill: "bg-st-gray" },
  "bg-st-cancelled": { pill: "bg-st-cancelled-bg text-st-cancelled-fg", dot: "bg-st-cancelled", fill: "bg-st-cancelled" },
  "bg-st-dark": { pill: "bg-st-dark-bg text-st-dark-fg", dot: "bg-st-dark", fill: "bg-st-dark" },
  "bg-st-yellow": { pill: "bg-st-yellow-bg text-st-yellow-fg", dot: "bg-st-yellow", fill: "bg-st-yellow" },
  "bg-st-production": { pill: "bg-st-production-bg text-st-production-fg", dot: "bg-st-production", fill: "bg-st-production" },
};

/**
 * Pílula de status: fundo tingido + texto escuro do mesmo tom + ponto de 6px.
 * `tone` é a classe sólida do mapa de cores (ex.: "bg-st-done").
 * `fill` centraliza a pílula na célula da tabela (substitui o bloco sólido).
 */
export function StatusPill({
  tone,
  children,
  fill = false,
  progress,
  strike = false,
  title,
}: {
  tone: string;
  children: React.ReactNode;
  fill?: boolean;
  /** 0–100: faixa de avanço por trás do texto. */
  progress?: number;
  strike?: boolean;
  title?: string;
}) {
  const t = SOFT[tone] ?? SOFT["bg-st-gray"];
  const pill = (
    <span
      title={title}
      className={clsx(
        "relative inline-flex items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md py-[3px] pl-[7px] pr-2 text-xs font-medium leading-4",
        t.pill,
        strike && "line-through",
      )}
    >
      {progress != null ? (
        <span
          aria-hidden
          className={clsx("absolute inset-y-0 left-0 opacity-[0.16]", t.fill)}
          style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
        />
      ) : null}
      <span aria-hidden className={clsx("relative h-1.5 w-1.5 shrink-0 rounded-full", t.dot)} />
      <span className="relative">{children}</span>
    </span>
  );
  if (!fill) return pill;
  return <span className="flex h-full min-h-9 w-full items-center justify-center px-1.5">{pill}</span>;
}

const PRIORITY_LEVEL: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
const PRIORITY_BAR: Record<string, string> = {
  LOW: "bg-pr-low",
  MEDIUM: "bg-pr-medium",
  HIGH: "bg-pr-high",
  CRITICAL: "bg-pr-critical",
};

/** Prioridade: barras ascendentes na escala azul → navy (nunca a cor de status). */
export function PriorityMark({
  value,
  label,
  fill = false,
}: {
  value: string;
  label: React.ReactNode;
  fill?: boolean;
}) {
  const level = PRIORITY_LEVEL[value] ?? 2;
  const bar = PRIORITY_BAR[value] ?? PRIORITY_BAR.MEDIUM;
  const mark = (
    <span className="inline-flex items-center gap-[7px] whitespace-nowrap text-xs font-medium text-ink-body">
      <span aria-hidden className="inline-flex h-3 items-end gap-0.5">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={clsx("w-[3px] rounded-[1px]", i <= level ? bar : "bg-line")}
            style={{ height: 3 + i * 2.25 }}
          />
        ))}
      </span>
      {label}
    </span>
  );
  if (!fill) return mark;
  return <span className="flex h-full min-h-9 w-full items-center justify-center px-1.5">{mark}</span>;
}
