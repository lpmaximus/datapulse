/**
 * Termos de Uso e Política de Privacidade — versão vigente.
 *
 * Trocar o texto (lib/legal-texts.ts) de forma que mude direitos ou deveres
 * exige trocar LEGAL_VERSION: todo usuário vê a tela de aceite de novo no
 * próximo acesso. Correção de digitação não precisa.
 *
 * Enquanto LEGAL_IS_DRAFT for true, as páginas mostram o aviso de texto
 * provisório (o definitivo vem da revisão jurídica).
 */
export const LEGAL_VERSION = "2026-12-11-provisorio";
export const LEGAL_IS_DRAFT = true;

/** O usuário precisa aceitar a versão vigente antes de usar o sistema. */
export function needsLegalAcceptance(acceptedVersion: string | null | undefined): boolean {
  return acceptedVersion !== LEGAL_VERSION;
}

/** Caixa marcada no formulário de aceite (checkbox HTML envia "on"). */
export function isAcceptChecked(value: FormDataEntryValue | null): boolean {
  return value === "on" || value === "1" || value === "true";
}
