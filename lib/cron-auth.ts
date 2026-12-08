import { timingSafeEqual } from "node:crypto";

/**
 * Autorização das rotas de cron — fail-closed.
 *
 * A Vercel envia `Authorization: Bearer $CRON_SECRET` em cada execução
 * agendada. Antes, as rotas só conferiam o cabeçalho *se* o segredo existisse:
 * sem a variável, a rota ficava pública. Agora:
 *
 * - sem segredo configurado (ou segredo curto demais) → nega, sempre;
 * - cabeçalho ausente ou diferente → nega;
 * - comparação em tempo constante, para não vazar o segredo por tempo de resposta.
 */
export const MIN_CRON_SECRET_LENGTH = 16;

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; reason: "misconfigured" | "unauthorized" };

export function checkCronAuth(
  secret: string | undefined | null,
  authorization: string | null,
): CronAuthResult {
  const configured = (secret ?? "").trim();
  if (configured.length < MIN_CRON_SECRET_LENGTH) {
    return { ok: false, status: 503, reason: "misconfigured" };
  }
  if (!authorization) {
    return { ok: false, status: 401, reason: "unauthorized" };
  }
  const expected = Buffer.from(`Bearer ${configured}`, "utf8");
  const received = Buffer.from(authorization, "utf8");
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return { ok: false, status: 401, reason: "unauthorized" };
  }
  return { ok: true };
}
