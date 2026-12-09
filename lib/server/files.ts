import { createHash } from "node:crypto";
import { get } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { remainingQuota, storeCapBytes, workspaceQuotaBytes } from "@/lib/files";

/**
 * Bytes usados no store inteiro (todas as organizações). É este número que a
 * Vercel limita, então é ele que o teto da plataforma protege.
 */
export async function storeUsedBytes(): Promise<number> {
  const agg = await prisma.projectFile.aggregate({ _sum: { sizeBytes: true } });
  return agg._sum.sizeBytes ?? 0;
}

/** Bytes já usados pela organização em arquivos de projeto. */
export async function orgUsedBytes(organizationId: string): Promise<number> {
  const agg = await prisma.projectFile.aggregate({
    where: { organizationId },
    _sum: { sizeBytes: true },
  });
  return agg._sum.sizeBytes ?? 0;
}

/** Cota do workspace em bytes (a da organização ou o padrão). */
export async function orgQuotaBytes(organizationId: string): Promise<number> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { storageQuotaMb: true },
  });
  return workspaceQuotaBytes(org?.storageQuotaMb);
}

/** Quanto ainda cabe para a organização, considerando o workspace e a plataforma. */
export async function remainingFor(organizationId: string) {
  const [storeUsed, orgUsed, orgQuota] = await Promise.all([
    storeUsedBytes(),
    orgUsedBytes(organizationId),
    orgQuotaBytes(organizationId),
  ]);
  return remainingQuota({ storeUsed, storeCap: storeCapBytes(), orgUsed, orgQuota });
}

/** SHA-256 (hex) de um fluxo de bytes, sem carregar o arquivo inteiro na memória. */
export async function sha256OfStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const hash = createHash("sha256");
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) hash.update(value);
  }
  return hash.digest("hex");
}

/** Lê o blob privado e devolve o SHA-256 do conteúdo, ou null se não existir. */
export async function sha256OfBlob(pathname: string): Promise<string | null> {
  const result = await get(pathname, { access: "private" });
  if (!result || !result.stream) return null;
  return sha256OfStream(result.stream);
}
