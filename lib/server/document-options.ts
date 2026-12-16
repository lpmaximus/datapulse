import { prisma } from "@/lib/prisma";
import type { DocumentFieldOptions } from "@/types/models";

/**
 * Cadastros que preenchem os campos do documento na lista: disciplina,
 * empresa (projetista) e pessoas. Só os ativos da organização — o mesmo
 * conjunto que a tela do documento oferece.
 */
export async function loadDocumentFieldOptions(
  organizationId: string,
): Promise<DocumentFieldOptions> {
  const [disciplines, designFirms, people] = await Promise.all([
    prisma.discipline.findMany({
      where: { isActive: true, organizationId },
      orderBy: { tag: "asc" },
      select: { id: true, tag: true },
    }),
    prisma.empresa.findMany({
      where: { isActive: true, organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findMany({
      where: { isActive: true, organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  return { disciplines, designFirms, people };
}
