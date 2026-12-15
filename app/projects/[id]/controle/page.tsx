import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { prisma } from "@/lib/prisma";
import { requireUser, canManageProjects } from "@/lib/authz";
import { isProjectWritable } from "@/lib/tasks";
import { projectVisibility } from "@/lib/visibility";
import { Card, SectionTitle } from "@/components/ui";
import { SCurveChart } from "@/components/s-curve-chart";
import { BaselineForm } from "@/components/baseline-form";
import { loadSCurve } from "@/lib/server/s-curve-service";
import { loadHHCalibration } from "@/lib/server/hh-calibration-service";
import { HHCalibrationTable } from "@/components/hh-calibration-table";

export const dynamic = "force-dynamic";

const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const br = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split("-").reverse().join("/") : "—");

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "bad" | "good" | "warn" }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-wider text-ink-soft">{label}</p>
      <p className={clsx("mt-2 text-2xl font-semibold tabular-nums", tone === "bad" ? "text-st-stuck" : tone === "good" ? "text-teal-700" : tone === "warn" ? "text-amber-700" : "text-ink")}>
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-ink-soft">{hint}</p> : null}
    </Card>
  );
}

const idx = (v: number | null) => (v == null ? undefined : v >= 0.98 ? "good" : v >= 0.9 ? "warn" : "bad") as "good" | "warn" | "bad" | undefined;

export default async function ScheduleControlPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/projects/${id}/controle`);
  const project = await prisma.project.findFirst({
    where: { id, ...projectVisibility(user) },
    select: { id: true, name: true, status: true },
  });
  if (!project) notFound();
  const view = await loadSCurve(id, user.organizationId);
  if (!view) notFound();
  const i = view.indicators;
  const canEdit = canManageProjects(user) && isProjectWritable(project.status);
  const next = view.baselines.length ? Math.max(...view.baselines.map((b) => b.number)) + 1 : 0;
  const today = new Date().toISOString().slice(0, 10);
  const calibration = await loadHHCalibration(user.organizationId, view.hhPerA1, id);

  return (
    <div className="space-y-8">
      <section>
        <Link href={`/projects/${id}`} className="text-xs text-ink-faint hover:text-ink-soft">← {project.name}</Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Controle de prazos</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Curva S em HH: planejado pela linha de base, realizado físico pelos documentos (Emitiu = {view.issuedPct}%, Aprovou =
          100%; {nf.format(view.hhPerA1)} HH por A1), horas apontadas e tendência pelo cronograma atual. O DRI (roxo, eixo da
          direita) mostra onde o projeto trava antes de o atraso aparecer na curva.{" "}
          <Link href={`/projects/${id}/cronograma`} className="text-accent hover:underline">Abrir cronograma</Link>
          {" · "}
          <a href={`/api/reports/schedule/${id}`} target="_blank" className="text-accent hover:underline">Relatório semanal (PDF)</a>
        </p>
      </section>

      {view.activeBaseline == null ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Sem linha de base: a curva planejada aparece depois de salvar a LB0 (abaixo). Até lá, os percentuais usam o HH atual
          como referência.
        </p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Planejado hoje" value={`${nf.format(i.plannedPct)}%`} hint={`${nf.format(i.plannedHH)} de ${nf.format(i.bac)} HH (LB${view.activeBaseline ?? "—"})`} />
        <Stat label="Realizado físico" value={`${nf.format(i.earnedPct)}%`} hint={`${nf.format(i.earnedHH)} HH agregados · desvio ${i.deviationPP > 0 ? "+" : ""}${nf.format(i.deviationPP)} p.p.`} tone={i.deviationPP < -5 ? "bad" : i.deviationPP < 0 ? "warn" : "good"} />
        <Stat label="IDP (prazo)" value={i.spi == null ? "—" : i.spi.toFixed(2)} hint="Realizado ÷ planejado. Abaixo de 1 = atrás do plano." tone={idx(i.spi)} />
        <Stat label="IDC (produtividade)" value={i.cpi == null ? "—" : i.cpi.toFixed(2)} hint={`Realizado ÷ HH apontado (${nf.format(i.actualHH)} HH). Abaixo de 1 = mais horas que o A1 “vale”.`} tone={idx(i.cpi)} />
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Término na linha de base" value={br(i.baselineFinish)} />
        <Stat label="Término tendência" value={br(i.trendFinish)} tone={i.finishSlipDays != null && i.finishSlipDays > 0 ? "bad" : undefined} />
        <Stat
          label="Desvio de término"
          value={i.finishSlipDays == null ? "—" : `${i.finishSlipDays > 0 ? "+" : ""}${i.finishSlipDays} dias úteis`}
          tone={i.finishSlipDays != null && i.finishSlipDays > 0 ? "bad" : i.finishSlipDays != null ? "good" : undefined}
        />
      </section>

      <section>
        <SectionTitle hint="Fechamento semanal (sexta-feira) + hoje">Curva S × DRI</SectionTitle>
        <Card>
          <SCurveChart data={view.points} today={today} />
          {view.unlinkedDocs || view.estimatedWeights ? (
            <ul className="mt-3 space-y-0.5 text-xs text-amber-700">
              {view.unlinkedDocs ? <li>{view.unlinkedDocs} documento(s) sem atividade no cronograma ficam fora da curva — vincule no Cronograma.</li> : null}
              {view.estimatedWeights ? <li>{view.estimatedWeights} atividade(s) sem HH pesam pela duração (dias úteis × 8 h).</li> : null}
            </ul>
          ) : null}
        </Card>
      </section>

      <section>
        <SectionTitle hint="Horas apontadas contra documentos emitidos × fator configurado">Calibração do HH por A1</SectionTitle>
        <Card>
          <HHCalibrationTable result={calibration} configured={view.hhPerA1} />
        </Card>
      </section>

      <section>
        <SectionTitle hint="Congelada: datas e HH de cada atividade. Nova LB só com motivo.">Linhas de base</SectionTitle>
        <Card className="space-y-4">
          {canEdit ? <BaselineForm projectId={id} next={next} /> : null}
          {view.baselines.length ? (
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-faint">
                <tr>
                  <th className="py-1 text-left">LB</th>
                  <th className="py-1 text-left">Motivo</th>
                  <th className="py-1 text-left">Quem / quando</th>
                  <th className="py-1 text-right">Atividades</th>
                  <th className="py-1 text-right">Situação</th>
                </tr>
              </thead>
              <tbody>
                {view.baselines.map((b) => (
                  <tr key={b.id} className="border-t border-line">
                    <td className="py-1.5 font-medium">LB{b.number}</td>
                    <td className="py-1.5">{b.reason ?? "—"}</td>
                    <td className="py-1.5 text-ink-soft">{b.createdByName ?? "—"} · {br(b.createdAt)}</td>
                    <td className="py-1.5 text-right tabular-nums">{b.items}</td>
                    <td className="py-1.5 text-right">{b.active ? <span className="text-teal-700">ativa</span> : <span className="text-ink-faint">substituída</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-ink-faint">Nenhuma linha de base salva.</p>
          )}
        </Card>
      </section>
    </div>
  );
}
