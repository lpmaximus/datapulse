import { DocumentStatusChip, StuckBadge } from "@/components/document-status";
import { daysBetween, isInProduction } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import type { RevisionRow } from "@/types/models";
import { ExternalLink } from "lucide-react";
import { RevisionFileControl, type RevisionFileInfo } from "@/components/revision-file-control";
import type { MarkupSummary } from "@/lib/markups";
import { STAGE_LABEL, type InternalStage } from "@/lib/revision-lifecycle";

export interface FileState {
  file: RevisionFileInfo | null;
  canAttach: boolean;
  canRemove: boolean;
  /** Marcações sobre o PDF da emissão. */
  markups?: MarkupSummary;
  /** Versão atual do PDF (1 = primeira); aparece quando houve versões na autorrevisão. */
  version?: number;
}

/** Revisões do documento, da mais recente para a mais antiga. */
export function RevisionList({
  revisions,
  projectId,
  issueFiles,
  originalFiles,
}: {
  revisions: RevisionRow[];
  projectId?: string;
  /** PDF da emissão por revisão (id → estado). Sem isto, a lista não mostra anexos. */
  issueFiles?: Record<string, FileState>;
  /** Arquivo original (DWG ou outro) da emissão final, quando houver. */
  originalFiles?: Record<string, FileState>;
}) {
  const now = new Date();

  if (revisions.length === 0) {
    return <p className="text-sm text-ink-faint">Nenhuma revisão emitida.</p>;
  }

  return (
    <ul className="divide-y divide-line">
      {revisions.map((r) => (
        <li key={r.id} className="py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-xs font-semibold">
                {r.name}
              </span>
              {r.issueTypeCode ? (
                <span
                  title={`Tipo de emissão: ${r.issueTypeName ?? r.issueTypeCode}`}
                  className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700"
                >
                  {r.issueTypeCode}
                </span>
              ) : null}
              <DocumentStatusChip status={r.status} inProduction={isInProduction(r)} />
              {r.directIssue ? (
                <span className="rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-700">
                  {r.status === "APPROVED" || r.status === "SUPERSEDED" ? "Emissão final entregue" : "Emissão final (direta)"}
                </span>
              ) : null}
              {r.status === "DRAFT" && r.internalStage ? (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                  {STAGE_LABEL[r.internalStage as InternalStage].split(" — ")[0]}
                </span>
              ) : null}
              {r.analysisCode ? (
                <span
                  title={r.analysisCode.name}
                  className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft"
                >
                  {r.analysisCode.tag}
                </span>
              ) : null}
              <StuckBadge
                days={r.status === "IN_REVIEW" ? daysBetween(now, r.inReviewSince) : null}
              />
            </div>

            {r.externalUrl ? (
              <a
                href={r.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-accent hover:text-accent-strong"
              >
                arquivo <ExternalLink size={11} />
              </a>
            ) : null}
          </div>

          <p className="mt-1 text-xs text-ink-faint">
            {r.milestone
              ? `pacote ${r.milestone.name}${r.milestone.parent ? ` (${r.milestone.parent.name})` : ""} · `
              : r.status === "DRAFT"
                ? "em produção (sem pacote) · "
                : "sem pacote · "}
            {r.specialist ? `analista ${r.specialist.name}` : "sem analista designado"}
            {r.issuedAt ? ` · emitida ${formatDate(r.issuedAt)}` : ""}
            {r.dueAt ? ` · prazo ${formatDate(r.dueAt)}` : ""}
            {r.analyzedAt ? ` · analisada ${formatDate(r.analyzedAt)}` : ""}
            {r.round > 0 ? ` · ${r.round} envio(s)` : ""}
          </p>

          {r.notes ? (
            <p className="mt-1 text-sm text-ink-soft">{r.notes}</p>
          ) : null}

          {projectId && issueFiles?.[r.id] ? (
            <div className="mt-1.5">
              <RevisionFileControl
                projectId={projectId}
                revisionId={r.id}
                role="ISSUE"
                file={issueFiles[r.id].file}
                canAttach={issueFiles[r.id].canAttach}
                canRemove={issueFiles[r.id].canRemove}
                emptyLabel="sem PDF anexado"
                newVersion={r.status === "DRAFT" && r.internalStage === "SELF_REVIEW"}
              />
              {originalFiles?.[r.id]?.file ? (
                <RevisionFileControl
                  projectId={projectId}
                  revisionId={r.id}
                  role="ORIGINAL"
                  file={originalFiles[r.id].file}
                  canAttach={false}
                  canRemove={false}
                />
              ) : null}
              {(issueFiles[r.id].version ?? 1) > 1 ? (
                <span className="text-[11px] text-ink-faint">versão {issueFiles[r.id].version} do PDF (as anteriores ficam guardadas)</span>
              ) : null}
              {issueFiles[r.id].file && (issueFiles[r.id].markups?.total || issueFiles[r.id].markups?.checked) ? (
                <a
                  href={`/projects/${projectId}/files/${issueFiles[r.id].file!.id}`}
                  className="mt-0.5 inline-block text-xs text-ink-soft hover:text-accent"
                >
                  {issueFiles[r.id].markups!.total} pendência(s) ·{" "}
                  <span className="text-red-700">{issueFiles[r.id].markups!.open} com o projetista</span>
                  {issueFiles[r.id].markups!.answered ? (
                    <span className="text-sky-700"> · {issueFiles[r.id].markups!.answered} respondida(s)</span>
                  ) : null}
                  {issueFiles[r.id].markups!.resolved ? (
                    <span className="text-green-700"> · {issueFiles[r.id].markups!.resolved} encerrada(s)</span>
                  ) : null}
                  {issueFiles[r.id].markups!.checked ? (
                    <span className="text-ink-faint"> · {issueFiles[r.id].markups!.checked} indicação(ões)</span>
                  ) : null}
                </a>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
