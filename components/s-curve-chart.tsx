"use client";

import { useState } from "react";
import { CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CurvePointS } from "@/lib/s-curve";

const fmtDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const NAMES: Record<string, string> = {
  planned: "Planejado (LB)",
  earned: "Realizado físico",
  actual: "HH apontado",
  trend: "Tendência",
  dri: "DRI",
};

/** Curva S (% do orçamento da LB ou HH) com o DRI no eixo da direita. */
export function SCurveChart({ data, today }: { data: CurvePointS[]; today: string }) {
  const [unit, setUnit] = useState<"pct" | "hh">("pct");
  if (data.length < 2) {
    return <p className="py-10 text-center text-sm text-ink-faint">Sem dados suficientes para a curva.</p>;
  }
  const k = (s: string) => (unit === "pct" ? `${s}Pct` : s);
  return (
    <div>
      <div className="mb-2 flex justify-end gap-1 text-xs">
        {(["pct", "hh"] as const).map((u) => (
          <button
            key={u}
            onClick={() => setUnit(u)}
            className={`rounded border px-2 py-0.5 ${unit === u ? "border-accent bg-accent-soft/40 text-accent" : "border-line text-ink-soft"}`}
          >
            {u === "pct" ? "% da LB" : "HH"}
          </button>
        ))}
      </div>
      <div className="h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={28} />
            <YAxis yAxisId="l" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} unit={unit === "pct" ? "%" : ""} width={48} />
            <YAxis yAxisId="r" orientation="right" domain={[0, 100]} tick={{ fill: "#c4b5fd", fontSize: 11 }} axisLine={false} tickLine={false} width={32} />
            <ReferenceLine yAxisId="l" x={today} stroke="#64748b" strokeDasharray="3 3" label={{ value: "hoje", fill: "#64748b", fontSize: 10, position: "top" }} />
            <Tooltip
              contentStyle={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 12 }}
              labelFormatter={(l: string) => fmtDay(l)}
              formatter={(v: number, name: string) => {
                const base = name.replace("Pct", "");
                const label = NAMES[base] ?? name;
                if (base === "dri") return [v.toFixed(1), label];
                return [unit === "pct" ? `${v.toFixed(1)}%` : `${v.toFixed(0)} HH`, label];
              }}
            />
            <Legend formatter={(v: string) => NAMES[v.replace("Pct", "")] ?? v} wrapperStyle={{ fontSize: 12 }} />
            <Line yAxisId="l" type="monotone" dataKey={k("planned")} stroke="#2563eb" strokeWidth={2} dot={false} connectNulls />
            <Line yAxisId="l" type="monotone" dataKey={k("earned")} stroke="#0d9488" strokeWidth={2.5} dot={false} connectNulls />
            <Line yAxisId="l" type="monotone" dataKey={k("actual")} stroke="#f59e0b" strokeWidth={1.5} dot={false} connectNulls />
            <Line yAxisId="l" type="monotone" dataKey={k("trend")} stroke="#0d9488" strokeDasharray="5 4" strokeWidth={1.5} dot={false} connectNulls />
            <Line yAxisId="r" type="stepAfter" dataKey="dri" stroke="#8b5cf6" strokeWidth={1.5} dot={false} connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
