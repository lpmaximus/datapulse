/**
 * Regras compartilhadas (servidor e navegador) dos arquivos do projeto.
 * Sem imports de servidor: o formulário de envio também usa isto.
 */

/**
 * Teto por arquivo: 10 MB na fase beta (decisão de 12/12/2026), para conter o
 * armazenamento no plano atual. Vale para todo envio — arquivos do projeto,
 * PDF da revisão, PDF comentado e arquivo original — no navegador, no token
 * de upload e no registro pelo servidor.
 */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Teto do store inteiro (compartilhado entre organizações). A cota gratuita do
 * Blob é 1 GB e, ao estourar, a Vercel bloqueia o Blob por 30 dias — melhor
 * recusar antes, com folga. Sobe com o plano: defina BLOB_STORE_CAP_MB na
 * Vercel ao assinar o armazenamento pago.
 */
export const DEFAULT_STORE_CAP_MB = 900;

/**
 * Cota padrão por workspace (organização), em MB. Cada organização pode ter a
 * sua em `Organization.storageQuotaMb`. Ajustável por WORKSPACE_QUOTA_MB.
 * Valor provisório: a cota definitiva é decisão da etapa 0 do plano do beta.
 */
export const DEFAULT_WORKSPACE_QUOTA_MB = 500;

const MB = 1024 * 1024;

function envMb(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Teto do store inteiro, em bytes (só no servidor o env existe; no navegador vale o padrão). */
export function storeCapBytes(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number {
  return envMb(env.BLOB_STORE_CAP_MB, DEFAULT_STORE_CAP_MB) * MB;
}

/** Cota de um workspace, em bytes: a da organização, ou o padrão da plataforma. */
export function workspaceQuotaBytes(
  orgQuotaMb: number | null | undefined,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): number {
  const mb = orgQuotaMb && orgQuotaMb > 0 ? orgQuotaMb : envMb(env.WORKSPACE_QUOTA_MB, DEFAULT_WORKSPACE_QUOTA_MB);
  return mb * MB;
}

/** @deprecated use storeCapBytes(). Mantido para telas que mostram o teto. */
export const ORG_QUOTA_BYTES = DEFAULT_STORE_CAP_MB * MB;

export interface QuotaInput {
  storeUsed: number;
  storeCap: number;
  orgUsed: number;
  orgQuota: number;
}

/**
 * Quanto ainda cabe: o menor entre o que sobra no store da plataforma e o que
 * sobra na cota do workspace. `scope` diz qual dos dois limita — para a
 * mensagem de erro apontar o limite certo.
 */
export function remainingQuota(q: QuotaInput): { bytes: number; scope: "store" | "workspace" } {
  const store = q.storeCap - q.storeUsed;
  const workspace = q.orgQuota - q.orgUsed;
  return workspace <= store
    ? { bytes: Math.max(0, workspace), scope: "workspace" }
    : { bytes: Math.max(0, store), scope: "store" };
}

export function quotaMessage(scope: "store" | "workspace"): string {
  return scope === "workspace"
    ? "Limite de armazenamento do seu workspace atingido. Exclua arquivos antigos ou fale com o suporte para ampliar a cota."
    : "Limite de armazenamento da plataforma atingido. Fale com o suporte.";
}

/** SHA-256 em hex minúsculo (64 caracteres). */
export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

export const ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
  "application/x-zip-compressed",
];

/** Sugestões de tipo — o campo é livre, como `Milestone.type`. */
export const FILE_KIND_SUGGESTIONS = [
  "Ordem de serviço",
  "Processo SEI",
  "Contrato",
  "Controle",
  "ART",
  "Proposta",
  "Ata",
  "Outro",
];

/** Tipos exibidos direto no navegador; o resto baixa. */
export const INLINE_CONTENT_TYPES = ["application/pdf", "image/png", "image/jpeg", "text/plain"];

export function blobPrefix(projectId: string): string {
  return `projetos/${projectId}/`;
}

/** Caminho válido do projeto: prefixo + um único nome seguro (sem `..`, `/` extra ou símbolo). */
export function isBlobPathnameFor(projectId: string, pathname: string): boolean {
  if (!pathname.startsWith(blobPrefix(projectId))) return false;
  return /^[A-Za-z0-9._-]+$/.test(pathname.slice(blobPrefix(projectId).length));
}

/** `text/plain; charset=utf-8` -> `text/plain`. */
export function baseContentType(value: string): string {
  return value.split(";")[0].trim().toLowerCase();
}

/** Nome seguro para o caminho do blob: sem acento, espaço ou símbolo. */
export function safeBlobName(name: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .slice(-120);
  return cleaned || "arquivo";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
