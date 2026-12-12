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

export type RevisionFileRole = "ISSUE" | "COMMENTED" | "ORIGINAL";

export const REVISION_FILE_CONTENT_TYPE = "application/pdf";
/** O original (DWG, DOCX, XLSX…) sobe como binário genérico; o nome guarda a extensão. */
export const ORIGINAL_FILE_CONTENT_TYPE = "application/octet-stream";

/** Tipo de conteúdo com que o arquivo deste papel é enviado e aceito. */
export function contentTypeFor(role: RevisionFileRole): string {
  return role === "ORIGINAL" ? ORIGINAL_FILE_CONTENT_TYPE : REVISION_FILE_CONTENT_TYPE;
}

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
  /** Etapa do ciclo interno (nulo = em produção ou sem ciclo). */
  internalStage?: string | null;
}

export type Decision = { ok: true; replaces: boolean; newVersion?: boolean } | { ok: false; error: string };

export function canAttachRevisionFile(c: RevisionFileContext): Decision {
  if (c.role === "ORIGINAL") {
    // Arquivo original (DWG ou outro), entregue com a emissão final: um por
    // revisão, trocável enquanto a revisão está com a projetista.
    if (!c.isManager && !c.isResponsible) {
      return { ok: false, error: "Só o gerente ou o projetista do documento anexam o arquivo original." };
    }
    if (c.status === "DRAFT") return { ok: true, replaces: c.hasExisting };
    return { ok: false, error: "Revisão já entregue: o arquivo original não pode mais ser trocado." };
  }
  if (c.role === "ISSUE") {
    if (!c.isManager && !c.isResponsible) {
      return { ok: false, error: "Só o gerente ou o projetista do documento anexam o PDF da revisão." };
    }
    if (c.status === "DRAFT") {
      // Ciclo interno: na autorrevisão cada PDF corrigido é uma versão nova (a
      // anterior fica guardada com as marcações dela); na verificação e depois
      // de verificada, trava — vai ao cliente o arquivo verificado.
      if (c.internalStage === "VERIFICATION") {
        return { ok: false, error: "Em verificação: o PDF fica travado até o parecer do revisor." };
      }
      if (c.internalStage === "VERIFIED") {
        return { ok: false, error: "Revisão verificada: este é o PDF que segue ao cliente e não pode ser trocado." };
      }
      if (c.internalStage === "SELF_REVIEW" && c.hasExisting) return { ok: true, replaces: false, newVersion: true };
      return { ok: true, replaces: c.hasExisting };
    }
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
  if (c.role === "ISSUE" && c.internalStage) {
    return { ok: false, error: "Depois de iniciada a autorrevisão as versões do PDF ficam guardadas: anexe uma versão nova." };
  }
  const attach = canAttachRevisionFile({ ...c, hasExisting: true });
  return attach.ok ? { ok: true, replaces: false } : attach;
}

/**
 * Número do arquivo: no PDF da emissão, a versão atual (0 = primeira; sobe a
 * cada PDF corrigido na autorrevisão); no comentado, a passagem atual.
 */
export function fileRound(role: RevisionFileRole, revisionRound: number, fileVersion = 0): number {
  if (role === "ORIGINAL") return 0;
  return role === "ISSUE" ? fileVersion : Math.max(1, revisionRound);
}

/** Nome do blob: dentro do prefixo do projeto, identificável pela revisão. */
export function revisionBlobName(revisionId: string, role: RevisionFileRole, safeName: string): string {
  const tag = role === "ISSUE" ? "emissao" : role === "ORIGINAL" ? "original" : "comentado";
  return `rev-${revisionId}-${tag}-${safeName}`;
}

export function revisionFileKind(role: RevisionFileRole): string {
  return role === "ISSUE" ? "PDF da revisão" : role === "ORIGINAL" ? "Arquivo original" : "PDF comentado";
}

export function revisionFileTitle(
  doc: { number: string | null; name: string },
  revisionName: string,
  role: RevisionFileRole,
  round: number,
): string {
  const base = `${doc.number ?? doc.name} ${revisionName}`;
  if (role === "ISSUE") return (round > 0 ? `${base} — versão ${round + 1}` : base).slice(0, 300);
  if (role === "ORIGINAL") return `${base} — original`.slice(0, 300);
  return `${base} — comentado (passagem ${round})`.slice(0, 300);
}
