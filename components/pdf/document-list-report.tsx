import React from "react";
import { Text, View } from "@react-pdf/renderer";
import type { DocumentTableRow, RevisionRow } from "@/types/models";
import {
  a1Equivalent,
  formatA1,
  primaryDocumentCode,
  secondaryDocumentCode,
  sumA1Equivalent,
} from "@/lib/documents";
import {
  COLORS,
  Kpi,
  ReportDocument,
  RevisionStatusPill,
  SectionTitle,
  Table,
  fmtDate,
  s,
} from "./pdf-kit";

/** Revisão vigente = a de maior sequência (mesma regra de document-board.tsx). */
function currentRevision(doc: DocumentTableRow): RevisionRow | null {
  return doc.revisions[0] ?? null;
}

/** Status que encerram o trâmite do documento (mesma regra de document-board.tsx). */
const CLOSED_STATUSES = new Set(["APPROVED", "SUPERSEDED", "CANCELLED"]);

/**
 * Lista de documentos escolhidos à mão no quadro (seleção em massa,
 * "Imprimir lista"). Uma tabela só, na ordem em que foram selecionados —
 * sem os grupos/rodapés do quadro na tela, que não fazem sentido para uma
 * lista avulsa.
 */
export function DocumentListReportPdf({
  documents,
  missingCount,
  generatedAt,
}: {
  documents: DocumentTableRow[];
  /** Ids selecionados que não vieram: excluídos ou fora do que o usuário vê. */
  missingCount: number;
  generatedAt: Date;
}) {
  const a1 = sumA1Equivalent(documents);
  const openCount = documents.filter((d) => {
    const rev = currentRevision(d);
    return !rev || !CLOSED_STATUSES.has(rev.status);
  }).length;

  return (
    <ReportDocument
      docTitle="Lista de documentos"
      title="Lista de documentos"
      subtitle={`${documents.length} documento${documents.length === 1 ? "" : "s"} selecionado${documents.length === 1 ? "" : "s"}`}
      generatedAt={generatedAt}
      orientation="landscape"
    >
      <View style={[s.kpiRow, { marginTop: 2 }]} wrap={false}>
        <Kpi value={String(documents.length)} label="Documentos na lista" />
        <Kpi value={String(openCount)} label="Em andamento" />
        <Kpi value={String(documents.length - openCount)} label="Concluídos" />
        <Kpi
          value={`${formatA1(a1.total)} A1`}
          label="Soma em A1 equivalente"
          note={a1.missing > 0 ? `${a1.missing} sem formato` : undefined}
        />
      </View>

      {missingCount > 0 ? (
        <Text style={{ fontSize: 8, color: COLORS.faint, marginTop: 6 }}>
          {missingCount} documento{missingCount === 1 ? "" : "s"} da seleção não aparece
          {missingCount === 1 ? "" : "m"} aqui: excluído(s) ou fora do que você tem acesso a ver.
        </Text>
      ) : null}

      <SectionTitle hint="Revisão vigente de cada documento.">Documentos</SectionTitle>
      <Table
        columns={[
          {
            header: "Documento",
            w: 4.2,
            render: (d: DocumentTableRow) => {
              const code = primaryDocumentCode(d);
              const proj = secondaryDocumentCode(d);
              return `${code ? code + " - " : ""}${d.name}${proj ? ` (proj.: ${proj})` : ""}`;
            },
          },
          { header: "Projeto", w: 2.4, render: (d: DocumentTableRow) => d.project.name },
          { header: "Disc.", w: 0.9, render: (d: DocumentTableRow) => d.discipline?.tag ?? "-" },
          {
            header: "Formato",
            w: 1.8,
            render: (d: DocumentTableRow) =>
              d.sheetFormat
                ? `${d.sheetFormat}${d.sheetCount > 1 ? ` x${d.sheetCount}` : ""} (${formatA1(
                    a1Equivalent(d.sheetFormat, d.sheetCount) ?? 0,
                  )} A1)`
                : "-",
          },
          { header: "Rev.", w: 0.7, render: (d: DocumentTableRow) => currentRevision(d)?.name ?? "-" },
          {
            header: "Status",
            w: 2,
            render: (d: DocumentTableRow) => {
              const rev = currentRevision(d);
              return rev ? (
                <RevisionStatusPill status={rev.status} />
              ) : (
                <Text style={{ color: COLORS.faint }}>-</Text>
              );
            },
          },
          {
            header: "Responsável",
            w: 2,
            render: (d: DocumentTableRow) =>
              d.responsible?.name ?? currentRevision(d)?.specialist?.name ?? "-",
          },
          {
            header: "Prazo",
            w: 1.3,
            render: (d: DocumentTableRow) => {
              const rev = currentRevision(d);
              const closed = rev ? CLOSED_STATUSES.has(rev.status) : false;
              const overdue =
                !closed && rev?.dueAt != null && new Date(rev.dueAt).getTime() < generatedAt.getTime();
              return (
                <Text style={{ color: overdue ? COLORS.crit : COLORS.ink }}>
                  {fmtDate(rev?.dueAt ?? null)}
                </Text>
              );
            },
          },
        ]}
        rows={documents}
        keyOf={(d: DocumentTableRow) => d.id}
        empty="Nenhum documento selecionado."
      />
    </ReportDocument>
  );
}
