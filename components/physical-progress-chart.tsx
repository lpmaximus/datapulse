"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CurvePoint } from "@/lib/physical-progress";

const fmtDay = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};

/** Curva realizada do avanço físico (documentos), em %. */
export function PhysicalProgressChart({ data }: { data: CurvePoint[] }) {
  if (data.length < 2) {
    return (
      <p className="py-10 text-center text-sm text-ink-faint">
        A curva aparece depois da primeira emissão de documento para análise.
      </p>
    );
  }
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
          <CartesianGrid stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis domain={[0, 100]} tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} unit="%" />
          <Tooltip
            contentStyle={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 12 }}
            labelFormatter={(l: string) => fmtDay(l)}
            formatter={(v: number, name: string) =>
              name === "pct" ? [`${v.toFixed(1)}%`, "Realizado"] : [`${v.toFixed(0)} HH`, "HH agregado"]
            }
          />
          <Line type="stepAfter" dataKey="pct" stroke="#0d9488" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
