/**
 * Regras puras da administração da plataforma (bloqueio de login, aviso
 * geral, varredura de arquivos). Sem Prisma/Next — testável.
 */

/** Janela do bloqueio temporário de login. */
export const LOGIN_WINDOW_MINUTES = 15;
/** Falhas por e-mail dentro da janela que bloqueiam aquele e-mail. */
export const MAX_FAILURES_PER_EMAIL = 5;
/** Falhas por IP dentro da janela que bloqueiam aquele IP (ataque a vários e-mails). */
export const MAX_FAILURES_PER_IP = 30;

/**
 * Início da contagem de falhas: o começo da janela, ou o desbloqueio manual
 * feito pelo administrador, o que for mais recente.
 */
export function failureWindowStart(now: Date, unlockedAt: Date | null | undefined): Date {
  const windowStart = new Date(now.getTime() - LOGIN_WINDOW_MINUTES * 60_000);
  return unlockedAt && unlockedAt > windowStart ? unlockedAt : windowStart;
}

export function isLoginBlocked(emailFailures: number, ipFailures: number): boolean {
  return emailFailures >= MAX_FAILURES_PER_EMAIL || ipFailures >= MAX_FAILURES_PER_IP;
}

export interface NoticeWindow {
  noticeText: string | null;
  noticeStartsAt: Date | null;
  noticeEndsAt: Date | null;
}

/** Aviso geral vale se tem texto e `now` está dentro da janela (bordas abertas = sem limite). */
export function isNoticeActive(s: NoticeWindow | null | undefined, now: Date): boolean {
  if (!s?.noticeText?.trim()) return false;
  if (s.noticeStartsAt && now < s.noticeStartsAt) return false;
  if (s.noticeEndsAt && now > s.noticeEndsAt) return false;
  return true;
}

export interface BlobEntry {
  pathname: string;
  size: number;
  uploadedAt: Date;
}

export interface OrphanReport {
  /** No storage, sem registro no banco — ocupam cota à toa. */
  blobsWithoutRecord: BlobEntry[];
  /** No banco, sem arquivo no storage — o download quebra. */
  recordsWithoutBlob: { id: string; pathname: string; fileName: string }[];
  orphanBytes: number;
}

/**
 * Cruza o storage com o banco. Blobs enviados há menos de `graceMinutes` ficam
 * de fora: o upload grava o blob antes do registro, então um envio em curso
 * pareceria órfão.
 */
export function findOrphans(
  blobs: BlobEntry[],
  records: { id: string; pathname: string; fileName: string }[],
  now: Date,
  graceMinutes = 60,
): OrphanReport {
  const known = new Set(records.map((r) => r.pathname));
  const stored = new Set(blobs.map((b) => b.pathname));
  const cutoff = now.getTime() - graceMinutes * 60_000;

  const blobsWithoutRecord = blobs.filter(
    (b) => !known.has(b.pathname) && b.uploadedAt.getTime() < cutoff,
  );
  const recordsWithoutBlob = records.filter((r) => !stored.has(r.pathname));
  const orphanBytes = blobsWithoutRecord.reduce((sum, b) => sum + b.size, 0);
  return { blobsWithoutRecord, recordsWithoutBlob, orphanBytes };
}

/** Nome da branch de backup no Neon: backup-AAAAMMDD-HHMM (UTC). */
export function backupBranchName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `backup-${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}`;
}

/** Escapa um valor para CSV (separador `;`, padrão do Excel em pt-BR). */
export function csvCell(value: unknown): string {
  const s = value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
