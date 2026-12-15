import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Card } from "@/components/ui";
import { PhysicalProgressChart } from "@/components/physical-progress-chart";
import {
  documentMilestones,
  progressSummary,
  realizedCurve,
  weightDocuments,
} from "@/lib/physical-progress";
import { loadDeadlineSettings } from "@/lib/server/deadline-settings";
import type { SheetFormat } from "@/lib/documents";

const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/**
 * Avanço físico real do projeto pelos documentos (marcos Emitiu / Aprovou),
 * ponderado por A1 eq × HH, com a curva realizada e os documentos em produção
 * com prazo vencido.
 */
export async function DocumentProgressSection({
  projectId,
  organizationId,
  canConfigure,
}: {
  projectId: string;
  organizationId: string;
  canConfigure: boolean;
}) {
  const now = new Date();
  const [settings, docs] = await Promise.all([
    loadDeadlineSettings(organizationId, projectId),
    prisma.document.findMany({
      where: { projectId },
      select: {
        id: true,
        number: true,
        name: true,
        sheetFormat: true,
        sheetCount: true,
        revisions: {
          select: {
            id: true,
            name: true,
            status: true,
            sequence: true,
            milestoneId: true,
            dueAt: true,
            transitions: {
              where: { action: { in: ["SUBMITTED", "APPROVED"] } },
              select: { action: true, createdAt: true },
            },
          },
        },
      },
    }),
  ]);
  if (docs.length === 0) return null;

  const weighted = weightDocuments(
    docs.map((d) =>
      documentMilestones({ ...d, sheetFormat: d.sheetFormat as SheetFormat | null }),
    ),
  );
  const s = progressSummary(weighted, now, settings.issuedProgressPct, settings.hhPerA1);
  const curve = realizedCurve(weighted, now, settings.issuedProgressPct, settings.hhPerA1);

  // Documento em produção (revisão atual rascunho sem pacote) com prazo vencido.
  const overdueProduction = docs
    .map((d) => {
      const cur = [...d.revisions].sort((a, b) => b.sequence - a.sequence)[0];
      return { d, cur };
    })
    .filter(({ cur }) => cur && cur.status === "DRAFT" && !cur.milestoneId && cur.dueAt && cur.dueAt < now)
    .sort((a, b) => (a.cur!.dueAt!.getTime() - b.cur!.dueAt!.getTime()));

  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Avanço físico real — documentos</h2>
        {canConfigure ? (
          <Link href={`/projects/${projectId}/prazos`} className="text-xs text-accent hover:underline">
            Prazos e avanço do projeto
          </Link>
        ) : null}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <Card className="space-y-3">
          <p className="text-xs uppercase tracking-wider text-ink-soft">Avanço físico</p>
          <p className="text-3xl font-semibold tabular-nums text-ink">{nf.format(s.pct)}%</p>
          <div className="h-2 overflow-hidden rounded-full bg-sunken">
            <div className="h-full bg-teal-600" style={{ width: `${Math.min(100, s.pct)}%` }} />
          </div>
          <ul className="space-y-1 text-xs text-ink-soft">
            <li>
              {s.approved} aprovado(s) · {s.issued - s.approved} emitido(s) aguardando aprovação ·{" "}
              {s.documents - s.issued} em produção
            </li>
            <li>
              {nf.format(s.earnedHH)} de {nf.format(s.totalHH)} HH ({nf.format(s.totalA1)} A1 eq ×{" "}
              {nf.format(settings.hhPerA1)} HH)
            </li>
            <li>
              Critério: Emitiu = {settings.issuedProgressPct}% · Aprovou = 100%
            </li>
            {s.withoutFormat > 0 ? (
              <li className="text-amber-700">
                {s.withoutFormat} documento(s) sem formato entram com o peso médio.
              </li>
            ) : null}
          </ul>
        </Card>
        <Card>
          <p className="mb-2 text-xs uppercase tracking-wider text-ink-soft">Curva realizada (semanal)</p>
          <PhysicalProgressChart data={curve} />
        </Card>
      </div>
      {overdueProduction.length > 0 ? (
        <Card>
          <p className="mb-2 flex items-center gap-1.5 text-xs uppercase tracking-wider text-st-stuck">
            <AlertCircle size={14} /> Em produção com prazo vencido ({overdueProduction.length})
          </p>
          <ul className="divide-y divide-line text-sm">
            {overdueProduction.slice(0, 10).map(({ d, cur }) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-1.5">
                <Link href={`/projects/${projectId}/documents?doc=${d.id}`} className="truncate hover:text-accent">
                  {d.number ? `${d.number} — ` : ""}
                  {d.name} <span className="text-ink-faint">· rev. {cur!.name}</span>
                </Link>
                <span className="shrink-0 tabular-nums text-st-stuck">
                  venceu {cur!.dueAt!.toISOString().slice(8, 10)}/{cur!.dueAt!.toISOString().slice(5, 7)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
