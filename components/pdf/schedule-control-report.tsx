import React from "react";
import { Line, Path, Svg, Text, View } from "@react-pdf/renderer";
import type { SCurveView } from "@/lib/server/s-curve-service";
import type { CalibrationResult } from "@/lib/hh-calibration";
import { COLORS, Kpi, ReportDocument, SectionTitle, Table, fmtDate, fmtNum, s } from "./pdf-kit";

export interface ControlActivityRow {
  name: string;
  finish: Date | null;
  baselineFinish: Date | null;
  totalFloat: number | null;
  critical: boolean;
  progress: number;
  dri: number | null;
}

const SERIES = [
  { key: "plannedPct", label: "Planejado (LB)", color: "#2563eb", dash: undefined },
  { key: "earnedPct", label: "Realizado físico", color: "#0d9488", dash: undefined },
  { key: "actualPct", label: "HH apontado", color: "#f59e0b", dash: undefined },
  { key: "trendPct", label: "Tendência", color: "#0d9488", dash: "3,2" },
] as const;

function Curve({ view, width = 515, height = 170 }: { view: SCurveView; width?: number; height?: number }) {
  const pts = view.points;
  if (pts.length < 2) return <Text style={{ fontSize: 8, color: COLORS.faint }}>Sem dados suficientes para a curva.</Text>;
  const pad = 18;
  const w = width - pad * 2;
  const h = height - pad * 2;
  const max = Math.max(100, ...pts.flatMap((p) => [p.plannedPct ?? 0, p.earnedPct ?? 0, p.actualPct ?? 0, p.trendPct ?? 0]));
  const x = (i: number) => pad + (w * i) / (pts.length - 1);
  const y = (v: number) => pad + h - (h * v) / max;
  const yDri = (v: number) => pad + h - (h * v) / 100;
  const path = (key: (typeof SERIES)[number]["key"]) => {
    let d = "";
    pts.forEach((p, i) => {
      const v = p[key];
      if (v == null) return;
      d += `${d ? "L" : "M"} ${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
    });
    return d;
  };
  let dri = "";
  pts.forEach((p, i) => {
    if (p.dri == null) return;
    dri += `${dri ? "L" : "M"} ${x(i).toFixed(1)} ${yDri(p.dri).toFixed(1)} `;
  });
  return (
    <View>
      <Svg width={width} height={height}>
        {[0, 25, 50, 75, 100].map((t) => (
          <Line key={t} x1={pad} x2={width - pad} y1={y(t)} y2={y(t)} stroke={COLORS.line} strokeWidth={0.5} />
        ))}
        {SERIES.map((ser) => {
          const d = path(ser.key);
          return d ? <Path key={ser.key} d={d} stroke={ser.color} strokeWidth={1.4} strokeDasharray={ser.dash} fill="none" /> : null;
        })}
        {dri ? <Path d={dri} stroke="#8b5cf6" strokeWidth={1} fill="none" /> : null}
      </Svg>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 2 }}>
        {[...SERIES.map((x) => ({ label: x.label, color: x.color })), { label: "DRI (0–100)", color: "#8b5cf6" }].map((l) => (
          <View key={l.label} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            <View style={{ width: 8, height: 2, backgroundColor: l.color }} />
            <Text style={{ fontSize: 7, color: COLORS.soft }}>{l.label}</Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", width }}>
        <Text style={{ fontSize: 7, color: COLORS.faint }}>{pts[0].date.split("-").reverse().join("/")}</Text>
        <Text style={{ fontSize: 7, color: COLORS.faint }}>{pts[pts.length - 1].date.split("-").reverse().join("/")}</Text>
      </View>
    </View>
  );
}

/** Relatório semanal de controle de prazos: curva S × DRI, indicadores, atividades críticas e calibração. */
export function ScheduleControlPdf({
  projectName,
  view,
  critical,
  calibration,
  generatedAt,
}: {
  projectName: string;
  view: SCurveView;
  critical: ControlActivityRow[];
  calibration: CalibrationResult;
  generatedAt: Date;
}) {
  const i = view.indicators;
  const lastDri = [...view.points].reverse().find((p) => p.dri != null)?.dri ?? null;
  return (
    <ReportDocument
      docTitle={`Controle de prazos - ${projectName}`}
      title={projectName}
      subtitle={`Controle de prazos · LB${view.activeBaseline ?? "—"} · Emitiu ${view.issuedPct}% / Aprovou 100% · ${fmtNum(view.hhPerA1)} HH por A1`}
      generatedAt={generatedAt}
    >
      <View style={s.kpiRow} wrap={false}>
        <Kpi value={`${fmtNum(i.plannedPct)}%`} label="Planejado hoje" note={`${fmtNum(i.plannedHH)} de ${fmtNum(i.bac)} HH`} />
        <Kpi value={`${fmtNum(i.earnedPct)}%`} label="Realizado físico" note={`desvio ${i.deviationPP > 0 ? "+" : ""}${fmtNum(i.deviationPP)} p.p.`} color={i.deviationPP < 0 ? COLORS.crit : undefined} />
        <Kpi value={i.spi == null ? "-" : i.spi.toFixed(2)} label="IDP (prazo)" color={i.spi != null && i.spi < 0.9 ? COLORS.crit : undefined} />
        <Kpi value={i.cpi == null ? "-" : i.cpi.toFixed(2)} label="IDC (produtividade)" note={`${fmtNum(i.actualHH)} HH apontados`} />
        <Kpi value={lastDri == null ? "-" : fmtNum(lastDri)} label="DRI do projeto" />
      </View>
      <View style={[s.kpiRow, { marginTop: 4 }]} wrap={false}>
        <Kpi value={fmtDate(i.baselineFinish)} label="Término na LB" />
        <Kpi value={fmtDate(i.trendFinish)} label="Término tendência" color={i.finishSlipDays != null && i.finishSlipDays > 0 ? COLORS.crit : undefined} />
        <Kpi value={i.finishSlipDays == null ? "-" : `${i.finishSlipDays > 0 ? "+" : ""}${i.finishSlipDays} d`} label="Desvio de término (dias úteis)" />
      </View>

      <SectionTitle hint="% do orçamento da linha de base; DRI na mesma escala 0–100">Curva S × DRI</SectionTitle>
      <Curve view={view} />
      {view.unlinkedDocs || view.estimatedWeights ? (
        <Text style={[s.hint, { marginTop: 4 }]}>
          {view.unlinkedDocs ? `${view.unlinkedDocs} documento(s) sem atividade fora da curva. ` : ""}
          {view.estimatedWeights ? `${view.estimatedWeights} atividade(s) sem HH pesam pela duração.` : ""}
        </Text>
      ) : null}

      <SectionTitle hint="Caminho crítico e atividades sem folga (zero ou negativa), em aberto">Atividades críticas</SectionTitle>
      <Table
        columns={[
          { header: "Atividade", w: 5, render: (r) => r.name },
          { header: "Término LB", w: 1.6, render: (r) => fmtDate(r.baselineFinish) },
          { header: "Término previsto", w: 1.6, render: (r) => fmtDate(r.finish) },
          { header: "Folga", w: 1, align: "right", render: (r) => (r.totalFloat == null ? "-" : `${r.totalFloat} d`) },
          { header: "Avanço", w: 1, align: "right", render: (r) => `${r.progress}%` },
          { header: "DRI", w: 1, align: "right", render: (r) => (r.dri == null ? "-" : fmtNum(r.dri)) },
        ]}
        rows={critical}
        keyOf={(r, i) => `${r.name}-${i}`}
        empty="Nenhuma atividade crítica em aberto."
      />

      <SectionTitle hint="Horas apontadas contra documentos emitidos">Calibração do HH por A1</SectionTitle>
      {calibration.total ? (
        <Table
          columns={[
            { header: "Disciplina", w: 3, render: (r) => r.discipline },
            { header: "Docs", w: 1, align: "right", render: (r) => String(r.documents) },
            { header: "A1 eq", w: 1, align: "right", render: (r) => fmtNum(r.a1) },
            { header: "HH", w: 1, align: "right", render: (r) => fmtNum(r.hours) },
            { header: "HH/A1", w: 1, align: "right", render: (r) => fmtNum(r.hhPerA1) },
            { header: `vs. ${fmtNum(view.hhPerA1)}`, w: 1, align: "right", render: (r) => `${r.deltaPct > 0 ? "+" : ""}${fmtNum(r.deltaPct)}%` },
          ]}
          rows={[...calibration.rows, calibration.total]}
          keyOf={(r) => r.discipline}
        />
      ) : (
        <Text style={s.hint}>Sem horas apontadas contra documentos emitidos.</Text>
      )}
    </ReportDocument>
  );
}
