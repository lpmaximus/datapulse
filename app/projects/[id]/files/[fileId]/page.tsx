import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/authz";
import { projectVisibility } from "@/lib/visibility";
import { baseContentType, formatBytes } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { PdfViewer } from "@/components/pdf-viewer";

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
      revision: { select: { name: true, document: { select: { id: true, number: true, name: true } } } },
    },
  });
  if (!file) notFound();

  const isPdf = baseContentType(file.contentType) === "application/pdf";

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
        <PdfViewer url={`/api/files/${file.id}`} downloadUrl={`/api/files/${file.id}?download=1`} fileName={file.fileName} />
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
