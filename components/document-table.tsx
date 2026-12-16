import { DocumentBoard } from "@/components/document-board";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/session";
import type { DocumentQuickAddConfig } from "@/components/document-quick-add";
import type { DocumentFieldOptions, DocumentTableRow, RevisionRow } from "@/types/models";
import type { AnalysisCodeLike } from "@/lib/documents";

/** Revisão vigente = a de maior sequência. */
export function currentRevision(doc: DocumentTableRow): RevisionRow | null {
  return doc.revisions[0] ?? null;
}

/**
 * Quadro de documentos (grupos Em andamento / Concluídos), reutilizado na
 * visão do projeto e na geral. A interação fica em `document-board.tsx`;
 * este módulo continua importável por Server Components.
 */
export function DocumentTable({
  documents,
  showProject = false,
  quickAdd,
  canDelete = false,
  edit,
  analysisCodes,
}: {
  documents: DocumentTableRow[];
  showProject?: boolean;
  quickAdd?: DocumentQuickAddConfig;
  canDelete?: boolean;
  /** Presente: os campos do cadastro viram editáveis na própria linha. */
  edit?: DocumentFieldOptions;
  analysisCodes?: AnalysisCodeLike[];
}) {
  return (
    <DocumentBoard
      documents={documents}
      showProject={showProject}
      quickAdd={quickAdd}
      canDelete={canDelete}
      edit={edit}
      analysisCodes={analysisCodes}
    />
  );
}

export const DOCUMENT_SELECT = {
  id: true,
  number: true,
  clientNumber: true,
  name: true,
  type: true,
  sheetFormat: true,
  sheetCount: true,
  discipline: { select: { id: true, tag: true, name: true } },
  designFirm: { select: { id: true, name: true } },
  responsible: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
  revisions: {
    orderBy: { sequence: "desc" },
    select: {
      id: true,
      name: true,
      sequence: true,
      status: true,
      round: true,
      inReviewSince: true,
      issuedAt: true,
      dueAt: true,
      analyzedAt: true,
      externalUrl: true,
      notes: true,
      specialist: { select: { id: true, name: true } },
      analysisCode: { select: { id: true, tag: true, name: true } },
      milestone: { select: { id: true, name: true, parent: { select: { name: true } } } },
      _count: { select: { transitions: true } },
      productionProgress: true,
      progressUpdatedAt: true,
    },
  },
} as const;

/**
 * Códigos de parecer para a ação em lote. Só para quem escreve (Executivo e
 * Planejamento não dão parecer); o servidor ainda confere, revisão a revisão,
 * se a pessoa é o especialista designado.
 */
export async function loadBatchAnalysisCodes(user: SessionUser): Promise<AnalysisCodeLike[] | undefined> {
  if (user.role === "EXECUTIVE" || user.role === "PLANNING") return undefined;
  return prisma.analysisCode.findMany({
    where: { isActive: true, organizationId: user.organizationId },
    orderBy: { sortOrder: "asc" },
    select: { id: true, tag: true, name: true, effect: true },
  });
}
