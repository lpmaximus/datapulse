import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

/** IP de quem fez a requisição (atrás do proxy da Vercel). */
export async function requestIp(): Promise<string | null> {
  try {
    const h = await headers();
    const fwd = h.get("x-forwarded-for");
    return (fwd ? fwd.split(",")[0].trim() : h.get("x-real-ip"))?.slice(0, 64) || null;
  } catch {
    return null;
  }
}

export interface AuditEntry {
  actor: { id: string | null; email: string };
  action: string;
  summary: string;
  targetType?: string;
  targetId?: string;
}

/**
 * Grava um registro de auditoria. Só INSERT — nada no sistema edita ou apaga.
 * Falha de auditoria não derruba a ação, mas fica no log do servidor.
 */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actor.id,
        actorEmail: entry.actor.email,
        action: entry.action,
        summary: entry.summary.slice(0, 500),
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        ip: await requestIp(),
      },
    });
  } catch (error) {
    console.error("[audit] falha ao gravar", entry.action, error);
  }
}
