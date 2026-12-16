import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { isProjectWritable } from "@/lib/tasks";
import { Card, SectionTitle } from "@/components/ui";
import { MsProjectImport } from "@/components/msproject-import";
import { ReadOnlyBanner } from "@/components/task-ui";

export const dynamic = "force-dynamic";

const br = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ").split(" ").map((p, i) => (i === 0 ? p.split("-").reverse().join("/") : p)).join(" ");

export default async function MsProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireRole(["ADMIN", "MANAGER"], `/projects/${id}/cronograma/msproject`);
  const project = await prisma.project.findFirst({
    where: { id, organizationId: me.organizationId },
    select: { id: true, name: true, status: true },
  });
  if (!project) notFound();
  const history = await prisma.scheduleExchange.findMany({
    where: { projectId: id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return (
    <div className="space-y-8">
      <section>
        <Link href={`/projects/${id}/cronograma`} className="text-xs text-ink-faint hover:text-ink-soft">← Cronograma — {project.name}</Link>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Troca com o MS Project</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          O DataPulse é o cronograma; o Project é opcional. Exporte para abrir no Project (com o avanço físico calculado pelos
          documentos) e importe de volta o arquivo salvo como XML. Cada tarefa é casada pelo UID do Project — nada é apagado, e
          o realizado do Project (% concluído, início e término reais) entra nas atividades sem documentos — onde há documento, o avanço vem dele. Atividade concluída fica nas datas reais; o que não começou é reprogramado a partir de hoje. Datas alteradas entram no histórico de prazo com
          origem “MS Project”.
        </p>
      </section>
      <ReadOnlyBanner status={project.status} />

      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>Exportar</SectionTitle>
          <Card className="space-y-2 text-sm">
            <p>XML (MSPDI) com EDT, durações, predecessoras, calendário com os feriados do projeto, trabalho em HH, linha de base ativa e % físico.</p>
            <a href={`/api/projects/${id}/mspdi`} className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
              <Download size={14} /> Baixar XML para o Project
            </a>
            <p className="text-xs text-ink-faint">No Project: Arquivo › Abrir › tipo “XML”. Linhas sem UID recebem um na primeira exportação.</p>
          </Card>
        </div>
        <div>
          <SectionTitle>Importar</SectionTitle>
          <Card>{isProjectWritable(project.status) ? <MsProjectImport projectId={id} /> : <p className="text-sm text-ink-faint">Projeto somente leitura.</p>}</Card>
        </div>
      </section>

      <section>
        <SectionTitle>Histórico de trocas</SectionTitle>
        <Card>
          {history.length ? (
            <table className="w-full text-sm">
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-line last:border-0">
                    <td className="py-1.5 text-ink-soft">{br(h.createdAt)}</td>
                    <td className="py-1.5">{h.direction === "IMPORT" ? "Importação" : "Exportação"}</td>
                    <td className="py-1.5">{h.fileName}</td>
                    <td className="py-1.5 text-ink-soft">
                      {h.direction === "IMPORT" ? `${h.created} nova(s), ${h.updated} atualizada(s)${h.cancelled ? `, ${h.cancelled} cancelada(s)` : ""}${h.baseline ? ", com LB" : ""}` : ""}
                    </td>
                    <td className="py-1.5 text-right text-ink-soft">{h.userName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-ink-faint">Nenhuma troca ainda.</p>
          )}
        </Card>
      </section>
    </div>
  );
}
