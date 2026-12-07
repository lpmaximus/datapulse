import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { isNoticeActive } from "@/lib/platform";

/**
 * Configuração global (linha única). `cache` evita uma consulta por chamada
 * dentro da mesma requisição — o layout e o getCurrentUser leem juntos.
 */
export const getSystemSettings = cache(async () => {
  return prisma.systemSetting.findUnique({ where: { id: "global" } });
});

export async function isMaintenanceMode(): Promise<boolean> {
  return Boolean((await getSystemSettings())?.maintenanceMode);
}

/** Aviso geral vigente agora, ou null. */
export async function getActiveNotice(): Promise<string | null> {
  const s = await getSystemSettings();
  return s && isNoticeActive(s, new Date()) ? s.noticeText!.trim() : null;
}
