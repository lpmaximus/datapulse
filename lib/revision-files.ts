/**
 * PDF da revisão (emissão) e PDF comentado (devolução) — regras puras,
 * testadas em test/revision-files.test.mjs.
 *
 * - ISSUE: um PDF por revisão. Livre para anexar, trocar e remover enquanto a
 *   revisão está em produção (DRAFT). Depois de emitida para análise o
 *   arquivo trava: o parecer vale para aquele arquivo exato (SHA-256). Revisão
 *   já em análise sem PDF (legado) aceita anexar uma vez, sem troca.
 * - COMMENTED: um PDF por passagem (DocumentRevision.round), do analista.
 *   Anexa e remove durante a análise; depois do parecer, só anexa se ainda
 *   não houver (esqueceu de anexar) e não remove mais.
 * - Opcional nos dois casos (decisão de 12/2026): emitir e dar parecer não
 *   exigem PDF.
 */

export type RevisionFileRole = "ISSUE" | "COMMENTED";

export const REVISION_FILE_CONTENT_TYPE = "application/pdf";

/** Pareceres que encerram a passagem (resultado da análise). */
const OUTCOME_STATUSES = ["APPROVED", "COMMENTED", "REJECTED"];

export interface RevisionFileContext {
  role: RevisionFileRole;
  /** Status atual da revisão. */
  status: string;
  /** Já existe arquivo deste papel (ISSUE: da revisão; COMMENTED: da passagem atual). */
  hasExisting: boolean;
  /** Gerente/admin do workspace. */
  isManager: boolean;
  /** Responsável (projetista) do documento. */
  isResponsible: boolean;
  /** Analista da vez (designado, ou o responsável quando não há designado). */
  isAnalyst: boolean;
}

export type Decision = { ok: true; replaces: boolean } | { ok: false; error: string };

export function canAttachRevisionFile(c: RevisionFileContext): Decision {
  if (c.role === "ISSUE") {
    if (!c.isManager && !c.isResponsible) {
      return { ok: false, error: "Só o gerente ou o projetista do documento anexam o PDF da revisão." };
    }
    if (c.status === "DRAFT") return { ok: true, replaces: c.hasExisting };
    if (c.status === "IN_REVIEW" && !c.hasExisting) return { ok: true, replaces: false };
    return {
      ok: false,
      error: c.hasExisting
        ? "Revisão já emitida: o PDF não pode mais ser trocado. Para corrigir, emita uma nova revisão."
        : "Revisão encerrada: não recebe mais o PDF da emissão.",
    };
  }

  if (!c.isManager && !c.isAnalyst) {
    return { ok: false, error: "Só o analista da revisão ou o gerente anexam o PDF comentado." };
  }
  if (c.status === "IN_REVIEW") return { ok: true, replaces: c.hasExisting };
  if (OUTCOME_STATUSES.includes(c.status) && !c.hasExisting) return { ok: true, replaces: false };
  return {
    ok: false,
    error: c.hasExisting
      ? "Parecer já registrado: o PDF comentado desta passagem não pode mais ser trocado."
      : "Esta revisão não está em análise.",
  };
}

export function canRemoveRevisionFile(c: Omit<RevisionFileContext, "hasExisting">): Decision {
  const attach = canAttachRevisionFile({ ...c, hasExisting: true });
  return attach.ok ? { ok: true, replaces: false } : attach;
}

/** Passagem a que o arquivo pertence: 0 para a emissão, a passagem atual para o comentado. */
export function fileRound(role: RevisionFileRole, revisionRound: number): number {
  return role === "ISSUE" ? 0 : Math.max(1, revisionRound);
}

/** Nome do blob: dentro do prefixo do projeto, identificável pela revisão. */
export function revisionBlobName(revisionId: string, role: RevisionFileRole, safeName: string): string {
  return `rev-${revisionId}-${role === "ISSUE" ? "emissao" : "comentado"}-${safeName}`;
}

export function revisionFileKind(role: RevisionFileRole): string {
  return role === "ISSUE" ? "PDF da revisão" : "PDF comentado";
}

export function revisionFileTitle(
  doc: { number: string | null; name: string },
  revisionName: string,
  role: RevisionFileRole,
  round: number,
): string {
  const base = `${doc.number ?? doc.name} ${revisionName}`;
  return (role === "ISSUE" ? base : `${base} — comentado (passagem ${round})`).slice(0, 300);
}
