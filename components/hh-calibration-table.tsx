import clsx from "clsx";
import type { CalibrationResult } from "@/lib/hh-calibration";
import { MIN_SAMPLE_DOCS } from "@/lib/hh-calibration";

const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/** HH medido por A1 (horas apontadas contra documentos emitidos) × fator configurado. */
export function HHCalibrationTable({ result, configured }: { result: CalibrationResult; configured: number }) {
  if (!result.total) {
    return (
      <p className="text-sm text-ink-faint">
        Sem horas apontadas contra documentos emitidos ainda. Quando a equipe apontar horas no documento (Horas › vincular
        ao documento), o HH real por A1 aparece aqui para comparar com o fator de {nf.format(configured)} HH.
      </p>
    );
  }
  const rows = [...result.rows, result.total];
  return (
    <div className="space-y-2">
      <table className="w-full text-sm">
        <thead className="text-xs text-ink-faint">
          <tr>
            <th className="py-1 text-left">Disciplina</th>
            <th className="py-1 text-right">Documentos</th>
            <th className="py-1 text-right">A1 eq</th>
            <th className="py-1 text-right">HH apontado</th>
            <th className="py-1 text-right">HH por A1</th>
            <th className="py-1 text-right">vs. {nf.format(configured)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.discipline} className={clsx("border-t border-line", r.discipline === "Total" && "font-semibold")}>
              <td className="py-1">{r.discipline}</td>
              <td className="py-1 text-right tabular-nums">{r.documents}</td>
              <td className="py-1 text-right tabular-nums">{nf.format(r.a1)}</td>
              <td className="py-1 text-right tabular-nums">{nf.format(r.hours)}</td>
              <td className="py-1 text-right tabular-nums">{nf.format(r.hhPerA1)}</td>
              <td className={clsx("py-1 text-right tabular-nums", Math.abs(r.deltaPct) >= 15 ? (r.deltaPct > 0 ? "text-st-stuck" : "text-teal-700") : "text-ink-soft")}>
                {r.deltaPct > 0 ? "+" : ""}
                {nf.format(r.deltaPct)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-ink-faint">
        Só documentos já emitidos, com formato e horas apontadas.
        {result.skipped ? ` ${result.skipped} documento(s) com horas ficaram de fora (sem formato ou ainda em produção).` : ""}
        {result.enough
          ? " Amostra suficiente: se a diferença se mantiver, ajuste o HH por A1 em Prazos e avanço."
          : ` Amostra pequena (menos de ${MIN_SAMPLE_DOCS} documentos): use como indicação, não para mudar o fator.`}
      </p>
    </div>
  );
}
