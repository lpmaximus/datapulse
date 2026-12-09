import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { MeasurementForm, type FormatLine } from "@/components/measurement-form";
import { MEASUREMENT_STATUS_LABEL, isActiveMeasurement } from "@/lib/measurements";
import {
  loadAssigneeSuggestions,
  loadMeasurableRevisions,
  loadMeasurement,
  toFormRow,
} from "@/lib/server/measurement-service";

export const dynamic = "force-dynamic";

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const br = (n: number) => String(n).replace(".", ",");

export default async function EditMeasurementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireRole(["ADMIN", "MANAGER"], `/measurements/${id}/edit`);
  const m = await loadMeasurement(user.organizationId, id);
  if (!m) notFound();
  const active = isActiveMeasurement(m.status);

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: { name: true, legalName: true, taxId: true },
  });
  const revisions = await loadMeasurableRevisions(user.organizationId, {
    clientId: m.client.id,
    excludeMeasurementId: m.id,
  });
  // BM substituído/cancelado não ocupa saldo: os outros BMs não limitam a edição.
  const rows = revisions.map((r) => {
    const row = toFormRow(r);
    return active ? row : { ...row, remainingPercent: 100 };
  });
  // Data do sistema por revisão: preenche a linha quando o BM foi montado
  // antes de a data de envio existir.
  const knownDate = new Map(revisions.map((r) => [r.revisionId, r.issuedAt]));
  const initialLines: FormatLine[] = m.items
    .filter((it) => it.kind === "FORMAT" && it.revisionId)
    .map((it) => ({
      key: it.id,
      revisionId: it.revisionId!,
      sheets: String(it.sheetCount),
      percent: br(it.percent),
      price: br(it.unitPrice),
      date: iso(it.executionDate ?? knownDate.get(it.revisionId!) ?? null),
      assignee: it.assigneeName ?? "",
      clientRef: it.clientMeasurementNumber ?? "",
    }));
  const assignees = await loadAssigneeSuggestions(user.organizationId);
  const initialOthers = m.items
    .filter((it) => it.kind === "OTHER")
    .map((it) => ({ description: it.description, qty: br(it.quantity), unit: it.unit ?? "", price: br(it.unitPrice), clientRef: it.clientMeasurementNumber ?? "" }));

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/measurements/${m.id}`} className="text-xs text-ink-faint hover:text-ink-soft">
          ← {m.code}
        </Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Editar {m.code}</h1>
        {m.status !== "DRAFT" ? (
          <p className="mt-2 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800">
            Este BM está <b>{MEASUREMENT_STATUS_LABEL[m.status]}</b>. A edição corrige o lançamento e mantém a situação
            {m.status === "APPROVED"
              ? "; o valor aprovado acompanha o novo total (a glosa, se houver, é mantida)."
              : m.status === "SENT"
                ? "; se o contratante já recebeu, envie o PDF atualizado."
                : "; ele continua sem contar como medido."}
          </p>
        ) : null}
      </div>
      <MeasurementForm
        clientId={m.client.id}
        clientName={m.client.name}
        orgIssuer={{ name: org?.legalName || org?.name || "", taxId: org?.taxId ?? null }}
        rows={rows}
        assignees={assignees}
        initialLines={initialLines}
        initialOthers={initialOthers}
        submitLabel={m.status === "DRAFT" ? "Salvar rascunho" : "Salvar alterações"}
        defaults={{
          measurementId: m.id,
          issuerName: m.issuerName ?? "",
          issuerTaxId: m.issuerTaxId ?? "",
          number: m.number,
          periodLabel: m.periodLabel,
          periodStart: iso(m.periodStart),
          periodEnd: iso(m.periodEnd),
          issuedAt: iso(m.issuedAt),
          notes: m.notes ?? "",
        }}
      />
    </div>
  );
}
