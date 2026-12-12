"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { PageViewport } from "pdfjs-dist";
import { createMarkup, deleteMarkup, replyMarkup, updateMarkup } from "@/app/actions/markups";
import {
  KIND_LABEL,
  MARKUP_COLOR,
  STATUS_LABEL,
  cloudPath,
  markupColor,
  summarizeMarkups,
  type MarkupKind,
  type MarkupStatus,
  type Point,
} from "@/lib/markups";

export interface MarkupItem {
  id: string;
  number: number;
  page: number;
  kind: MarkupKind;
  points: Point[];
  comment: string;
  authorName: string;
  createdAt: string;
  status: MarkupStatus;
  reply: string | null;
  repliedByName: string | null;
  repliedAt: string | null;
  /** O usuário atual pode editar/remover (autor ou gerente, antes do parecer). */
  canEdit: boolean;
}

export interface MarkupConfig {
  revisionId: string;
  revisionName: string;
  items: MarkupItem[];
  canCreate: boolean;
  canReply: boolean;
  /** Frase curta para quem não pode marcar nem responder agora. */
  note?: string;
}

export interface Draft {
  kind: MarkupKind;
  page: number;
  points: Point[];
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Pontos do PDF → pixels da página na tela (com zoom e rotação). */
function toScreen(vp: PageViewport, pts: Point[]): Point[] {
  return pts.map(([x, y]) => vp.convertToViewportPoint(x, y) as Point);
}

function Shape({
  kind,
  pts,
  color,
  width,
  dashed,
}: {
  kind: MarkupKind;
  pts: Point[];
  color: string;
  width: number;
  dashed?: boolean;
}) {
  const common = { stroke: color, strokeWidth: width, fill: "none", strokeDasharray: dashed ? "6 4" : undefined };
  if (kind === "INK") {
    return <polyline points={pts.map((p) => p.join(",")).join(" ")} strokeLinecap="round" strokeLinejoin="round" {...common} />;
  }
  if (kind === "TEXT") return null;
  const [[x1, y1], [x2, y2]] = pts;
  if (kind === "ARROW") {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const h = 12;
    const a1: Point = [x2 - h * Math.cos(ang - 0.45), y2 - h * Math.sin(ang - 0.45)];
    const a2: Point = [x2 - h * Math.cos(ang + 0.45), y2 - h * Math.sin(ang + 0.45)];
    return (
      <g>
        <line x1={x1} y1={y1} x2={x2} y2={y2} strokeLinecap="round" {...common} />
        <polygon points={`${x2},${y2} ${a1.join(",")} ${a2.join(",")}`} fill={color} stroke="none" />
      </g>
    );
  }
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const hgt = Math.abs(y2 - y1);
  if (kind === "CLOUD") return <path d={cloudPath(x, y, w, hgt)} {...common} />;
  return <rect x={x} y={y} width={w} height={hgt} {...common} />;
}

/** Ponto onde vai o número da marcação. */
function anchor(kind: MarkupKind, pts: Point[]): Point {
  if (kind === "RECT" || kind === "CLOUD") return [Math.min(pts[0][0], pts[1][0]), Math.min(pts[0][1], pts[1][1])];
  return pts[0];
}

/**
 * Camada SVG sobre a página: desenha as marcações da página atual e, com uma
 * ferramenta escolhida, captura o desenho novo (em pontos do PDF).
 */
export function MarkupOverlay({
  viewport,
  page,
  items,
  tool,
  draft,
  selectedId,
  onDraftChange,
  onDraftDone,
  onSelect,
}: {
  viewport: PageViewport;
  page: number;
  items: MarkupItem[];
  tool: MarkupKind | null;
  draft: Draft | null;
  selectedId: string | null;
  onDraftChange: (d: Draft | null) => void;
  onDraftDone: (d: Draft) => void;
  onSelect: (id: string) => void;
}) {
  const [drawing, setDrawing] = useState(false);

  const pdfPoint = (e: React.PointerEvent<SVGSVGElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top) as Point;
  };

  return (
    <svg
      className={clsx("absolute inset-0 h-full w-full", tool ? "cursor-crosshair" : "pointer-events-none")}
      onPointerDown={(e) => {
        if (!tool || e.button !== 0) return;
        e.stopPropagation();
        const p = pdfPoint(e);
        if (tool === "TEXT") {
          onDraftDone({ kind: "TEXT", page, points: [p] });
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrawing(true);
        onDraftChange({ kind: tool, page, points: tool === "INK" ? [p] : [p, p] });
      }}
      onPointerMove={(e) => {
        if (!drawing || !draft) return;
        const p = pdfPoint(e);
        if (draft.kind === "INK") {
          const last = draft.points[draft.points.length - 1];
          // Só grava quando andou pelo menos ~2 px na tela.
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) * viewport.scale < 2) return;
          onDraftChange({ ...draft, points: [...draft.points, p].slice(0, 2000) });
        } else {
          onDraftChange({ ...draft, points: [draft.points[0], p] });
        }
      }}
      onPointerUp={() => {
        if (!drawing || !draft) return;
        setDrawing(false);
        if (draft.kind === "INK") {
          if (draft.points.length < 2) onDraftChange(null);
          else onDraftDone(draft);
          return;
        }
        const [[x1, y1], [x2, y2]] = draft.points;
        // Clique sem arrastar não vira marcação.
        if (Math.hypot(x2 - x1, y2 - y1) * viewport.scale < 4) onDraftChange(null);
        else onDraftDone(draft);
      }}
    >
      {items
        .filter((m) => m.page === page)
        .map((m) => {
          const pts = toScreen(viewport, m.points);
          const color = markupColor(m.status);
          const sel = m.id === selectedId;
          const [ax, ay] = anchor(m.kind, pts);
          return (
            <g key={m.id}>
              <Shape kind={m.kind} pts={pts} color={color} width={sel ? 3 : 2} />
              {m.kind === "TEXT" ? (
                <foreignObject x={ax + 12} y={ay - 10} width={220} height={60} className="pointer-events-none">
                  <div
                    className="line-clamp-3 rounded border bg-white/90 px-1.5 py-0.5 text-[11px] leading-tight"
                    style={{ borderColor: color, color }}
                  >
                    {m.comment}
                  </div>
                </foreignObject>
              ) : null}
              <g
                className="pointer-events-auto cursor-pointer"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onSelect(m.id)}
              >
                <circle cx={ax} cy={ay} r={sel ? 12 : 10} fill={color} stroke="white" strokeWidth={2} />
                <text x={ax} y={ay + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="white">
                  {m.number}
                </text>
              </g>
            </g>
          );
        })}
      {draft && draft.page === page && draft.points.length >= 2 ? (
        <Shape kind={draft.kind} pts={toScreen(viewport, draft.points)} color={MARKUP_COLOR.analyst} width={2} dashed />
      ) : null}
      {draft && draft.page === page && draft.kind === "TEXT" ? (
        (() => {
          const [[x, y]] = toScreen(viewport, draft.points);
          return <circle cx={x} cy={y} r={10} fill="none" stroke={MARKUP_COLOR.analyst} strokeWidth={2} strokeDasharray="4 3" />;
        })()
      ) : null}
    </svg>
  );
}

function StatusChip({ status }: { status: MarkupStatus }) {
  return (
    <span
      className={clsx(
        "rounded px-1.5 py-0.5 text-[11px] font-medium",
        status === "ADDRESSED" && "bg-green-50 text-green-700",
        status === "NOT_ADDRESSED" && "bg-red-50 text-red-700",
        status === "OPEN" && "bg-canvas text-ink-soft",
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Painel lateral: nova marcação (comentário), lista, edição e resposta. */
export function MarkupPanel({
  config,
  draft,
  selectedId,
  onCancelDraft,
  onSaved,
  onSelect,
}: {
  config: MarkupConfig;
  draft: Draft | null;
  selectedId: string | null;
  onCancelDraft: () => void;
  onSaved: () => void;
  onSelect: (m: MarkupItem) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [replying, setReplying] = useState<string | null>(null);
  const summary = summarizeMarkups(config.items);
  const sorted = [...config.items].sort((a, b) => a.number - b.number);

  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        after?.();
        router.refresh();
      }
    });

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-3 py-2">
        <p className="text-[13px] font-semibold text-ink">Marcações · revisão {config.revisionName}</p>
        <p className="text-xs text-ink-faint">
          {summary.total} no total · {summary.open} aberta(s) · {summary.addressed} atendida(s)
          {summary.notAddressed ? ` · ${summary.notAddressed} não atendida(s)` : ""}
        </p>
        {config.note ? <p className="mt-1 text-xs text-ink-soft">{config.note}</p> : null}
      </div>

      {draft ? (
        <form
          className="space-y-2 border-b border-line bg-red-50/40 px-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            fd.set("revisionId", config.revisionId);
            fd.set("kind", draft.kind);
            fd.set("page", String(draft.page));
            fd.set("geometry", JSON.stringify({ points: draft.points }));
            run(() => createMarkup(fd), onSaved);
          }}
        >
          <p className="text-xs font-medium" style={{ color: MARKUP_COLOR.analyst }}>
            Nova marcação · {KIND_LABEL[draft.kind]} · pág. {draft.page}
          </p>
          <textarea
            name="comment"
            rows={3}
            autoFocus
            required
            maxLength={2000}
            placeholder="O que precisa ser corrigido?"
            className="w-full rounded border border-line px-2 py-1.5 text-sm"
          />
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="rounded bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50">
              {pending ? "Salvando…" : "Salvar marcação"}
            </button>
            <button type="button" onClick={onCancelDraft} className="rounded px-3 py-1 text-xs text-ink-soft hover:bg-canvas">
              Cancelar
            </button>
          </div>
        </form>
      ) : null}

      {error ? <p className="mx-3 mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{error}</p> : null}

      <ul className="flex-1 divide-y divide-line overflow-y-auto">
        {sorted.length === 0 ? (
          <li className="px-3 py-4 text-xs text-ink-faint">
            {config.canCreate ? "Nenhuma marcação. Escolha uma ferramenta acima e desenhe na folha." : "Nenhuma marcação."}
          </li>
        ) : null}
        {sorted.map((m) => (
          <li
            key={m.id}
            id={`markup-${m.id}`}
            className={clsx("px-3 py-2.5", m.id === selectedId && "bg-accent-subtle")}
          >
            <button type="button" onClick={() => onSelect(m)} className="flex w-full items-center gap-2 text-left">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                style={{ background: markupColor(m.status) }}
              >
                {m.number}
              </span>
              <span className="text-xs text-ink-soft">
                {KIND_LABEL[m.kind]} · pág. {m.page}
              </span>
              <span className="ml-auto">
                <StatusChip status={m.status} />
              </span>
            </button>

            {editing === m.id ? (
              <form
                className="mt-1.5 space-y-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  fd.set("markupId", m.id);
                  run(() => updateMarkup(fd), () => setEditing(null));
                }}
              >
                <textarea name="comment" defaultValue={m.comment} rows={3} required className="w-full rounded border border-line px-2 py-1 text-sm" />
                <div className="flex gap-2">
                  <button type="submit" disabled={pending} className="rounded bg-accent px-2.5 py-0.5 text-xs text-white">Salvar</button>
                  <button type="button" onClick={() => setEditing(null)} className="text-xs text-ink-soft">Cancelar</button>
                </div>
              </form>
            ) : (
              <p className="mt-1 whitespace-pre-wrap text-sm" style={{ color: MARKUP_COLOR.analyst }}>
                {m.comment}
              </p>
            )}
            <p className="mt-0.5 text-[11px] text-ink-faint">
              {m.authorName} · {fmt(m.createdAt)}
            </p>

            {m.reply || m.status !== "OPEN" ? (
              <div className="mt-1.5 border-l-2 pl-2" style={{ borderColor: MARKUP_COLOR.reply }}>
                {m.reply ? (
                  <p className="whitespace-pre-wrap text-sm" style={{ color: MARKUP_COLOR.reply }}>
                    {m.reply}
                  </p>
                ) : null}
                <p className="text-[11px] text-ink-faint">
                  {STATUS_LABEL[m.status]}
                  {m.repliedByName ? ` · ${m.repliedByName}` : ""}
                  {m.repliedAt ? ` · ${fmt(m.repliedAt)}` : ""}
                </p>
              </div>
            ) : null}

            {replying === m.id ? (
              <form
                className="mt-1.5 space-y-1.5 rounded border border-line p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  fd.set("markupId", m.id);
                  run(() => replyMarkup(fd), () => setReplying(null));
                }}
              >
                <div className="flex gap-3 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="radio" name="status" value="ADDRESSED" defaultChecked={m.status !== "NOT_ADDRESSED"} /> Atendida
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" name="status" value="NOT_ADDRESSED" defaultChecked={m.status === "NOT_ADDRESSED"} /> Não atendida
                  </label>
                </div>
                <textarea
                  name="reply"
                  defaultValue={m.reply ?? ""}
                  rows={2}
                  placeholder="Resposta (obrigatória se não atendida)"
                  className="w-full rounded border border-line px-2 py-1 text-sm"
                />
                <div className="flex gap-2">
                  <button type="submit" disabled={pending} className="rounded px-2.5 py-0.5 text-xs text-white" style={{ background: MARKUP_COLOR.reply }}>
                    Responder
                  </button>
                  <button type="button" onClick={() => setReplying(null)} className="text-xs text-ink-soft">Cancelar</button>
                </div>
              </form>
            ) : null}

            <div className="mt-1 flex gap-3">
              {m.canEdit && editing !== m.id ? (
                <>
                  <button type="button" onClick={() => setEditing(m.id)} className="text-[11px] text-accent hover:underline">Editar</button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirm(`Remover a marcação ${m.number}?`)) return;
                      const fd = new FormData();
                      fd.set("markupId", m.id);
                      run(() => deleteMarkup(fd));
                    }}
                    className="text-[11px] text-ink-soft hover:text-red-700"
                  >
                    Remover
                  </button>
                </>
              ) : null}
              {config.canReply && replying !== m.id ? (
                <button type="button" onClick={() => setReplying(m.id)} className="text-[11px] hover:underline" style={{ color: MARKUP_COLOR.reply }}>
                  {m.status === "OPEN" ? "Responder" : "Alterar resposta"}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
