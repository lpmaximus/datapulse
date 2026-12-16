"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import clsx from "clsx";
import { AlertCircle, Check, ChevronDown } from "lucide-react";
import { DocumentBatchBar } from "@/components/document-batch-bar";
import { ResizableTable, Th, Td, RowCheckbox } from "@/components/table-ui";
import { DocumentQuickAdd, type DocumentQuickAddConfig } from "@/components/document-quick-add";
import { DeleteButton } from "@/components/delete-button";
import { deleteDocument } from "@/app/actions/documents";
import { MODAL_PARAMS } from "@/components/modal";
import {
  DocumentStatusChip,
  StatusDistribution,
  StuckBadge,
} from "@/components/document-status";
import {
  SHEET_FORMATS,
  SHEET_FORMAT_A1,
  a1Equivalent,
  daysBetween,
  formatA1,
  isInProduction,
  effectiveProgress,
  weightedProduction,
  sumA1Equivalent,
  primaryDocumentCode,
  secondaryDocumentCode,
  type AnalysisCodeLike,
} from "@/lib/documents";
import { formatDate } from "@/lib/format";
import { CellNumber, CellSelect, CellText } from "@/components/document-cell";
import type { DocumentFieldOptions, DocumentTableRow, RevisionRow } from "@/types/models";

/** Revisão vigente = a de maior sequência (mesma regra de document-table.tsx). */
function currentRevision(doc: DocumentTableRow): RevisionRow | null {
  return doc.revisions[0] ?? null;
}

/** Status que encerram o trâmite do documento — vão para o grupo "Concluídos". */
const CLOSED_STATUSES = new Set(["APPROVED", "SUPERSEDED", "CANCELLED"]);

function isClosed(doc: DocumentTableRow): boolean {
  const rev = currentRevision(doc);
  return rev ? CLOSED_STATUSES.has(rev.status) : false;
}

interface Group {
  key: string;
  title: string;
  /** Classe de texto do título e de borda da faixa lateral. */
  tone: { text: string; bar: string };
  rows: DocumentTableRow[];
}

/**
 * Quadro de documentos no padrão monday.com: grupos recolhíveis com faixa
 * lateral colorida, status em célula sólida e rodapé-resumo por grupo.
 * Reutilizado na visão do projeto e na geral.
 */
export function DocumentBoard({
  documents,
  showProject = false,
  quickAdd,
  canDelete = false,
  edit,
  analysisCodes,
}: {
  documents: DocumentTableRow[];
  showProject?: boolean;
  /** Mostra o botão de excluir em cada linha e a exclusão em lote. */
  canDelete?: boolean;
  /** Presente: tipo, disciplina, formato, empresa e responsável viram campos
   * editáveis na própria linha, com estas listas nos que são seleção. */
  edit?: DocumentFieldOptions;
  /** Códigos de parecer: presentes, a seleção permite parecer em lote. */
  analysisCodes?: AnalysisCodeLike[];
  /** Linha de cadastro direto, exibida ao final do grupo "Em andamento". */
  quickAdd?: DocumentQuickAddConfig;
}) {
  const groups: Group[] = [
    {
      key: "open",
      title: "Em andamento",
      tone: { text: "text-accent", bar: "bg-accent" },
      rows: documents.filter((d) => !isClosed(d)),
    },
    {
      key: "closed",
      title: "Concluídos",
      tone: { text: "text-st-done", bar: "bg-st-done" },
      rows: documents.filter(isClosed),
    },
  ];

  // Seleção em massa: imprimir, parecer e excluir em lote. O estado mora no
  // quadro inteiro (as duas tabelas, Em andamento e Concluídos, somam para a
  // mesma ação), não em cada BoardGroup.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const validIds = useMemo(() => new Set(documents.map((d) => d.id)), [documents]);

  function toggleOne(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleMany(ids: string[], checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  // Busca/filtro troca a lista de documentos sob o mesmo componente — tira
  // da seleção quem saiu da lista, para o contador e o PDF não mentirem.
  const selectedHere = [...selected].filter((id) => validIds.has(id));
  const inReviewCount = documents.filter(
    (d) => selected.has(d.id) && currentRevision(d)?.status === "IN_REVIEW",
  ).length;

  return (
    <div className="space-y-3 py-2">
      <DocumentBatchBar
        ids={selectedHere}
        inReviewCount={inReviewCount}
        analysisCodes={analysisCodes}
        canDelete={canDelete}
        onClear={() => setSelected(new Set())}
      />

      <div className="space-y-8">
        {groups
          // O grupo de concluídos vazio só ocupa espaço; o de andamento fica
          // sempre, porque é onde o cadastro direto aparece.
          .filter((g) => g.key === "open" || g.rows.length > 0)
          .map((g) => (
            <BoardGroup
              key={g.key}
              group={g}
              showProject={showProject}
              quickAdd={g.key === "open" ? quickAdd : undefined}
              canDelete={canDelete}
              edit={edit}
              selected={selected}
              onToggleOne={toggleOne}
              onToggleMany={toggleMany}
            />
          ))}
      </div>
    </div>
  );
}

interface ProjectGroup {
  id: string;
  name: string;
  rows: DocumentTableRow[];
}

/**
 * Agrupa os documentos por projeto, com os projetos em ordem alfabética
 * (pt-BR, sem diferenciar acento/maiúscula). Dentro de cada projeto, mantém
 * a ordem recebida.
 */
function groupByProject(rows: DocumentTableRow[]): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const d of rows) {
    const id = d.project.id;
    let g = map.get(id);
    if (!g) {
      g = { id, name: d.project.name, rows: [] };
      map.set(id, g);
    }
    g.rows.push(d);
  }
  return [...map.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base", numeric: true }),
  );
}

function BoardGroup({
  group,
  showProject,
  quickAdd,
  canDelete,
  edit,
  selected,
  onToggleOne,
  onToggleMany,
}: {
  group: Group;
  showProject: boolean;
  quickAdd?: DocumentQuickAddConfig;
  canDelete: boolean;
  edit?: DocumentFieldOptions;
  selected: Set<string>;
  onToggleOne: (id: string, checked: boolean) => void;
  onToggleMany: (ids: string[], checked: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(() => new Set());
  const now = new Date();

  function toggleProject(id: string) {
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const revisions = group.rows
    .map(currentRevision)
    .filter((r): r is RevisionRow => r != null);
  const dueDates = revisions
    .map((r) => r.dueAt)
    .filter((d): d is Date => d != null)
    .map((d) => new Date(d).getTime())
    .sort((a, b) => a - b);

  const a1 = sumA1Equivalent(group.rows);
  // Avanço físico do grupo em A1 equivalente (produção ponderada pelo formato).
  const produced = weightedProduction(
    group.rows.map((d) => ({
      sheetFormat: d.sheetFormat,
      sheetCount: d.sheetCount,
      revision: currentRevision(d),
    })),
  );

  // Colunas antes de "Formato": seleção, documento, [projeto], tipo, disciplina.
  const colsBeforeFormat = showProject ? 5 : 4;

  // "Selecionar todos" marca/desmarca as linhas desta tabela (este grupo —
  // Em andamento ou Concluídos tem cada um a sua), não o quadro inteiro.
  const groupIds = group.rows.map((d) => d.id);
  const selectedInGroup = groupIds.filter((id) => selected.has(id)).length;
  const allSelected = groupIds.length > 0 && selectedInGroup === groupIds.length;
  const someSelected = selectedInGroup > 0 && !allSelected;

  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          "mb-2 flex items-center gap-1.5 rounded-md px-1 text-lg font-medium hover:bg-canvas",
          group.tone.text,
        )}
      >
        <ChevronDown
          size={18}
          className={clsx("transition-transform", !open && "-rotate-90")}
        />
        {group.title}
        <span className="ml-1 text-sm font-normal text-ink-faint">
          {group.rows.length} documento{group.rows.length === 1 ? "" : "s"}
        </span>
      </button>

      {open ? (
        <div className="dp-scroll relative overflow-x-auto">
          <span
            aria-hidden
            className={clsx("absolute inset-y-0 left-0 w-1.5 rounded-l-md", group.tone.bar)}
          />
          <ResizableTable id="documents-board" className="w-full border-collapse border-y border-line">
            <thead className="bg-surface">
              <tr>
                <Th className="w-10 pl-4" resizable={false}>
                  <RowCheckbox
                    ariaLabel={`Selecionar todos os documentos em ${group.title}`}
                    checked={allSelected}
                    indeterminate={someSelected}
                    onChange={(checked) => onToggleMany(groupIds, checked)}
                  />
                </Th>
                <Th className="min-w-[260px]">Documento</Th>
                {showProject ? <Th className="min-w-[160px]">Projeto</Th> : null}
                <Th className="min-w-[130px]">Tipo</Th>
                <Th>Disciplina</Th>
                {/* Chave nova: a coluna agora tem seletor e quantidade, e a
                    largura que estava guardada no navegador era estreita demais. */}
                <Th className="min-w-[220px]" resizeKey="formato-edicao">
                  Formato
                </Th>
                <Th>Rev.</Th>
                <Th className="w-[140px]">Status</Th>
                <Th>Parecer</Th>
                <Th className="min-w-[150px]">Empresa</Th>
                <Th className="min-w-[150px]">Responsável</Th>
                <Th align="right">Revisões</Th>
                <Th className="w-[140px]">Prazo</Th>
                <Th className="w-12" resizable={false}>
                  <span className="sr-only">Excluir</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {showProject
                ? groupByProject(group.rows).map((pg) => {
                    const collapsed = collapsedProjects.has(pg.id);
                    return (
                      <Fragment key={pg.id}>
                        <tr className="border-b border-line bg-canvas">
                          <td colSpan={99} className="py-2 pl-4 pr-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleProject(pg.id)}
                                aria-label={collapsed ? "Expandir projeto" : "Recolher projeto"}
                                className="rounded p-0.5 text-ink-faint hover:bg-line"
                              >
                                <ChevronDown
                                  size={16}
                                  className={clsx("transition-transform", collapsed && "-rotate-90")}
                                />
                              </button>
                              <Link
                                href={`/projects/${pg.id}`}
                                className="text-sm font-semibold text-ink hover:underline"
                              >
                                {pg.name}
                              </Link>
                              <span className="text-xs text-ink-faint">
                                {pg.rows.length} documento{pg.rows.length === 1 ? "" : "s"}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {collapsed
                          ? null
                          : pg.rows.map((d) => (
                              <DocumentRow
                                key={d.id}
                                doc={d}
                                showProject={showProject}
                                now={now}
                                canDelete={canDelete}
                                edit={edit}
                                checked={selected.has(d.id)}
                                onToggle={onToggleOne}
                              />
                            ))}
                      </Fragment>
                    );
                  })
                : group.rows.map((d) => (
                    <DocumentRow
                      key={d.id}
                      doc={d}
                      showProject={showProject}
                      now={now}
                      canDelete={canDelete}
                      edit={edit}
                      checked={selected.has(d.id)}
                      onToggle={onToggleOne}
                    />
                  ))}

              {group.rows.length === 0 ? (
                <tr className="border-b border-line">
                  <td colSpan={99} className="py-3 pl-12 text-sm text-ink-faint">
                    Nenhum documento neste grupo.
                  </td>
                </tr>
              ) : null}

              {quickAdd ? <DocumentQuickAdd {...quickAdd} showProject={showProject} /> : null}

              {/* Rodapé-resumo, como no monday: distribuição de status e janela de prazos. */}
              <tr className="bg-surface">
                <td colSpan={colsBeforeFormat} />
                <td
                  className="px-2 py-2 text-center"
                  title={
                    a1.missing > 0
                      ? `${a1.missing} documento(s) sem formato não entram na soma`
                      : "Soma em A1 equivalente"
                  }
                >
                  <span className="whitespace-nowrap text-xs font-medium tabular-nums text-ink">
                    {formatA1(a1.total)} A1
                  </span>
                  {produced.percent != null ? (
                    <span
                      className="block text-[10px] tabular-nums text-ink-soft"
                      title={`${formatA1(produced.done)} de ${formatA1(produced.total)} A1 equivalente elaborados`}
                    >
                      {produced.percent}% produzido
                    </span>
                  ) : null}
                  {a1.missing > 0 ? (
                    <span className="block text-[10px] text-ink-faint">{a1.missing} sem formato</span>
                  ) : null}
                </td>
                <td />
                <td className="px-2 py-2">
                  <StatusDistribution
                    statuses={revisions.map((r) => (isInProduction(r) ? "PRODUCTION" : r.status))}
                  />
                </td>
                {/* Parecer, Empresa, Responsável e Revisões não somam. */}
                <td colSpan={4} />
                <td className="px-2 py-2 text-center">
                  {dueDates.length > 0 ? (
                    <span className="inline-flex rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-white tabular-nums">
                      {formatShort(dueDates[0])}
                      {dueDates.length > 1 && dueDates.at(-1) !== dueDates[0]
                        ? ` – ${formatShort(dueDates.at(-1)!)}`
                        : ""}
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-line px-4 py-1 text-xs text-ink-faint">
                      –
                    </span>
                  )}
                </td>
                <td />
              </tr>
            </tbody>
          </ResizableTable>
        </div>
      ) : null}
    </section>
  );
}

function DocumentRow({
  doc: d,
  showProject,
  now,
  canDelete,
  edit,
  checked,
  onToggle,
}: {
  doc: DocumentTableRow;
  showProject: boolean;
  now: Date;
  canDelete: boolean;
  edit?: DocumentFieldOptions;
  checked: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rev = currentRevision(d);
  const stuck = rev?.status === "IN_REVIEW" ? daysBetween(now, rev.inReviewSince) : null;
  const closed = rev ? CLOSED_STATUSES.has(rev.status) : false;
  const overdue = !closed && rev?.dueAt != null && new Date(rev.dueAt).getTime() < now.getTime();
  // Responsável = quem está com a bola: o analista enquanto está em análise; o
  // projetista enquanto está em produção ou devolvido para correção.
  const withIssuer = !rev || rev.status === "DRAFT" || rev.status === "COMMENTED" || rev.status === "REJECTED";
  const owner = withIssuer ? d.responsible : rev?.specialist ?? d.responsible;
  const ownerRole = withIssuer || !rev?.specialist ? "projetista" : "analista";
  // Editando, a coluna mostra o responsável do documento (o projetista) — o
  // analista que está com a bola vai na linha de baixo, só para informar.
  const analyst = !withIssuer ? rev?.specialist ?? null : null;

  return (
    <tr
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,input,select,textarea,label")) return;
        const params = new URLSearchParams(searchParams.toString());
        for (const key of MODAL_PARAMS) params.delete(key);
        params.set("doc", d.id);
        router.push(`${pathname}?${params}`, { scroll: false });
      }}
      className="group cursor-pointer border-b border-line hover:bg-canvas"
    >
      <Td className="pl-4">
        <RowCheckbox
          ariaLabel={`Selecionar ${d.name}`}
          checked={checked}
          onChange={(c) => onToggle(d.id, c)}
        />
      </Td>
      <Td className="max-w-[320px]">
        <div className="flex items-center gap-2">
          <span className="truncate text-ink">
            {primaryDocumentCode(d) ? (
              <span className="text-ink-faint">{primaryDocumentCode(d)} · </span>
            ) : null}
            {d.name}
          </span>
          <StuckBadge days={stuck} />
        </div>
        {secondaryDocumentCode(d) ? (
          <p className="truncate text-xs text-ink-faint" title="Código da projetista">
            Proj.: {secondaryDocumentCode(d)}
          </p>
        ) : null}
      </Td>
      {showProject ? (
        <Td className="max-w-[180px]">
          <Link
            href={`/projects/${d.project.id}`}
            className="block truncate text-ink-soft hover:text-accent"
          >
            {d.project.name}
          </Link>
        </Td>
      ) : null}
      {edit ? (
        <FieldTd>
          <CellText documentId={d.id} field="type" value={d.type} label="Tipo do documento" />
        </FieldTd>
      ) : (
        <Td className="text-ink-soft">
          <span className="block truncate">{d.type ?? "—"}</span>
        </Td>
      )}
      {edit ? (
        <FieldTd>
          <CellSelect
            documentId={d.id}
            field="disciplineId"
            value={d.discipline?.id ?? null}
            label="Disciplina"
            options={edit.disciplines.map((x) => ({ value: x.id, label: x.tag }))}
          />
        </FieldTd>
      ) : (
        <Td className="text-center text-ink-soft">{d.discipline?.tag ?? "—"}</Td>
      )}
      {edit ? (
        <FieldTd>
          {/* O A1 equivalente vai embaixo: na mesma linha, espremia o formato
              a ponto de não dar para ler A4/A1 dentro do seletor. */}
          <div className="flex items-center gap-0.5">
            <CellSelect
              documentId={d.id}
              field="sheetFormat"
              value={d.sheetFormat}
              label="Formato da folha"
              options={SHEET_FORMATS.map((f) => ({ value: f, label: f }))}
              className="min-w-[60px]! flex-1 font-mono text-xs"
            />
            <span className="shrink-0 text-xs text-ink-faint" aria-hidden>
              ×
            </span>
            <CellNumber
              documentId={d.id}
              field="sheetCount"
              value={d.sheetCount}
              label="Quantidade de folhas"
              className="w-12! shrink-0 text-xs"
            />
          </div>
          {d.sheetFormat ? (
            <span
              className="block truncate px-1.5 text-[11px] text-ink-faint"
              title={`${d.sheetCount} folha(s) ${d.sheetFormat} × ${formatA1(SHEET_FORMAT_A1[d.sheetFormat])} = ${formatA1(a1Equivalent(d.sheetFormat, d.sheetCount) ?? 0)} A1 equivalente`}
            >
              {formatA1(a1Equivalent(d.sheetFormat, d.sheetCount) ?? 0)} A1
            </span>
          ) : null}
        </FieldTd>
      ) : (
        <Td className="text-center">
          {d.sheetFormat ? (
            <span
              title={`${d.sheetCount} folha(s) ${d.sheetFormat} × ${formatA1(SHEET_FORMAT_A1[d.sheetFormat])} = ${formatA1(a1Equivalent(d.sheetFormat, d.sheetCount) ?? 0)} A1 equivalente`}
              className="whitespace-nowrap text-xs text-ink-soft"
            >
              <span className="font-mono">
                {d.sheetFormat}
                {d.sheetCount > 1 ? ` ×${d.sheetCount}` : ""}
              </span>
              <span className="text-ink-faint">
                {" "}
                · {formatA1(a1Equivalent(d.sheetFormat, d.sheetCount) ?? 0)} A1
              </span>
            </span>
          ) : (
            <span className="text-ink-faint">—</span>
          )}
        </Td>
      )}
      <Td className="text-center font-mono text-xs">{rev?.name ?? "—"}</Td>
      <td className="h-px p-0">
        {rev ? (
          <DocumentStatusChip
            status={rev.status}
            inProduction={isInProduction(rev)}
            progress={isInProduction(rev) ? effectiveProgress(rev) : undefined}
            fill
          />
        ) : (
          <span className="flex h-full items-center justify-center text-ink-faint">—</span>
        )}
      </td>
      <Td className="text-center">
        {rev?.analysisCode ? (
          <span
            title={rev.analysisCode.name}
            className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft"
          >
            {rev.analysisCode.tag}
          </span>
        ) : (
          <span className="text-ink-faint">—</span>
        )}
      </Td>
      {edit ? (
        <FieldTd>
          <CellSelect
            documentId={d.id}
            field="designFirmId"
            value={d.designFirm?.id ?? null}
            label="Empresa (projetista)"
            options={edit.designFirms.map((x) => ({ value: x.id, label: x.name }))}
          />
        </FieldTd>
      ) : (
        <Td className="text-ink-soft">
          <span className="block truncate">{d.designFirm?.name ?? "—"}</span>
        </Td>
      )}
      {edit ? (
        <FieldTd>
          <CellSelect
            documentId={d.id}
            field="responsibleId"
            value={d.responsible?.id ?? null}
            label="Responsável pelo documento"
            empty="?"
            options={edit.people.map((x) => ({ value: x.id, label: x.name }))}
          />
          {analyst ? (
            <span
              className="block truncate px-1.5 text-[11px] text-ink-faint"
              title={`Em análise com ${analyst.name}`}
            >
              análise: {analyst.name}
            </span>
          ) : null}
        </FieldTd>
      ) : (
        <Td className="text-center text-ink-soft">
          {owner ? (
            <span className="inline-flex items-center gap-2" title={`${owner.name} — ${ownerRole}`}>
              <Avatar name={owner.name} />
              <span className="max-w-[110px] truncate">{owner.name}</span>
            </span>
          ) : (
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-dashed border-line-strong text-ink-faint">
              ?
            </span>
          )}
        </Td>
      )}
      <Td align="right">{d.revisions.length}</Td>
      <Td className="text-center">
        <span className="inline-flex items-center gap-1.5">
          {overdue ? (
            <AlertCircle size={14} className="text-st-stuck" aria-label="Prazo vencido" />
          ) : closed && rev?.dueAt ? (
            <Check size={14} className="text-st-done" aria-label="Concluído" />
          ) : null}
          <span
            className={clsx(
              "tabular-nums",
              closed ? "text-ink-faint line-through" : overdue ? "text-st-stuck" : "text-ink-soft",
            )}
          >
            {formatDate(rev?.dueAt ?? null)}
          </span>
        </span>
      </Td>
      <Td className="w-12 text-center">
        {canDelete ? (
          <DeleteButton
            compact
            action={deleteDocument}
            idField="documentId"
            id={d.id}
            confirm={`Excluir este documento e suas ${d.revisions.length} revisão(ões)?`}
          />
        ) : null}
      </Td>
    </tr>
  );
}

/** Célula de campo editável: sem o espaçamento do Td, que o campo já traz. */
function FieldTd({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={clsx("px-1 py-1 align-top", className)}>{children}</td>;
}

function Avatar({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-st-purple text-[11px] font-semibold text-white">
      {letters}
    </span>
  );
}

const SHORT = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});

function formatShort(ms: number): string {
  return SHORT.format(new Date(ms)).replace(".", "");
}
