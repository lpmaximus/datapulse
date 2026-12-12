import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/authz";
import { projectVisibility } from "@/lib/visibility";
import { baseContentType, formatBytes } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { isProjectWritable } from "@/lib/tasks";
import { PdfViewer } from "@/components/pdf-viewer";
import type { MarkupConfig } from "@/components/pdf-markups";
import { actorFor, currentRevisionOf } from "@/lib/server/markups";
import { currentAnalystId } from "@/lib/delegation";
import {
  ORIGIN_LABEL,
  canAnswerMarkup,
  canEditMarkup,
  canRecheckMarkup,
  markingOrigin,
  type MarkupAnswer,
  type MarkupColor,
  type MarkupKind,
  type MarkupLineStyle,
  type MarkupOrigin,
  type MarkupStatus,
  type Point,
} from "@/lib/markups";

export const dynamic = "force-dynamic";

/** Visualização de um arquivo PDF do projeto (Etapa 3, fase F1 — somente leitura). */
export default async function ProjectFileViewPage({
  params,
}: {
  params: Promise<{ id: string; fileId: string }>;
}) {
  const { id, fileId } = await params;
  const user = await requireUser(`/projects/${id}/files/${fileId}`);

  const file = await prisma.projectFile.findFirst({
    where: {
      id: fileId,
      projectId: id,
      organizationId: user.organizationId,
      project: projectVisibility(user),
    },
    select: {
      id: true,
      title: true,
      kind: true,
      reference: true,
      fileName: true,
      contentType: true,
      sizeBytes: true,
      sha256: true,
      createdAt: true,
      project: { select: { id: true, name: true } },
      revisionRole: true,
      revisionRound: true,
      revision: {
        select: {
          id: true,
          name: true,
          status: true,
          round: true,
          specialistId: true,
          internalStage: true,
          internalRound: true,
          fileVersion: true,
          verifierId: true,
          sequence: true,
          document: {
            select: {
              id: true,
              number: true,
              name: true,
              responsibleId: true,
              projectId: true,
              project: { select: { status: true } },
            },
          },
        },
      },
    },
  });
  if (!file) notFound();

  const isPdf = baseContentType(file.contentType) === "application/pdf";

  // Marcações: só sobre o PDF da emissão de uma revisão.
  let markup: MarkupConfig | undefined;
  if (isPdf && file.revision && file.revisionRole === "ISSUE") {
    const rev = file.revision;
    const writable = isProjectWritable(rev.document.project.status);
    const actor = actorFor(user, rev);
    const rows = await prisma.documentMarkup.findMany({
      where: { fileId: file.id, organizationId: user.organizationId },
      orderBy: { number: "asc" },
      select: {
        id: true,
        number: true,
        page: true,
        kind: true,
        color: true,
        strokeWidth: true,
        lineStyle: true,
        geometry: true,
        comment: true,
        authorId: true,
        authorName: true,
        createdAt: true,
        origin: true,
        status: true,
        answer: true,
        reply: true,
        repliedByName: true,
        repliedAt: true,
        checkedByName: true,
        checkedAt: true,
        checkNote: true,
      },
    });
    // Marca-se só sobre a versão atual do PDF; versões anteriores ficam como histórico.
    const isCurrentVersion = file.revisionRound === rev.fileVersion;
    const origin = isCurrentVersion ? markingOrigin(rev, actor) : null;
    const canCreate = writable && origin != null;
    const current = await currentRevisionOf(rev.document.id);
    const currentCtx = {
      status: current?.status ?? rev.status,
      internalStage: current?.internalStage ?? null,
      sameRevision: current?.id === rev.id,
      isCurrentAnalyst:
        current != null &&
        currentAnalystId({ specialistId: current.specialistId, responsibleId: rev.document.responsibleId }) === user.id,
    };
    const items: NonNullable<MarkupConfig["items"]> = rows.map((m) => {
      const mo = { origin: m.origin as MarkupOrigin, status: m.status as MarkupStatus };
      return {
        id: m.id,
        number: m.number,
        page: m.page,
        kind: m.kind as MarkupKind,
        color: m.color as MarkupColor,
        strokeWidth: m.strokeWidth,
        lineStyle: m.lineStyle as MarkupLineStyle,
        points: ((m.geometry as { points?: Point[] })?.points ?? []) as Point[],
        comment: m.comment,
        authorName: m.authorName,
        createdAt: m.createdAt.toISOString(),
        origin: m.origin as MarkupOrigin,
        status: m.status as MarkupStatus,
        answer: (m.answer as MarkupAnswer | null) ?? null,
        reply: m.reply,
        repliedByName: m.repliedByName,
        repliedAt: m.repliedAt?.toISOString() ?? null,
        checkedByName: m.checkedByName,
        checkedAt: m.checkedAt?.toISOString() ?? null,
        checkNote: m.checkNote,
        canEdit:
          writable && isCurrentVersion && canEditMarkup(rev, { ...actor, isAuthor: m.authorId === user.id }, mo.origin),
        canAnswer: writable && canAnswerMarkup(mo, rev, actor),
        canRecheck: writable && canRecheckMarkup(mo, rev, currentCtx, actor),
      };
    });
    // Back-check: pendências não resolvidas de versões anteriores do PDF desta
    // revisão e das revisões anteriores do documento aparecem sobre a versão
    // atual, na mesma posição, para responder e reconferir.
    if (isCurrentVersion) {
      const carriedRows = await prisma.documentMarkup.findMany({
        where: {
          organizationId: user.organizationId,
          fileId: { not: file.id },
          color: { in: ["RED", "BLUE"] },
          status: { notIn: ["CLOSED", "DEVIATION"] },
          revision: { documentId: rev.document.id },
          OR: [{ revisionId: rev.id }, { revision: { sequence: { lt: rev.sequence } } }],
        },
        orderBy: [{ createdAt: "asc" }],
        take: 300,
        select: {
          id: true,
          number: true,
          page: true,
          kind: true,
          color: true,
          strokeWidth: true,
          lineStyle: true,
          geometry: true,
          comment: true,
          authorName: true,
          createdAt: true,
          origin: true,
          status: true,
          answer: true,
          reply: true,
          repliedByName: true,
          repliedAt: true,
          checkedByName: true,
          checkedAt: true,
          checkNote: true,
          file: { select: { revisionRound: true } },
          revision: {
            select: { id: true, name: true, status: true, internalStage: true, specialistId: true, verifierId: true },
          },
        },
      });
      for (const m of carriedRows) {
        const own = m.revision.id === rev.id ? rev : { ...m.revision, document: rev.document };
        const ownActor = actorFor(user, own);
        const mo = { origin: m.origin as MarkupOrigin, status: m.status as MarkupStatus };
        items.push({
          id: m.id,
          number: m.number,
          page: m.page,
          kind: m.kind as MarkupKind,
          color: m.color as MarkupColor,
          strokeWidth: m.strokeWidth,
          lineStyle: m.lineStyle as MarkupLineStyle,
          points: ((m.geometry as { points?: Point[] })?.points ?? []) as Point[],
          comment: m.comment,
          authorName: m.authorName,
          createdAt: m.createdAt.toISOString(),
          origin: mo.origin,
          status: mo.status,
          answer: (m.answer as MarkupAnswer | null) ?? null,
          reply: m.reply,
          repliedByName: m.repliedByName,
          repliedAt: m.repliedAt?.toISOString() ?? null,
          checkedByName: m.checkedByName,
          checkedAt: m.checkedAt?.toISOString() ?? null,
          checkNote: m.checkNote,
          canEdit: false,
          canAnswer: writable && canAnswerMarkup(mo, own, ownActor),
          canRecheck: writable && canRecheckMarkup(mo, own, currentCtx, ownActor),
          carried: {
            label:
              m.revision.id === rev.id
                ? `Versão ${(m.file?.revisionRound ?? 0) + 1} do PDF`
                : `Revisão ${m.revision.name}`,
          },
        });
      }
    }

    markup = {
      revisionId: rev.id,
      revisionName: rev.name,
      canCreate,
      origin,
      note: canCreate
        ? `Marcando como ${ORIGIN_LABEL[origin!].toLowerCase()}. Escolha uma ferramenta e desenhe na folha (formatação à esquerda). Vermelho e azul viram pendência; amarelo e verde são só indicação.`
        : !isCurrentVersion
          ? "Versão anterior do PDF: as marcações ficam como histórico. Marque sobre a versão atual."
          : rev.status === "DRAFT" && !rev.internalStage
            ? "As marcações começam na autorrevisão (ou, sem ciclo interno, quando a revisão for emitida para análise)."
            : rev.status === "DRAFT" && rev.internalStage === "SELF_REVIEW"
              ? "Em autorrevisão: marca o projetista do documento (ou o gerente)."
              : rev.status === "DRAFT" && rev.internalStage === "VERIFICATION"
                ? "Em verificação: marca o verificador designado (ou o gerente)."
                : rev.status === "IN_REVIEW"
                  ? "Em análise: só o analista da revisão ou o gerente marcam."
                  : undefined,
      items,
    };
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          {file.revision ? (
            <Link
              href={`/documents/${file.revision.document.id}`}
              className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink"
            >
              <ChevronLeft size={14} /> {file.revision.document.number ?? file.revision.document.name} · revisão{" "}
              {file.revision.name}
            </Link>
          ) : (
            <Link
              href={`/projects/${file.project.id}/files`}
              className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-ink"
            >
              <ChevronLeft size={14} /> Arquivos de {file.project.name}
            </Link>
          )}
          <h1 className="truncate text-[20px] font-semibold leading-tight tracking-[-0.02em]">{file.title}</h1>
          <p className="text-xs text-ink-soft">
            {file.kind}
            {file.reference ? ` · ${file.reference}` : ""} · {file.fileName}
            {file.sha256 ? <span title={`SHA-256 ${file.sha256}`}> · código {file.sha256.slice(0, 12)}</span> : null} · {formatBytes(file.sizeBytes)} · enviado em{" "}
            {formatDate(file.createdAt)}
          </p>
        </div>
      </div>

      {isPdf ? (
        <PdfViewer
          url={`/api/files/${file.id}`}
          downloadUrl={`/api/files/${file.id}?download=1`}
          fileName={file.fileName}
          markup={markup}
          exportUrl={markup ? `/api/files/${file.id}/export` : undefined}
        />
      ) : (
        <p className="rounded-md border border-line bg-surface px-4 py-3 text-sm text-ink-soft">
          A visualização no sistema está disponível só para PDF.{" "}
          <a href={`/api/files/${file.id}?download=1`} className="underline">
            Baixar {file.fileName}
          </a>
        </p>
      )}
    </div>
  );
}
