import { ORIGIN_LABEL, originBreakdown, type MarkupOrigin } from "@/lib/markups";

const BAR: Record<MarkupOrigin, string> = {
  SELF_REVIEW: "bg-amber-400",
  VERIFICATION: "bg-indigo-500",
  CLIENT: "bg-red-500",
  AI: "bg-violet-500",
};

/**
 * Pendências por origem: quanto a autorrevisão e a verificação seguram antes
 * de o erro chegar ao cliente.
 */
export function OriginBreakdown({ byOrigin, title = "Onde as pendências foram achadas" }: { byOrigin: Record<MarkupOrigin, number>; title?: string }) {
  const rows = originBreakdown(byOrigin);
  const total = rows.reduce((n, r) => n + r.count, 0);
  if (total === 0) return null;
  const internal = rows.filter((r) => r.origin === "SELF_REVIEW" || r.origin === "VERIFICATION").reduce((n, r) => n + r.count, 0);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">{title}</p>
        <p className="text-xs text-ink-soft">
          {total} pendência(s) · {Math.round((internal / total) * 100)}% achadas antes do cliente
        </p>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-canvas">
        {rows.map((r) =>
          r.count ? <div key={r.origin} className={BAR[r.origin]} style={{ width: `${(r.count / total) * 100}%` }} title={`${ORIGIN_LABEL[r.origin]}: ${r.count}`} /> : null,
        )}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
        {rows.map((r) => (
          <li key={r.origin} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${BAR[r.origin]}`} />
            {ORIGIN_LABEL[r.origin]} <span className="font-medium text-ink">{r.count}</span> ({r.pct}%)
          </li>
        ))}
      </ul>
    </div>
  );
}
