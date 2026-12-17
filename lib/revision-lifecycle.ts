/**
 * Ciclo de vida do documento — regras puras (claude/fluxo-documental-regras.md).
 * Testadas em test/revision-lifecycle.test.mjs.
 *
 * Revisões:
 * - Antes da 1ª aprovação do cliente: alfabéticas. A na 1ª emissão; letra
 *   seguinte (B, C…) a cada retorno comentado ou reprovado.
 * - Na 1ª aprovação o selo alfabético é zerado: a emissão seguinte é a R00.
 * - Depois, numéricas (R01, R02…), inclusive quando uma numérica volta
 *   comentada de novo (decisão provisória de 12/12: R01 comentada → R02).
 * - A fase é lida do próprio nome: letras = alfabética; o resto = numérica.
 *
 * Tipos de emissão (código + descrição) são do cliente; cada código pode ser
 * restrito por fase e por tipo de documento. Sem restrição, vale sempre.
 */

export type RevisionPhase = "ALPHA" | "NUMERIC";

export const PHASE_LABEL: Record<RevisionPhase, string> = {
  ALPHA: "Alfabética (antes da 1ª aprovação)",
  NUMERIC: "Numérica (depois da 1ª aprovação)",
};

/** "A", "B", "AA" = alfabética; "R00", "0", "R01-1" = numérica. */
export function phaseOfName(name: string | null | undefined): RevisionPhase {
  return /^[A-Za-z]{1,3}$/.test((name ?? "").trim()) ? "ALPHA" : "NUMERIC";
}

/** A → B … Z → AA → AB … AZ → BA (como as colunas de planilha). */
export function nextLetter(previous: string): string {
  const letters = previous.trim().toUpperCase().split("");
  let i = letters.length - 1;
  while (i >= 0) {
    if (letters[i] !== "Z") {
      letters[i] = String.fromCharCode(letters[i].charCodeAt(0) + 1);
      return letters.join("");
    }
    letters[i] = "A";
    i--;
  }
  return "A" + letters.join("");
}

/** R00 → R01, 0 → 1, R9 → R10. Sem numérica anterior: R00. */
export function nextNumericName(previous: string | null | undefined): string {
  if (!previous) return "R00";
  const match = previous.trim().match(/^([A-Za-z_-]*)(\d+)$/);
  if (match) {
    const [, prefix, digits] = match;
    return `${prefix}${String(Number(digits) + 1).padStart(digits.length, "0")}`;
  }
  return `${previous}-1`;
}

export interface RevisionHistoryItem {
  name: string;
  status: string;
}

/** Já houve aprovação do cliente (aprovada, ou aprovada e depois substituída). */
export function hasClientApproval(history: RevisionHistoryItem[]): boolean {
  return history.some((r) => r.status === "APPROVED" || r.status === "SUPERSEDED");
}

/**
 * Nome sugerido para a próxima revisão, a partir das anteriores em ordem
 * cronológica (sequence crescente).
 */
export function suggestRevision(history: RevisionHistoryItem[]): { name: string; phase: RevisionPhase } {
  const numeric = history.filter((r) => phaseOfName(r.name) === "NUMERIC");
  const alpha = history.filter((r) => phaseOfName(r.name) === "ALPHA");
  if (hasClientApproval(history) || numeric.length > 0) {
    return { name: nextNumericName(numeric.at(-1)?.name ?? null), phase: "NUMERIC" };
  }
  const last = alpha.at(-1);
  return { name: last ? nextLetter(last.name) : "A", phase: "ALPHA" };
}

/** Nome da primeira revisão de um documento novo. */
export const FIRST_REVISION_NAME = "A";

// ---------------------------------------------------------------------------
// Tipos de emissão

export interface IssueTypeLike {
  id: string;
  code: string;
  description: string;
  closesDocument: boolean;
  phases: string[];
  documentTypes: string[];
  isActive: boolean;
}

function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

/** O código vale para esta fase e este tipo de documento? */
export function issueTypeApplies(
  t: Pick<IssueTypeLike, "phases" | "documentTypes" | "isActive">,
  phase: RevisionPhase,
  documentType: string | null | undefined,
): boolean {
  if (!t.isActive) return false;
  if (t.phases.length > 0 && !t.phases.includes(phase)) return false;
  if (t.documentTypes.length > 0) {
    if (!documentType) return false;
    const dt = norm(documentType);
    if (!t.documentTypes.some((x) => norm(x) === dt)) return false;
  }
  return true;
}

export function applicableIssueTypes<T extends IssueTypeLike>(
  types: T[],
  phase: RevisionPhase,
  documentType: string | null | undefined,
): T[] {
  return types.filter((t) => issueTypeApplies(t, phase, documentType));
}

/** Rótulo curto: "IFA — Para aprovação". */
export function issueTypeLabel(t: { code: string; description: string } | null | undefined): string {
  return t ? `${t.code} — ${t.description}` : "";
}

/**
 * Lista inicial oferecida ao cadastrar os tipos de um cliente (o selo da
 * Anglo American, projeto IDG, é o exemplo real). Cada cliente ajusta.
 */
export const DEFAULT_ISSUE_TYPES: { code: string; description: string; closesDocument?: boolean }[] = [
  { code: "IFA", description: "Para aprovação" },
  { code: "IFC", description: "Para construção" },
  { code: "IFD", description: "Para projeto" },
  { code: "IFH", description: "Para HAZOP" },
  { code: "IFI", description: "Para informação" },
  { code: "IFP", description: "Para compra" },
  { code: "ASB", description: "Conforme construído" },
  { code: "VOD", description: "Cancelado", closesDocument: true },
];

export interface IssueTypeInput {
  code: string;
  description: string;
  closesDocument: boolean;
  phases: RevisionPhase[];
  documentTypes: string[];
  sortOrder: number;
}

/** Valida o formulário do cadastro. Tipos de documento: separados por vírgula ou ponto e vírgula. */
export function parseIssueTypeInput(raw: {
  code?: unknown;
  description?: unknown;
  closesDocument?: unknown;
  phases?: unknown[];
  documentTypes?: unknown;
  sortOrder?: unknown;
}): { value: IssueTypeInput } | { error: string } {
  const code = String(raw.code ?? "").trim().toUpperCase();
  const description = String(raw.description ?? "").trim();
  if (!code) return { error: "Informe o código (ex.: IFA)." };
  if (code.length > 12) return { error: "Código com no máximo 12 caracteres." };
  if (!/^[A-Z0-9._/-]+$/.test(code)) return { error: "Código só com letras, números e . _ / -" };
  if (!description) return { error: "Informe a descrição (ex.: Para aprovação)." };
  if (description.length > 120) return { error: "Descrição com no máximo 120 caracteres." };
  const phases = [...new Set((raw.phases ?? []).map(String))].filter(
    (p): p is RevisionPhase => p === "ALPHA" || p === "NUMERIC",
  );
  const documentTypes = [
    ...new Set(
      String(raw.documentTypes ?? "")
        .split(/[;,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 30);
  const order = Number(String(raw.sortOrder ?? "0").trim() || "0");
  return {
    value: {
      code,
      description,
      closesDocument: raw.closesDocument === true || raw.closesDocument === "on" || raw.closesDocument === "true",
      // As duas fases marcadas = sem restrição.
      phases: phases.length === 2 ? [] : phases,
      documentTypes,
      sortOrder: Number.isFinite(order) ? Math.trunc(order) : 0,
    },
  };
}

// ---------------------------------------------------------------------------
// Ciclo interno: autorrevisão (P1) → verificação (P2) → parecer do revisor.
// A revisão segue com status DRAFT (com a projetista) o tempo todo; a etapa
// fica em internalStage. Só a pronta (VERIFIED) vai ao cliente.

export type InternalStage = "SELF_REVIEW" | "VERIFICATION" | "VERIFIED";

export const STAGE_LABEL: Record<InternalStage | "PRODUCTION", string> = {
  PRODUCTION: "Em elaboração",
  SELF_REVIEW: "Autorrevisão",
  VERIFICATION: "Em verificação",
  VERIFIED: "Verificada — pronta para o cliente",
};

export interface CycleRevision {
  status: string;
  internalReview: boolean;
  internalStage: InternalStage | null;
  /** Quem fez a autorrevisão (P1) — nunca pode verificar. */
  selfReviewedById?: string | null;
  verifierId?: string | null;
}

export interface CycleActor {
  userId: string;
  isManager: boolean;
  /** Projetista (responsável) do documento. */
  isResponsible: boolean;
  isExecutive?: boolean;
}

/** A revisão está no ciclo interno (com a projetista, antes do cliente). */
export function inInternalCycle(r: CycleRevision): boolean {
  return r.internalReview && r.status === "DRAFT";
}

/** Pode ir ao cliente: fora do ciclo, ou já verificada. */
export function readyForClient(r: CycleRevision): boolean {
  return !r.internalReview || r.internalStage === "VERIFIED";
}

/** Erro ao iniciar a autorrevisão, ou null. */
export function selfReviewStartError(r: CycleRevision, a: CycleActor, hasIssueFile: boolean): string | null {
  if (a.isExecutive || !(a.isManager || a.isResponsible)) return "Só o projetista do documento ou o gerente fazem a autorrevisão.";
  if (!inInternalCycle(r)) return "Esta revisão não passa pelo ciclo interno.";
  if (r.internalStage) return "A autorrevisão já foi iniciada.";
  if (!hasIssueFile) return "Anexe o PDF da revisão antes de iniciar a autorrevisão.";
  return null;
}

/** Erro ao enviar para a verificação, ou null. `p1Ids` = responsável e quem está enviando. */
export function sendToVerificationError(
  r: CycleRevision,
  a: CycleActor,
  input: { verifierId: string | null; p1Ids: (string | null | undefined)[]; checklistOk: boolean; confirmed: boolean; blockers: number; needsNewFile: boolean },
): string | null {
  if (a.isExecutive || !(a.isManager || a.isResponsible)) return "Só o projetista do documento ou o gerente enviam para a verificação.";
  if (!inInternalCycle(r) || r.internalStage !== "SELF_REVIEW") return "A revisão não está em autorrevisão.";
  if (input.needsNewFile) return "A verificação reprovou esta versão: anexe o PDF corrigido antes de reenviar.";
  if (!input.checklistOk) return "Marque todos os itens do checklist da autorrevisão.";
  if (!input.confirmed) return "Confirme que a autorrevisão foi feita.";
  if (input.blockers > 0) {
    return `Há ${input.blockers} pendência(s) aberta(s): responda as pendências e encerre as da autorrevisão antes de enviar.`;
  }
  if (!input.verifierId) return "Escolha o verificador (P2).";
  if (input.p1Ids.includes(input.verifierId)) return "O verificador tem de ser outra pessoa, não o projetista que emitiu.";
  return null;
}

/** Erro no parecer do revisor, ou null. Quem emitiu (P1) nunca dá o parecer. */
export function verifierOpinionError(
  r: CycleRevision,
  a: CycleActor,
  input: { approve: boolean; blockers: number; p1Ids: (string | null | undefined)[]; comment: string },
): string | null {
  if (a.isExecutive) return "Executivo só consulta.";
  if (!inInternalCycle(r) || r.internalStage !== "VERIFICATION") return "A revisão não está em verificação.";
  if (!(r.verifierId === a.userId || a.isManager)) return "Só o verificador designado (ou o gerente) dá o parecer do revisor.";
  if (input.p1Ids.includes(a.userId)) return "Quem emitiu a revisão não pode dar o parecer do revisor.";
  if (input.approve && input.blockers > 0) {
    return `Há ${input.blockers} pendência(s) não resolvida(s): para aprovar, todas precisam estar encerradas (ou aceitas como desvio). Para devolver, reprove.`;
  }
  if (!input.approve && !input.comment.trim()) return "Explique o motivo da reprovação.";
  return null;
}

/** Erro ao dispensar o ciclo interno da revisão (só o gerente, com motivo), ou null. */
export function waiveCycleError(r: CycleRevision, a: CycleActor, reason: string): string | null {
  if (a.isExecutive || !a.isManager) return "Só o gerente dispensa o ciclo interno.";
  if (!inInternalCycle(r)) return "Esta revisão não está no ciclo interno.";
  if (r.internalStage === "VERIFIED") return "A revisão já está verificada e pronta para o cliente.";
  if (!reason.trim()) return "Informe o motivo da dispensa.";
  return null;
}

// Checklist da autorrevisão --------------------------------------------------

export const MAX_CHECKLIST_ITEMS = 40;

/** Itens do checklist digitados um por linha (vazios e repetidos saem). */
export function parseChecklistItems(text: unknown): string[] {
  return [
    ...new Set(
      String(text ?? "")
        .split(/\r?\n/)
        .map((s) => s.replace(/^[-•*\d.)\s]+/, "").trim())
        .filter(Boolean)
        .map((s) => s.slice(0, 200)),
    ),
  ].slice(0, MAX_CHECKLIST_ITEMS);
}

/** Checklist do tipo do documento; sem um próprio, o padrão (""); sem nenhum, vazio. */
export function checklistFor(
  templates: { documentType: string; items: string[] }[],
  documentType: string | null | undefined,
): string[] {
  const dt = documentType ? norm(documentType) : "";
  const own = dt ? templates.find((t) => t.documentType && norm(t.documentType) === dt) : undefined;
  return (own ?? templates.find((t) => t.documentType === ""))?.items ?? [];
}

/** Todos os itens marcados (índices recebidos do formulário). */
export function checklistComplete(items: string[], checked: unknown[]): boolean {
  const set = new Set(checked.map(String));
  return items.every((_, i) => set.has(String(i)));
}

// ---------------------------------------------------------------------------
// Depois da aprovação do cliente: emissão final direta, reabertura, reativação.

/**
 * Como nasce a próxima revisão, pelo desfecho da anterior:
 * - NORMAL: comentada/reprovada (ou primeira) — ciclo completo.
 * - DIRECT: a anterior foi aprovada pelo cliente — o P1 emite a R00 (ou a
 *   numérica seguinte) direto ao cliente, com PDF + original, sem P2 e sem trava.
 * - REOPEN: a anterior já é a emissão final entregue — o cliente reabriu;
 *   numérica seguinte pelo ciclo completo, com motivo.
 * - REACTIVATE: o documento foi cancelado (ou encerrado por um tipo de
 *   emissão que encerra, ex.: VOD) — volta com motivo (decisão provisória).
 */
export type NewRevisionMode = "NORMAL" | "DIRECT" | "REOPEN" | "REACTIVATE";

export const MODE_LABEL: Record<NewRevisionMode, string> = {
  NORMAL: "Nova revisão",
  DIRECT: "Emissão final direta ao cliente (após a aprovação)",
  REOPEN: "Reabertura pelo cliente (ciclo completo)",
  REACTIVATE: "Reativação do documento",
};

export function nextRevisionModes(
  last: { status: string; directIssue?: boolean; closesDocument?: boolean } | null | undefined,
): NewRevisionMode[] {
  if (!last) return ["NORMAL"];
  if (last.status === "CANCELLED" || (last.status === "APPROVED" && last.closesDocument)) return ["REACTIVATE"];
  if (last.status === "APPROVED") return last.directIssue ? ["REOPEN"] : ["DIRECT", "REOPEN"];
  return ["NORMAL"];
}

/** Reabrir e reativar exigem o motivo. */
export function modeNeedsReason(mode: NewRevisionMode): boolean {
  return mode === "REOPEN" || mode === "REACTIVATE";
}

/** Erro ao entregar a emissão final direta, ou null. */
export function deliverError(
  r: { status: string; directIssue: boolean },
  a: CycleActor,
  input: { hasPdf: boolean; hasOriginal: boolean },
): string | null {
  if (a.isExecutive || !(a.isManager || a.isResponsible)) return "Só o projetista do documento ou o gerente entregam a emissão final.";
  if (!r.directIssue || r.status !== "DRAFT") return "Esta revisão não é uma emissão final pendente de entrega.";
  if (!input.hasPdf) return "Anexe o PDF da emissão final.";
  if (!input.hasOriginal) return "Anexe o arquivo original (DWG ou outro): a versão aprovada vai completa pelo sistema.";
  return null;
}
