import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { Card, SectionTitle } from "@/components/ui";
import { ChecklistForm } from "@/components/checklist-forms";

export const dynamic = "force-dynamic";

/** Checklist da autorrevisão do projetista, por tipo de documento. */
export default async function ChecklistsPage() {
  const me = await requireRole(["ADMIN", "MANAGER"], "/settings/registers/checklists");
  const [templates, types] = await Promise.all([
    prisma.checklistTemplate.findMany({
      where: { organizationId: me.organizationId },
      orderBy: { documentType: "asc" },
      select: { id: true, documentType: true, items: true },
    }),
    prisma.document.findMany({
      where: { project: { organizationId: me.organizationId }, type: { not: null } },
      distinct: ["type"],
      select: { type: true },
      take: 200,
    }),
  ]);
  const typeOptions = types.map((t) => t.type!).filter((t) => !templates.some((x) => x.documentType === t));

  return (
    <div className="space-y-8">
      <div>
        <Link href="/settings/registers" className="text-xs text-ink-faint hover:text-ink-soft">
          ← Cadastros
        </Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Checklist da autorrevisão</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Itens que o projetista confere antes de enviar a revisão para a verificação. Cada tipo de documento pode ter o
          seu; os tipos sem checklist próprio usam o padrão. Sem nenhum checklist, a autorrevisão pede só a confirmação.
        </p>
      </div>

      {templates.map((t) => (
        <section key={t.id}>
          <SectionTitle hint={`${t.items.length} item(ns)`}>{t.documentType || "Padrão (todos os tipos sem checklist próprio)"}</SectionTitle>
          <Card>
            <ChecklistForm documentType={t.documentType} items={t.items} fixedType />
          </Card>
        </section>
      ))}

      <section>
        <SectionTitle>Novo checklist</SectionTitle>
        <Card>
          <ChecklistForm
            documentType=""
            items={[]}
            typeOptions={typeOptions}
          />
        </Card>
      </section>
    </div>
  );
}
