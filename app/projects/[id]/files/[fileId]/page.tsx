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
import { actorFor } from "@/lib/server/markups";
import { canCreateMarkup, canEditMarkup, canReplyMarkup, type MarkupColor, type MarkupKind, type MarkupLineStyle, type MarkupStatus, type Point } from "@/lib/markups";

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
      revision: {
        select: {
          id: true,
          name: true,
          status: true,
          round: true,
          specialistId: true,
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
        status: true,
        reply: true,
        repliedByName: true,
        repliedAt: true,
      },
    });
    const canCreate = writable && canCreateMarkup(rev.status, actor);
    const canReply = writable && canReplyMarkup(rev.status, actor) && rows.length > 0;
    markup = {
      revisionId: rev.id,
      revisionName: rev.name,
      canCreate,
      canReply,
      note: canCreate
        ? "Escolha uma ferramenta e desenhe na folha (formatação à esquerda). Clique numa marcação para movê-la ou reformatá-la até o parecer. Vermelho e azul viram pendência; amarelo e verde são só indicação."
        : canReply
          ? "Responda cada marcação: Atendida ou Não atendida."
          : rev.status === "DRAFT"
            ? "As marcações começam quando a revisão for emitida para análise."
            : rev.status === "IN_REVIEW"
              ? "Em análise: só o analista da revisão ou o gerente marcam."
              : undefined,
      items: rows.map((m) => ({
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
        status: m.status as MarkupStatus,
        reply: m.reply,
        repliedByName: m.repliedByName,
        repliedAt: m.repliedAt?.toISOString() ?? null,
        canEdit: writable && canEditMarkup(rev.status, { ...actor, isAuthor: m.authorId === user.id }),
      })),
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
