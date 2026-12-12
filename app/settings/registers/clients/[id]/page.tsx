import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { Card, SectionTitle, Empty } from "@/components/ui";
import {
  IssueTypeCreateForm,
  IssueTypeRow,
  IssueTypeSeedForm,
  type IssueTypeRowData,
} from "@/components/issue-type-forms";

export const dynamic = "force-dynamic";

/** Tipos de emissão do cliente (código + descrição do selo). */
export default async function ClientIssueTypesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireRole(["ADMIN", "MANAGER"], `/settings/registers/clients/${id}`);
  const client = await prisma.client.findFirst({
    where: { id, organizationId: me.organizationId },
    select: { id: true, name: true, code: true },
  });
  if (!client) notFound();

  const types: IssueTypeRowData[] = await prisma.issueType.findMany({
    where: { clientId: client.id },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: {
      id: true,
      code: true,
      description: true,
      closesDocument: true,
      phases: true,
      documentTypes: true,
      sortOrder: true,
      isActive: true,
      _count: { select: { revisions: true } },
    },
  });

  return (
    <div className="space-y-8">
      <div>
        <Link href="/settings/registers" className="text-xs text-ink-faint hover:text-ink-soft">
          ← Cadastros
        </Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">
          Tipos de emissão — {client.name}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Código e descrição que o cliente usa no selo (ex.: IFA — Para aprovação). A escolha é
          obrigatória no envio de cada revisão deste cliente. Cada código pode valer só em uma fase
          (alfabética, antes da 1ª aprovação; numérica, depois) ou só em alguns tipos de documento;
          sem restrição, vale sempre. Tipo já usado é desativado, nunca excluído.
        </p>
      </div>

      <section>
        <SectionTitle hint={`${types.length} tipo(s)`}>Tipos cadastrados</SectionTitle>
        <Card>
          {types.length === 0 ? (
            <div className="space-y-4">
              <Empty>Nenhum tipo de emissão cadastrado.</Empty>
              <IssueTypeSeedForm clientId={client.id} />
            </div>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-ink-faint">
                  <th className="w-16 px-3 py-2 font-medium">Ativo</th>
                  <th className="px-3 py-2 font-medium">Código</th>
                  <th className="px-3 py-2 font-medium">Descrição</th>
                  <th className="px-3 py-2 font-medium">Vale em</th>
                  <th className="px-3 py-2 text-right font-medium">Revisões</th>
                </tr>
              </thead>
              <tbody>
                {types.map((t) => (
                  <IssueTypeRow key={t.id} t={t} />
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </section>

      <section>
        <SectionTitle>Novo tipo de emissão</SectionTitle>
        <Card>
          <IssueTypeCreateForm clientId={client.id} />
        </Card>
      </section>
    </div>
  );
}
