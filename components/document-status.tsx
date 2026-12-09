import clsx from "clsx";
import { StatusPill } from "@/components/ui";
import {
  PRODUCTION_LABEL,
  STATUS_LABEL,
  revisionStatusLabel,
  type DocumentStatus,
} from "@/lib/documents";

/** Status de exibição: os do banco mais "Em produção" (rascunho sem pacote). */
export type DisplayStatus = DocumentStatus | "PRODUCTION";

const PRODUCTION_COLOR = "bg-st-production";

/**
 * Tom de cor por status. A pílula suave usa o par -bg/-fg do mesmo tom; a
 * barra de distribuição no rodapé dos grupos usa a cor sólida.
 */
export const STATUS_COLOR: Record<DocumentStatus, string> = {
  DRAFT: "bg-st-blue",
  IN_REVIEW: "bg-st-working",
  APPROVED: "bg-st-done",
  COMMENTED: "bg-st-purple",
  REJECTED: "bg-st-stuck",
  SUPERSEDED: "bg-st-gray",
  CANCELLED: "bg-st-dark",
};

/** Ordem de leitura na barra de distribuição: do encerrado ao travado. */
export const STATUS_ORDER: DisplayStatus[] = [
  "APPROVED",
  "IN_REVIEW",
  "DRAFT",
  "PRODUCTION",
  "COMMENTED",
  "REJECTED",
  "SUPERSEDED",
  "CANCELLED",
];

export function DocumentStatusChip({
  status,
  inProduction = false,
  fill = false,
  progress,
}: {
  status: DocumentStatus;
  /** Rascunho sem pacote: mostra "Em produção" em vez de "Emitida". */
  inProduction?: boolean;
  /** Centraliza a pílula na célula da tabela. */
  fill?: boolean;
  /** Avanço da produção (0–100); só aparece no selo "Em produção". */
  progress?: number;
}) {
  const showProgress = status === "DRAFT" && inProduction && progress != null;
  const tone =
    status === "DRAFT" && inProduction ? PRODUCTION_COLOR : STATUS_COLOR[status] ?? STATUS_COLOR.DRAFT;
  return (
    <StatusPill
      tone={tone}
      fill={fill}
      strike={status === "CANCELLED"}
      progress={showProgress ? progress : undefined}
      title={showProgress ? `Em produção — ${progress}% elaborado` : undefined}
    >
      {revisionStatusLabel(status, inProduction)}
      {showProgress ? <span className="tabular-nums"> · {progress}%</span> : null}
    </StatusPill>
  );
}

/** Destaque para documento parado além do razoável. */
export function StuckBadge({ days }: { days: number | null }) {
  if (days == null || days < 7) return null;
  return (
    <span
      title={`Em análise há ${days} dia(s)`}
      className={clsx(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        days >= 21
          ? "bg-st-stuck-bg text-st-stuck-fg ring-st-stuck/25"
          : "bg-st-alert-bg text-st-alert-fg ring-st-alert/25",
      )}
    >
      parado há {days} dia(s)
    </span>
  );
}

/** Barra segmentada com a proporção de cada status — rodapé do grupo. */
export function StatusDistribution({ statuses }: { statuses: DisplayStatus[] }) {
  if (statuses.length === 0) {
    return <span className="block h-2 w-full rounded-full bg-sunken" />;
  }
  const counts = new Map<DisplayStatus, number>();
  for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);

  return (
    <span className="flex h-2 w-full gap-px overflow-hidden rounded-full">
      {STATUS_ORDER.filter((s) => counts.has(s)).map((s) => {
        const n = counts.get(s)!;
        return (
          <span
            key={s}
            title={`${s === "PRODUCTION" ? PRODUCTION_LABEL : STATUS_LABEL[s]}: ${n} (${Math.round((n / statuses.length) * 100)}%)`}
            className={clsx("h-full", s === "PRODUCTION" ? PRODUCTION_COLOR : STATUS_COLOR[s])}
            style={{ width: `${(n / statuses.length) * 100}%` }}
          />
        );
      })}
    </span>
  );
}
