import { Trash2 } from "lucide-react";
import { removeHoliday, toggleProjectHoliday } from "@/app/actions/deadline-settings";

export interface HolidayItem {
  id: string;
  date: string;
  name: string;
  projectId: string | null;
  excluded: boolean;
}

const fmt = (iso: string) => {
  const [y, m, d] = iso.split("-");
  const dow = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(iso + "T00:00:00Z").getUTCDay()];
  return `${d}/${m}/${y} (${dow})`;
};

/**
 * Lista de dias não úteis. Na organização: remover. No projeto: os da
 * organização podem ser desconsiderados (e reconsiderados) e os do próprio
 * projeto removidos.
 */
export function HolidayList({ rows, projectId }: { rows: HolidayItem[]; projectId?: string }) {
  const orgRows = rows.filter((r) => r.projectId === null);
  const own = rows.filter((r) => r.projectId !== null && !r.excluded);
  const excluded = new Set(rows.filter((r) => r.projectId !== null && r.excluded).map((r) => r.date));
  const all = [
    ...orgRows.map((r) => ({ ...r, origin: "org" as const, off: projectId ? excluded.has(r.date) : false })),
    ...own.map((r) => ({ ...r, origin: "project" as const, off: false })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  if (all.length === 0) return <p className="text-sm text-ink-faint">Nenhuma data cadastrada.</p>;

  return (
    <table className="w-full text-sm">
      <tbody>
        {all.map((r) => (
          <tr key={r.id} className="border-b border-line last:border-0">
            <td className={`w-44 py-1.5 tabular-nums ${r.off ? "text-ink-faint line-through" : ""}`}>{fmt(r.date)}</td>
            <td className={`py-1.5 ${r.off ? "text-ink-faint line-through" : ""}`}>
              {r.name}
              {projectId && r.origin === "project" ? <span className="ml-2 text-xs text-accent">só neste projeto</span> : null}
            </td>
            <td className="w-40 py-1.5 text-right">
              {projectId && r.origin === "org" ? (
                <form action={toggleProjectHoliday}>
                  <input type="hidden" name="projectId" value={projectId} />
                  <input type="hidden" name="date" value={r.date} />
                  <input type="hidden" name="name" value={r.name} />
                  <button className="text-xs text-ink-soft hover:text-accent">{r.off ? "Voltar a considerar" : "Não considerar"}</button>
                </form>
              ) : (
                <form action={removeHoliday}>
                  <input type="hidden" name="holidayId" value={r.id} />
                  <button title="Remover" className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-red-700">
                    <Trash2 size={13} /> Remover
                  </button>
                </form>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
