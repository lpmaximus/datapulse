"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { ChevronDown, ChevronRight, IndentDecrease, IndentIncrease, Link2, Plus, RefreshCw, Trash2, Unlink, X } from "lucide-react";
import { deleteTask } from "@/app/actions/tasks";
import { deleteWholeSchedule } from "@/app/actions/schedule";
import {
  addScheduleRow,
  linkDocumentsToActivity,
  scheduleEdit,
  type RawEdit,
  type SchedulePreviewDTO,
} from "@/app/actions/schedule";

export interface ScheduleGridRow {
  id: string;
  ref: number;
  wbs: string;
  depth: number;
  name: string;
  kind: "TASK" | "MILESTONE";
  summary: boolean;
  mode: "AUTO" | "MANUAL";
  durationDays: number | null;
  start: string | null;
  finish: string | null;
  currentStart: string | null;
  currentFinish: string | null;
  baselineFinish: string | null;
  predecessors: string;
  constraint: "ASAP" | "SNET" | "MSO";
  constraintDate: string | null;
  crew: number | null;
  crewSuggested: number | null;
  hh: number | null;
  hhFromDocs: boolean;
  durationFromHH: boolean;
  totalFloat: number | null;
  critical: boolean;
  progress: number;
  status: string;
  docs: {
    id: string;
    label: string;
    a1: number;
    hh: number;
    progress: number;
    status: string | null;
    productionDue: string | null;
  }[];
}

export interface UnlinkedDoc {
  id: string;
  label: string;
  a1: number | null;
}

const br = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");
const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const nf3 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const cellInput =
  "w-full min-w-0 rounded bg-transparent px-1.5 py-1 text-[13px] tabular-nums text-ink hover:bg-sunken focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent disabled:hover:bg-transparent";

/** Campo que grava ao sair (Enter/Tab/clique fora) se o valor mudou. */
function EditCell({
  value,
  type = "text",
  disabled,
  onCommit,
  className,
  placeholder,
  title,
}: {
  value: string;
  type?: "text" | "date" | "number";
  disabled?: boolean;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
  title?: string;
}) {
  return (
    <input
      type={type}
      defaultValue={value}
      disabled={disabled}
      placeholder={placeholder}
      title={title}
      className={clsx(cellInput, className)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          (e.target as HTMLInputElement).value = value;
          (e.target as HTMLInputElement).blur();
        }
      }}
      onBlur={(e) => {
        if (e.target.value !== value) onCommit(e.target.value);
      }}
    />
  );
}

export function ScheduleGrid({
  projectId,
  rows,
  unlinked,
  canEdit,
  canDeleteAll = false,
  pendingChanges,
  warnings,
  projectFinish,
  hhPerA1,
}: {
  projectId: string;
  rows: ScheduleGridRow[];
  unlinked: UnlinkedDoc[];
  canEdit: boolean;
  /** ADMIN/MANAGER: mostra "Excluir cronograma inteiro". */
  canDeleteAll?: boolean;
  pendingChanges: number;
  warnings: string[];
  projectFinish: string | null;
  hhPerA1: number;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [impact, setImpact] = useState<{ rowId: string | null; edit: RawEdit | null; preview: SchedulePreviewDTO } | null>(null);
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  /** Resumos recolhidos: as linhas abaixo deles somem da grade. */
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const visibleRows = useMemo(() => {
    const out: ScheduleGridRow[] = [];
    let hideBelow: number | null = null;
    for (const r of rows) {
      if (hideBelow != null && r.depth > hideBelow) continue;
      hideBelow = null;
      out.push(r);
      if (r.summary && folded.has(r.id)) hideBelow = r.depth;
    }
    return out;
  }, [rows, folded]);
  function toggleFold(id: string) {
    const n = new Set(folded);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setFolded(n);
  }
  const [linking, setLinking] = useState<string | null>(null);
  const [linkSel, setLinkSel] = useState<Set<string>>(new Set());
  const [linkFilter, setLinkFilter] = useState("");
  const [newName, setNewName] = useState("");
  const [removing, setRemoving] = useState<ScheduleGridRow | null>(null);
  const [wiping, setWiping] = useState(false);
  const [wipeText, setWipeText] = useState("");

  /** Filhas (todos os níveis abaixo) = linhas seguintes com profundidade maior. */
  function childCount(r: ScheduleGridRow): number {
    const i = rows.findIndex((x) => x.id === r.id);
    let n = 0;
    for (let j = i + 1; j < rows.length && rows[j].depth > r.depth; j++) n++;
    return n;
  }

  function confirmRemove() {
    if (!removing) return;
    const fd = new FormData();
    fd.set("taskId", removing.id);
    startTransition(async () => {
      const r = await deleteTask(fd);
      if (r.error) setError(r.error);
      setRemoving(null);
      if (selected === removing.id) setSelected(null);
      router.refresh();
    });
  }

  function confirmWipe() {
    setError(null);
    startTransition(async () => {
      const r = await deleteWholeSchedule({ projectId, confirm: wipeText });
      if (r.error) {
        setError(r.error);
        return;
      }
      setWiping(false);
      setWipeText("");
      setSelected(null);
      if (r.kept) setError(`${r.deleted} linha(s) excluída(s). ${r.kept} ficaram: são pacotes de revisão com documentos emitidos (e os marcos que os contêm).`);
      router.refresh();
    });
  }

  function commit(rowId: string | null, edit: RawEdit | null) {
    setError(null);
    startTransition(async () => {
      const preview = await scheduleEdit({ projectId, rowId, edit, apply: false });
      if (preview.error) {
        setError(preview.error);
        router.refresh();
        return;
      }
      const others = (preview.changes ?? []).filter((c) => c.id !== rowId);
      const finishMoved = preview.projectFinishFrom !== preview.projectFinishTo;
      if (rowId && others.length === 0 && !finishMoved && !(preview.notes ?? []).length) {
        const r = await scheduleEdit({ projectId, rowId, edit, apply: true });
        if (r.error) setError(r.error);
        router.refresh();
        return;
      }
      setReason("");
      setImpact({ rowId, edit, preview });
    });
  }

  function confirmImpact() {
    if (!impact) return;
    startTransition(async () => {
      const r = await scheduleEdit({ projectId, rowId: impact.rowId, edit: impact.edit, apply: true, reason });
      if (r.error) setError(r.error);
      setImpact(null);
      router.refresh();
    });
  }

  function cancelImpact() {
    setImpact(null);
    router.refresh(); // devolve os campos ao valor gravado
  }

  function add(kind: "TASK" | "MILESTONE") {
    const name = newName.trim() || (kind === "MILESTONE" ? "Novo marco" : "Nova atividade");
    startTransition(async () => {
      const r = await addScheduleRow({ projectId, afterId: selected, name, kind, durationDays: kind === "TASK" ? 5 : 0 });
      if (r.error) setError(r.error);
      setNewName("");
      router.refresh();
    });
  }

  function link(taskId: string | null, ids: string[]) {
    startTransition(async () => {
      const r = await linkDocumentsToActivity({ projectId, taskId, documentIds: ids });
      if (r.error) setError(r.error);
      setLinking(null);
      setLinkSel(new Set());
      router.refresh();
    });
  }

  const filteredUnlinked = useMemo(
    () => unlinked.filter((d) => d.label.toLowerCase().includes(linkFilter.toLowerCase())),
    [unlinked, linkFilter],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={selected ? "Nome — entra abaixo da linha selecionada" : "Nome — entra no fim"}
              className="h-8 w-72 rounded-md border border-line bg-surface px-2 text-sm"
            />
            <button onClick={() => add("TASK")} disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-md bg-accent px-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
              <Plus size={14} /> Atividade
            </button>
            <button onClick={() => add("MILESTONE")} disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-md border border-line bg-surface px-3 text-sm hover:border-accent hover:text-accent disabled:opacity-50">
              <Plus size={14} /> Marco
            </button>
            <button
              onClick={() => commit(null, null)}
              disabled={busy}
              className={clsx(
                "inline-flex h-8 items-center gap-1 rounded-md border px-3 text-sm disabled:opacity-50",
                pendingChanges ? "border-amber-400 bg-amber-50 text-amber-800" : "border-line bg-surface text-ink-soft hover:text-accent",
              )}
            >
              <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
              {pendingChanges ? `Recalcular (${pendingChanges} data(s) a atualizar)` : "Recalcular"}
            </button>
            {canDeleteAll && rows.length > 0 ? (
              <button
                onClick={() => { setWipeText(""); setWiping(true); }}
                disabled={busy}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-surface px-3 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 size={14} /> Excluir cronograma inteiro
              </button>
            ) : null}
          </>
        ) : null}
        <span className="ml-auto text-sm text-ink-soft">
          Término do projeto: <strong className="text-ink">{br(projectFinish)}</strong>
        </span>
      </div>

      {error ? (
        <p className="flex items-start justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
          <button onClick={() => setError(null)}><X size={14} /></button>
        </p>
      ) : null}
      {warnings.length ? (
        <ul className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {warnings.map((w, i) => <li key={i}>{w}</li>)}
        </ul>
      ) : null}

      <div className="dp-scroll overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[1280px] border-collapse text-[13px]">
          <thead className="bg-canvas text-xs text-ink-soft">
            <tr className="border-b border-line">
              <th className="w-10 px-2 py-2 text-right">Id</th>
              <th className="w-14 px-2 py-2 text-left">EDT</th>
              <th className="min-w-[260px] px-2 py-2 text-left">Nome</th>
              <th className="w-28 px-2 py-2 text-left" title="Atividade produz documentos; marco é o ponto de entrega (duração zero)">Tipo</th>
              <th className="w-24 px-2 py-2 text-left">Modo</th>
              <th className="w-20 px-2 py-2 text-right" title="Dias úteis">Duração</th>
              <th className="w-32 px-2 py-2 text-left">Início</th>
              <th className="w-32 px-2 py-2 text-left">Término</th>
              <th className="w-32 px-2 py-2 text-left" title="Pelo código EDT. Ex.: 1.5.1.1, 1.5.1.1TI+2, 1.5.2II, 1.5.3TT-1">Predecessoras</th>
              <th className="w-20 px-2 py-2 text-right">Pessoas</th>
              <th className="w-24 px-2 py-2 text-right">HH</th>
              <th className="w-16 px-2 py-2 text-center" title="Duração calculada pelo HH ÷ (8 h × pessoas)">Pelo HH</th>
              <th className="w-16 px-2 py-2 text-right" title="Folga total em dias úteis">Folga</th>
              <th className="w-16 px-2 py-2 text-right">Avanço</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((r) => {
              const editable = canEdit && !r.summary;
              const key = [r.id, r.kind, r.start, r.finish, r.durationDays, r.predecessors, r.mode, r.crew, r.hh, r.durationFromHH, r.name].join("|");
              const expanded = open.has(r.id);
              return (
                <Fragment key={key}>
                  <tr
                    onClick={() => setSelected(r.id)}
                    className={clsx(
                      "group border-b border-line",
                      selected === r.id && "bg-accent-soft/30",
                      r.summary && "bg-canvas/60 font-semibold",
                    )}
                  >
                    <td className="px-2 py-1 text-right text-xs text-ink-faint">{r.ref}</td>
                    <td className="px-2 py-1 text-xs text-ink-soft">{r.wbs}</td>
                    <td className="px-1 py-0.5">
                      <div className="flex items-center gap-1" style={{ paddingLeft: r.depth * 16 }}>
                        {r.summary ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFold(r.id);
                            }}
                            className="text-ink-soft hover:text-accent"
                            title={folded.has(r.id) ? "Mostrar as linhas deste resumo" : "Recolher as linhas deste resumo"}
                          >
                            {folded.has(r.id) ? <ChevronRight size={14} strokeWidth={2.5} /> : <ChevronDown size={14} strokeWidth={2.5} />}
                          </button>
                        ) : r.docs.length || canEdit ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const n = new Set(open);
                              if (n.has(r.id)) n.delete(r.id);
                              else n.add(r.id);
                              setOpen(n);
                            }}
                            className="text-ink-faint hover:text-accent"
                            title="Documentos da atividade"
                          >
                            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        ) : (
                          <span className="w-[14px]" />
                        )}
                        {r.critical && !r.summary ? <span title="Caminho crítico" className="h-2 w-2 shrink-0 rounded-full bg-st-stuck" /> : null}
                        {r.kind === "MILESTONE" && !r.summary ? <span title="Marco" className="text-ink-soft">◆</span> : null}
                        <EditCell value={r.name} disabled={!canEdit} onCommit={(v) => commit(r.id, { field: "name", value: v })} className={r.summary ? "font-semibold" : ""} />
                        {r.docs.length ? <span className="shrink-0 rounded bg-sunken px-1.5 text-[11px] text-ink-soft">{r.docs.length} doc</span> : null}
                        {canEdit ? (
                          <span className="hidden shrink-0 gap-0.5 group-hover:flex">
                            <button title="Recuar à esquerda (subir nível)" onClick={() => commit(r.id, { field: "outdent" })} className="rounded p-0.5 text-ink-faint hover:bg-sunken hover:text-accent"><IndentDecrease size={14} /></button>
                            <button title="Recuar à direita (vira filha da linha acima)" onClick={() => commit(r.id, { field: "indent" })} className="rounded p-0.5 text-ink-faint hover:bg-sunken hover:text-accent"><IndentIncrease size={14} /></button>
                            <button title="Excluir linha" onClick={(e) => { e.stopPropagation(); setRemoving(r); }} className="rounded p-0.5 text-ink-faint hover:bg-red-50 hover:text-red-700"><Trash2 size={14} /></button>
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-1 py-0.5">
                      {r.summary ? (
                        <span className="px-1.5 text-xs text-ink-faint">Resumo</span>
                      ) : (
                        <select
                          defaultValue={r.kind}
                          disabled={!editable}
                          onChange={(e) => commit(r.id, { field: "kind", value: e.target.value })}
                          className={cellInput}
                        >
                          <option value="TASK">Atividade</option>
                          <option value="MILESTONE">Marco</option>
                        </select>
                      )}
                    </td>
                    <td className="px-1 py-0.5">
                      {r.summary ? (
                        <span className="px-1.5 text-xs text-ink-faint">—</span>
                      ) : (
                        <select
                          defaultValue={r.mode}
                          disabled={!editable}
                          onChange={(e) => commit(r.id, { field: "mode", value: e.target.value })}
                          className={cellInput}
                        >
                          <option value="AUTO">Auto</option>
                          <option value="MANUAL">Manual</option>
                        </select>
                      )}
                    </td>
                    <td className="px-1 py-0.5">
                      <EditCell
                        type="number"
                        value={r.durationDays == null ? "" : String(r.durationDays)}
                        disabled={!editable || r.kind === "MILESTONE"}
                        onCommit={(v) => commit(r.id, { field: "duration", value: v })}
                        className={clsx("text-right", r.durationFromHH && "text-teal-700")}
                        title={r.durationFromHH ? "Calculada pelo HH" : "Dias úteis"}
                      />
                    </td>
                    <td className="px-1 py-0.5">
                      <EditCell
                        type="date"
                        value={r.start ?? ""}
                        disabled={!editable}
                        onCommit={(v) => commit(r.id, { field: "start", value: v })}
                        title={r.constraint === "SNET" ? `Não iniciar antes de ${br(r.constraintDate)}` : r.constraint === "MSO" ? `Deve iniciar em ${br(r.constraintDate)}` : undefined}
                        className={r.constraint !== "ASAP" && r.mode === "AUTO" ? "underline decoration-dotted" : ""}
                      />
                    </td>
                    <td className="px-1 py-0.5">
                      <EditCell type="date" value={r.finish ?? ""} disabled={!editable} onCommit={(v) => commit(r.id, { field: "finish", value: v })} />
                    </td>
                    <td className="px-1 py-0.5">
                      <EditCell value={r.predecessors} disabled={!editable} placeholder={editable ? "ex.: 1.5.1.1TI+2" : ""} onCommit={(v) => commit(r.id, { field: "predecessors", value: v })} />
                    </td>
                    <td className="px-1 py-0.5">
                      <EditCell
                        value={r.crew == null ? "" : String(r.crew)}
                        disabled={!editable}
                        placeholder={r.crewSuggested ? String(r.crewSuggested) : ""}
                        title={r.crewSuggested ? "Sugestão pelos responsáveis dos documentos (em cinza)" : undefined}
                        onCommit={(v) => commit(r.id, { field: "crew", value: v })}
                        className="text-right"
                      />
                    </td>
                    <td className="px-1 py-0.5">
                      {r.hhFromDocs || r.summary ? (
                        <span className="block px-1.5 text-right tabular-nums text-ink-soft" title={r.hhFromDocs ? `Soma dos documentos (A1 eq × ${hhPerA1} HH)` : undefined}>
                          {r.hh != null ? nf.format(r.hh) : "—"}
                        </span>
                      ) : (
                        <EditCell value={r.hh == null ? "" : String(r.hh)} disabled={!editable} onCommit={(v) => commit(r.id, { field: "hh", value: v })} className="text-right" />
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-center">
                      {r.summary || r.kind === "MILESTONE" ? null : (
                        <input
                          type="checkbox"
                          defaultChecked={r.durationFromHH}
                          disabled={!editable}
                          onChange={(e) => commit(r.id, { field: "durationFromHH", value: e.target.checked })}
                          title="Duração = HH ÷ (8 h × pessoas)"
                        />
                      )}
                    </td>
                    <td className={clsx("px-2 py-1 text-right tabular-nums", r.totalFloat != null && r.totalFloat <= 0 ? "text-st-stuck" : "text-ink-soft")}>
                      {r.totalFloat ?? "—"}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums text-ink-soft">{r.progress}%</td>
                  </tr>
                  {expanded ? (
                    <tr className="border-b border-line bg-canvas/40">
                      <td />
                      <td colSpan={13} className="px-2 py-2">
                        {r.docs.length ? (
                          <table className="w-full text-xs">
                            <thead className="text-ink-faint">
                              <tr>
                                <th className="py-1 text-left">Documento</th>
                                <th className="w-20 py-1 text-right">A1 eq</th>
                                <th className="w-20 py-1 text-right">HH</th>
                                <th className="w-24 py-1 text-right">Avanço</th>
                                <th className="w-28 py-1 text-right">Prazo produção</th>
                                <th className="w-24" />
                              </tr>
                            </thead>
                            <tbody>
                              {r.docs.map((d) => (
                                <tr key={d.id} className="border-t border-line">
                                  <td className="py-1">
                                    <a href={`/projects/${projectId}/documents?doc=${d.id}`} className="hover:text-accent">{d.label}</a>
                                  </td>
                                  <td className="py-1 text-right tabular-nums">{nf3.format(d.a1)}</td>
                                  <td className="py-1 text-right tabular-nums">{nf.format(d.hh)}</td>
                                  <td className="py-1 text-right tabular-nums">{d.progress}%</td>
                                  <td className="py-1 text-right tabular-nums">{br(d.productionDue)}</td>
                                  <td className="py-1 text-right">
                                    {canEdit ? (
                                      <button onClick={() => link(null, [d.id])} className="inline-flex items-center gap-1 text-ink-soft hover:text-red-700">
                                        <Unlink size={12} /> Desvincular
                                      </button>
                                    ) : null}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="text-xs text-ink-faint">Nenhum documento vinculado.</p>
                        )}
                        {canEdit && !r.summary && r.kind === "MILESTONE" ? (
                          <p className="mt-2 text-xs text-ink-faint">
                            Marco é o ponto de entrega e não recebe documentos. Para vincular, mude o Tipo para Atividade.
                          </p>
                        ) : null}
                        {canEdit && !r.summary && r.kind !== "MILESTONE" ? (
                          linking === r.id ? (
                            <div className="mt-2 space-y-2 rounded-md border border-line bg-surface p-2">
                              <input
                                value={linkFilter}
                                onChange={(e) => setLinkFilter(e.target.value)}
                                placeholder="Filtrar documentos sem atividade"
                                className="h-7 w-full rounded border border-line px-2 text-xs"
                              />
                              <div className="max-h-48 overflow-y-auto">
                                {filteredUnlinked.length ? (
                                  filteredUnlinked.map((d) => (
                                    <label key={d.id} className="flex items-center gap-2 py-0.5 text-xs">
                                      <input
                                        type="checkbox"
                                        checked={linkSel.has(d.id)}
                                        onChange={(e) => {
                                          const n = new Set(linkSel);
                                          if (e.target.checked) n.add(d.id);
                                          else n.delete(d.id);
                                          setLinkSel(n);
                                        }}
                                      />
                                      {d.label}
                                      <span className="text-ink-faint">{d.a1 != null ? `${nf3.format(d.a1)} A1` : "sem formato"}</span>
                                    </label>
                                  ))
                                ) : (
                                  <p className="text-xs text-ink-faint">Todos os documentos do projeto já têm atividade.</p>
                                )}
                              </div>
                              <div className="flex gap-2">
                                <button
                                  disabled={!linkSel.size || busy}
                                  onClick={() => link(r.id, [...linkSel])}
                                  className="rounded bg-accent px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
                                >
                                  Vincular {linkSel.size || ""}
                                </button>
                                <button onClick={() => setLinking(null)} className="rounded border border-line px-2.5 py-1 text-xs">Fechar</button>
                              </div>
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setLinking(r.id);
                                setLinkSel(new Set());
                                setLinkFilter("");
                              }}
                              className="mt-2 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                            >
                              <Link2 size={12} /> Vincular documentos
                            </button>
                          )
                        ) : null}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={14} className="px-3 py-6 text-center text-sm text-ink-faint">
                  Cronograma vazio. Inclua a primeira atividade acima.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-faint">
        <span className="mr-1 inline-block h-2 w-2 rounded-full bg-st-stuck" /> caminho crítico (folga ≤ 0) · início
        sublinhado = restrição “não iniciar antes de” · duração em verde = calculada pelo HH · passe o mouse na linha para
        mudar o nível (EDT) ou excluí-la.
      </p>

      {wiping ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-xl bg-surface p-5 shadow-xl">
            <h3 className="text-base font-semibold text-ink">Excluir o cronograma inteiro?</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
              <li>{rows.length} linha(s) (atividades, marcos e resumos) são excluídas.</li>
              <li>Os documentos vinculados ficam sem atividade (os documentos não são apagados).</li>
              <li>Dependências, impedimentos, avaliações e histórico de prazo dessas linhas são apagados. Não dá para desfazer.</li>
              <li>Pacotes de revisão que já têm documentos emitidos não são excluídos.</li>
            </ul>
            <label className="mt-3 block text-xs text-ink-soft">
              Digite <strong>EXCLUIR</strong> para confirmar
              <input
                value={wipeText}
                onChange={(e) => setWipeText(e.target.value)}
                autoFocus
                className="mt-1 h-8 w-full rounded-md border border-line bg-surface px-2 text-sm"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setWiping(false)} className="rounded-md border border-line px-3 py-1.5 text-sm">Cancelar</button>
              <button
                onClick={confirmWipe}
                disabled={busy || wipeText.trim().toUpperCase() !== "EXCLUIR"}
                className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? "Excluindo…" : "Excluir tudo"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {removing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-xl bg-surface p-5 shadow-xl">
            <h3 className="text-base font-semibold text-ink">Excluir “{removing.name}”?</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
              {removing.docs.length ? (
                <li>{removing.docs.length} documento(s) vinculado(s) ficam sem atividade (os documentos não são apagados).</li>
              ) : null}
              {childCount(removing) ? <li>{childCount(removing)} linha(s) abaixo dela sobem um nível.</li> : null}
              {removing.predecessors ? <li>As dependências dela com outras linhas são removidas.</li> : null}
              <li>Impedimentos, avaliações e histórico de prazo desta linha são apagados. Não dá para desfazer.</li>
            </ul>
            <p className="mt-2 text-xs text-ink-faint">Depois, use Recalcular se as sucessoras puderem andar.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setRemoving(null)} className="rounded-md border border-line px-3 py-1.5 text-sm">Cancelar</button>
              <button onClick={confirmRemove} disabled={busy} className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
                {busy ? "Excluindo…" : "Excluir"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {impact ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-surface p-5 shadow-xl">
            <h3 className="text-base font-semibold text-ink">Impacto da alteração</h3>
            <p className="mt-1 text-sm text-ink-soft">
              Término do projeto: {br(impact.preview.projectFinishFrom ?? null)} →{" "}
              <strong className={impact.preview.projectFinishTo !== impact.preview.projectFinishFrom ? "text-st-stuck" : ""}>
                {br(impact.preview.projectFinishTo ?? null)}
              </strong>
            </p>
            {(impact.preview.notes ?? []).length ? (
              <ul className="mt-2 list-disc pl-5 text-xs text-amber-800">
                {impact.preview.notes!.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            ) : null}
            <table className="mt-3 w-full text-xs">
              <thead className="text-ink-faint">
                <tr>
                  <th className="py-1 text-left">Atividade</th>
                  <th className="py-1 text-left">Início</th>
                  <th className="py-1 text-left">Término</th>
                  <th className="py-1 text-right">Desloc.</th>
                </tr>
              </thead>
              <tbody>
                {(impact.preview.changes ?? []).map((c) => (
                  <tr key={c.id} className="border-t border-line">
                    <td className="py-1">{c.name}</td>
                    <td className="py-1 tabular-nums">{br(c.fromStart)} → {br(c.toStart)}</td>
                    <td className="py-1 tabular-nums">{br(c.fromFinish)} → {br(c.toFinish)}</td>
                    <td className={clsx("py-1 text-right tabular-nums", (c.finishShift ?? 0) > 0 ? "text-st-stuck" : "text-teal-700")}>
                      {c.finishShift == null ? "novo" : c.finishShift > 0 ? `+${c.finishShift}d` : `${c.finishShift}d`}
                    </td>
                  </tr>
                ))}
                {(impact.preview.changes ?? []).length === 0 ? (
                  <tr><td colSpan={4} className="py-2 text-ink-faint">Nenhuma data muda.</td></tr>
                ) : null}
              </tbody>
            </table>
            <label className="mt-3 block text-xs text-ink-soft">
              Motivo (fica no histórico de cada prazo alterado)
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: cliente pediu antecipação" className="mt-1 h-8 w-full rounded border border-line px-2 text-sm" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={cancelImpact} className="rounded-md border border-line px-3 py-1.5 text-sm">Cancelar</button>
              <button onClick={confirmImpact} disabled={busy} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                {busy ? "Gravando…" : "Aplicar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
