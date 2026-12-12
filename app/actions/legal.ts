"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { LEGAL_VERSION, isAcceptChecked } from "@/lib/legal";
import { safeNext } from "@/lib/workspaces";
import { audit, requestIp } from "@/lib/server/audit";

export interface LegalFormState {
  error?: string;
}

/**
 * Aceite da versão vigente dos Termos de Uso e da Política de Privacidade.
 * Usa getCurrentUser (não requireUser): quem ainda não aceitou é justamente
 * quem requireUser barra. Só grava o próprio usuário da sessão.
 */
export async function acceptLegalTerms(_prev: LegalFormState, formData: FormData): Promise<LegalFormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sessão expirada. Entre novamente." };
  if (!isAcceptChecked(formData.get("aceite"))) {
    return { error: "Marque a caixa para confirmar que leu e aceita os documentos." };
  }

  const ip = await requestIp();
  let userAgent: string | null = null;
  try {
    userAgent = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  } catch {
    userAgent = null;
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.legalAcceptance.create({
      data: { userId: user.id, userEmail: user.email, version: LEGAL_VERSION, ip, userAgent, acceptedAt: now },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { legalAcceptedVersion: LEGAL_VERSION, legalAcceptedAt: now },
    }),
  ]);
  await audit({
    actor: { id: user.id, email: user.email },
    action: "legal.accept",
    summary: `Aceitou os Termos de Uso e a Política de Privacidade (versão ${LEGAL_VERSION}).`,
    targetType: "User",
    targetId: user.id,
  });

  redirect(safeNext(String(formData.get("next") ?? "")));
}
