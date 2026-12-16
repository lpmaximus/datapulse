import Link from "next/link";
import { OriginBreakdown } from "@/components/origin-breakdown";
import type { MarkupOrigin } from "@/lib/markups";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, canManageProjects } from "@/lib/authz";
import { isProjectWritable } from "@/lib/tasks";
import { ReadOnlyBanner } from "@/components/task-ui";
import { Empty } from "@/components/ui";
import { Toolbar } from "@/components/table-ui";
import { DocumentTable, loadBatchAnalysisCodes, DOCUMENT_SELECT } from "@/components/document-table";
import { Modal } from "@/components/modal";
import { DocumentDetail } from "@/components/document-detail";
import { TaskDetail } from "@/components/task-detail";
import { documentSearchFilter } from "@/lib/documents";
import { loadMarcoOptions, loadPackageList, loadPackageOptions } from "@/lib/server/package-options";
import { loadDocumentFieldOptions } from "@/lib/server/document-options";
import { PackageCreateForm } from "@/components/package-create-form";
import { rulesOf } from "@/lib/deadline-settings";
import { loadDeadlineSettings } from "@/lib/server/deadline-settings";
import { PackageList } from "@/components/package-list";
import { DocumentListImport } from "@/components/document-list-import";
import type {
  DocumentTableRow,
  UserOption,
  DisciplineRow,
  EmpresaRow,
} from "@/types/models";
import { projectVisibility } from "@/lib/visibility";

export const dynamic = "force-dynamic";

export default async function ProjectDocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; doc?: string; task?: string }>;
}) {
  const { id } = await params;
  const { q, doc: openDoc, task: openTask } = await searchParams;
  const user = await requireUser(`/projects/${id}/documents`);

  const project = await prisma.project.findFirst({
    where: { id, ...projectVisibility(user) },
    select: { id: true, name: true, status: true },
  });
  if (!project) notFound();

  const documents: DocumentTableRow[] = await prisma.document.findMany({
    where: { projectId: id, ...documentSearchFilter(q) },
    // O id desempata: a carga da LD cria todos os documentos no mesmo
    // instante, e sem critério estável a linha editada pulava de lugar.
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: DOCUMENT_SELECT,
  });

  // Onde as pendências do projeto foram achadas (autorrevisão, verificação, cliente).
  const originRows = await prisma.documentMarkup.groupBy({
    by: ["origin"],
    where: { organizationId: user.organizationId, color: { in: ["RED", "BLUE"] }, revision: { document: { projectId: id } } },
    _count: { _all: true },
  });
  const byOrigin = { SELF_REVIEW: 0, VERIFICATION: 0, CLIENT: 0, AI: 0 } as Record<MarkupOrigin, number>;
  for (const r of originRows) byOrigin[r.origin as MarkupOrigin] = r._count._all;

  // Projeto pausado/encerrado não recebe documento novo.
  const canManage = canManageProjects(user) && isProjectWritable(project.status);

  const disciplines: DisciplineRow[] = canManage
    ? await prisma.discipline.findMany({
        where: { isActive: true, organizationId: user.organizationId },
        orderBy: { tag: "asc" },
        select: {
          id: true,
          tag: true,
          name: true,
          isActive: true,
          _count: { select: { documents: true } },
        },
      })
    : [];

  const [packages, marcos, packageList] = canManage
    ? await Promise.all([
        loadPackageOptions(user.organizationId, id),
        loadMarcoOptions(user.organizationId, id),
        loadPackageList(user.organizationId, id),
      ])
    : [[], [], []];

  // Listas dos campos editáveis na linha (disciplina, empresa, responsável).
  const fields = canManage ? await loadDocumentFieldOptions(user.organizationId) : null;

  return (
    <div className="space-y-8">
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
        <div className="px-4 pt-4">
          <Link
            href={`/projects/${id}`}
            className="text-xs text-ink-faint hover:text-ink-soft"
          >
            ← {project.name}
          </Link>
          <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">Documentos</h1>
          <p className="text-sm text-ink-soft">
            Cada documento guarda o trâmite completo, da criação à aprovação final.
          </p>
          <div className="mt-3 max-w-xl">
            <OriginBreakdown byOrigin={byOrigin} title="Pendências do projeto por origem" />
          </div>
          {project.status !== "ACTIVE" ? (
            <div className="mt-3">
              <ReadOnlyBanner status={project.status} />
            </div>
          ) : null}
        </div>

        {canManage ? (
          <>
            <PackageCreateForm projectId={id} marcos={marcos} rules={rulesOf(await loadDeadlineSettings(user.organizationId, id))} />
            <PackageList packages={packageList} />
            <DocumentListImport projectId={id} />
          </>
        ) : null}

        <div>
          <Toolbar placeholder="Pesquisar por nº, nome, tipo ou disciplina" />
        </div>

        {documents.length === 0 && !canManage ? (
          <div className="p-6">
            <Empty>
              {q
                ? "Nenhum documento corresponde à busca."
                : "Nenhum documento cadastrado neste projeto."}
            </Empty>
          </div>
        ) : (
          <DocumentTable
            documents={documents}
            quickAdd={
              canManage
                ? {
                    projectId: id,
                    packages,
                    disciplines,
                    designFirms: fields?.designFirms,
                    people: fields?.people,
                  }
                : undefined
            }
            canDelete={canManage}
            edit={fields ?? undefined}
            analysisCodes={await loadBatchAnalysisCodes(user)}
          />
        )}
      </div>
      {openDoc ? (
        <Modal title="Documento" fullHref={`/documents/${openDoc}`}>
          <DocumentDetail id={openDoc} user={user} variant="modal" />
        </Modal>
      ) : null}
      {openTask ? (
        <Modal title="Pacote" fullHref={`/projects/${id}/tasks/${openTask}`}>
          <TaskDetail id={id} taskId={openTask} user={user} variant="modal" />
        </Modal>
      ) : null}
    </div>
  );
}
