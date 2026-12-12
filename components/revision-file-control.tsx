"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { FileText, Paperclip, RefreshCw, Trash2 } from "lucide-react";
import { registerRevisionFile, removeRevisionFile } from "@/app/actions/revision-files";
import { MAX_FILE_BYTES, blobPrefix, formatBytes, safeBlobName } from "@/lib/files";
import { REVISION_FILE_CONTENT_TYPE, contentTypeFor, revisionBlobName, type RevisionFileRole } from "@/lib/revision-files";

export interface RevisionFileInfo {
  id: string;
  fileName: string;
  sizeBytes: number;
}

/**
 * Anexo de PDF de uma revisão: mostra o arquivo (abre no visualizador) e,
 * quando permitido, anexar / trocar / remover. Envio direto ao Blob e
 * registro pela action (que confere de novo todas as regras no servidor).
 */
export function RevisionFileControl({
  projectId,
  revisionId,
  role,
  file,
  canAttach,
  canRemove,
  emptyLabel,
  newVersion,
}: {
  projectId: string;
  revisionId: string;
  role: RevisionFileRole;
  file: RevisionFileInfo | null;
  canAttach: boolean;
  canRemove: boolean;
  /** Texto quando não há arquivo e não se pode anexar (ex.: "sem PDF"). */
  emptyLabel?: string;
  /** Anexar cria uma versão nova (autorrevisão) em vez de trocar. */
  newVersion?: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();
  const busy = progress !== null || removing;
  const attachLabel =
    role === "ISSUE" ? "Anexar PDF da revisão" : role === "ORIGINAL" ? "Anexar arquivo original (DWG ou outro)" : "Anexar PDF comentado";
  const isOriginal = role === "ORIGINAL";

  async function send(f: File) {
    setError(null);
    if (!isOriginal && f.type !== REVISION_FILE_CONTENT_TYPE && !f.name.toLowerCase().endsWith(".pdf")) {
      return setError("Envie um arquivo PDF.");
    }
    if (f.size > MAX_FILE_BYTES) return setError(`Arquivo acima de ${formatBytes(MAX_FILE_BYTES)}.`);
    setProgress(0);
    try {
      const blob = await upload(
        `${blobPrefix(projectId)}${revisionBlobName(revisionId, role, safeBlobName(f.name))}`,
        f,
        {
          access: "private",
          contentType: contentTypeFor(role),
          handleUploadUrl: "/api/files/upload",
          clientPayload: JSON.stringify({ revisionId, role }),
          onUploadProgress: ({ percentage }) => setProgress(Math.round(percentage)),
        },
      );
      const fd = new FormData();
      fd.set("revisionId", revisionId);
      fd.set("role", role);
      fd.set("pathname", blob.pathname);
      fd.set("fileName", f.name);
      const r = await registerRevisionFile(fd);
      if (r.error) setError(r.error);
      else router.refresh();
    } catch (e) {
      setError((e as Error).message || "Falha no envio.");
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  function remove() {
    if (!confirm(isOriginal ? "Remover o arquivo original?" : "Remover este PDF?")) return;
    startRemove(async () => {
      const fd = new FormData();
      fd.set("revisionId", revisionId);
      fd.set("role", role);
      const r = await removeRevisionFile(fd);
      if (r.error) setError(r.error);
      else router.refresh();
    });
  }

  const link = "inline-flex items-center gap-1 text-xs text-accent hover:text-accent-strong disabled:opacity-50";

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {file ? (
          <a
            href={isOriginal ? `/api/files/${file.id}?download=1` : `/projects/${projectId}/files/${file.id}`}
            className="inline-flex max-w-[260px] items-center gap-1 text-xs font-medium text-ink hover:text-accent"
            title={`Abrir ${file.fileName}`}
          >
            <FileText size={13} className="shrink-0 text-st-stuck" />
            <span className="truncate">{file.fileName}</span>
            <span className="shrink-0 font-normal text-ink-faint">· {formatBytes(file.sizeBytes)}</span>
          </a>
        ) : !canAttach && emptyLabel ? (
          <span className="text-xs text-ink-faint">{emptyLabel}</span>
        ) : null}

        {canAttach ? (
          <button type="button" className={link} disabled={busy} onClick={() => input.current?.click()}>
            {file ? <RefreshCw size={12} /> : <Paperclip size={12} />}
            {progress !== null ? `Enviando… ${progress}%` : file ? (newVersion ? "Anexar versão corrigida" : "Trocar") : attachLabel}
          </button>
        ) : null}
        {file && canRemove ? (
          <button type="button" className={`${link} text-ink-soft hover:text-st-stuck`} disabled={busy} onClick={remove}>
            <Trash2 size={12} /> Remover
          </button>
        ) : null}
        <input
          ref={input}
          type="file"
          accept={isOriginal ? undefined : "application/pdf,.pdf"}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void send(f);
          }}
        />
      </div>
      {error ? <p className="text-xs text-st-stuck-fg">{error}</p> : null}
    </div>
  );
}
