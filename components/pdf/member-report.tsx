import React from "react";
import { Text, View } from "@react-pdf/renderer";
import type { DueSituation, MemberDocRow, MemberReport } from "@/lib/member-report";
import {
  COLORS,
  Kpi,
  Pill,
  ReportDocument,
  RevisionStatusPill,
  SectionTitle,
  s,
  Table,
  fmtDate,
} from "./pdf-kit";

const FLOW_LABEL = { all: "Fluxos aberto e fechado", open: "Somente fluxo aberto", closed: "Somente fluxo fechado" };

function SituationPill({ situation }: { situation: DueSituation }) {
  if (situation === "LATE") return <Pill label="Atrasado" fg={COLORS.crit} bg={COLORS.critBg} />;
  if (situation === "ON_TIME") return <Pill label="Em dia" fg={COLORS.ok} bg={COLORS.okBg} />;
  return <Text style={{ color: COLORS.faint }}>Sem prazo</Text>;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Demandas por membro da equipe: projeto > pacote > documentos, separados em
 * fluxo aberto e fechado, com situação de prazo (atrasado / em dia) e dias de
 * atraso. Um membro por seção; ordem: mais atrasos em aberto primeiro.
 */
export function MemberReportPdf({ report }: { report: MemberReport }) {
  const t = report.totals;
  return (
    <ReportDocument
      docTitle="Demandas por membro da equipe"
      title="Demandas por membro da equipe"
      subtitle={`${FLOW_LABEL[report.flow]} - ${plural(report.members.length, "membro", "membros")}`}
      generatedAt={report.generatedAt}
      orientation="landscape"
    >
      <View style={[s.kpiRow, { marginTop: 2 }]} wrap={false}>
        <Kpi value={String(t.open)} label="Em fluxo aberto" />
        <Kpi value={String(t.openLate)} label="Abertos atrasados" />
        <Kpi value={String(t.openOnTime)} label="Abertos em dia" />
        <Kpi value={String(t.closed)} label="Fechados" />
        <Kpi value={String(t.closedLate)} label="Fechados com atraso" />
      </View>
      <Text style={{ fontSize: 8, color: COLORS.faint, marginTop: 6 }}>
        Atraso em dias de calendário. Aberto: vencimento já passou. Fechado: aprovado depois do
        vencimento. Cancelado e sem prazo não entram na conta de atraso.
      </Text>

      {report.members.length === 0 ? (
        <Text style={{ fontSize: 9, color: COLORS.soft, marginTop: 12 }}>
          Nenhuma demanda encontrada para este filtro.
        </Text>
      ) : null}

      {report.members.map((m) => (
        <View key={m.memberId}>
          <SectionTitle
            hint={`${plural(m.counts.open, "aberto", "abertos")} (${m.counts.openLate} atrasado${
              m.counts.openLate === 1 ? "" : "s"
            }${m.maxDaysLate > 0 ? `, maior atraso ${plural(m.maxDaysLate, "dia", "dias")}` : ""}) - ${plural(
              m.counts.closed,
              "fechado",
              "fechados",
            )}${m.counts.closedLate ? ` (${m.counts.closedLate} com atraso)` : ""}`}
          >
            {m.memberName}
          </SectionTitle>

          {m.projects.map((p) => (
            <View key={p.projectId} style={{ marginBottom: 8 }}>
              <Text style={{ fontSize: 9, fontWeight: 700, color: COLORS.ink, marginBottom: 2 }}>
                {p.projectOsNumber ? `${p.projectOsNumber} - ` : ""}
                {p.projectName}
              </Text>
              <Table
                columns={[
                  { header: "Pacote", w: 2.2, render: (d: MemberDocRow) => d.packageName ?? "Sem pacote" },
                  {
                    header: "Documento",
                    w: 4,
                    render: (d: MemberDocRow) => `${d.documentNumber ? d.documentNumber + " - " : ""}${d.documentName}`,
                  },
                  { header: "Rev.", w: 0.7, render: (d: MemberDocRow) => d.revisionName },
                  { header: "Status", w: 1.8, render: (d: MemberDocRow) => <RevisionStatusPill status={d.status} /> },
                  { header: "Fluxo", w: 1, render: (d: MemberDocRow) => (d.flow === "OPEN" ? "Aberto" : "Fechado") },
                  { header: "Vencimento", w: 1.3, render: (d: MemberDocRow) => fmtDate(d.dueAt) },
                  { header: "Situação", w: 1.2, render: (d: MemberDocRow) => <SituationPill situation={d.situation} /> },
                  {
                    header: "Dias de atraso",
                    w: 1,
                    align: "right",
                    render: (d: MemberDocRow) => (
                      <Text style={{ color: d.daysLate > 0 ? COLORS.crit : COLORS.faint }}>
                        {d.daysLate > 0 ? String(d.daysLate) : "-"}
                      </Text>
                    ),
                  },
                ]}
                rows={p.packages.flatMap((pk) =>
                  pk.docs.map((d) => ({ ...d, packageName: pk.packageName })),
                )}
                keyOf={(d: MemberDocRow) => d.revisionId}
              />
            </View>
          ))}
        </View>
      ))}
    </ReportDocument>
  );
}
