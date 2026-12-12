"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { PageViewport } from "pdfjs-dist";
import { createMarkup, deleteMarkup, replyMarkup, updateMarkup } from "@/app/actions/markups";
import {
  COLOR_INFO,
  KIND_LABEL,
  MARKUP_COLORS,
  STATUS_LABEL,
  UI_COLOR,
  badgeColor,
  cloudPath,
  isIssueColor,
  screenStroke,
  summarizeMarkups,
  type MarkupColor,
  type MarkupKind,
  type MarkupStatus,
  type Point,
} from "@/lib/markups";

export interface MarkupItem {
  id: string;
  /** Nulo nas indicações (amarelo/verde). */
  number: number | null;
  page: number;
  kind: MarkupKind;
  color: MarkupColor;
  strokeWidth: number | null;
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
  color: MarkupColor;
  strokeWidth: number;
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Pontos do PDF → pixels da página na tela (com zoom e rotação). */
function toScreen(vp: PageViewport, pts: Point[]): Point[] {
  return pts.map(([x, y]) => vp.convertToViewportPoint(x, y) as Point);
}

const CALLOUT_W = 200;

/** Caixa do texto com seta: cresce para o lado oposto ao da ponta. */
function calloutBox(pts: Point[]): { x: number; y: number } {
  const [tip, box] = pts;
  return { x: box[0] >= tip[0] ? box[0] : box[0] - CALLOUT_W, y: box[1] - 12 };
}

/** Ponto onde vai o número da marcação. */
function anchor(kind: MarkupKind, pts: Point[]): Point {
  if (kind === "CALLOUT") {
    const b = calloutBox(pts);
    return [b.x, b.y];
  }
  if (kind === "RECT" || kind === "CLOUD") return [Math.min(pts[0][0], pts[1][0]), Math.min(pts[0][1], pts[1][1])];
  return pts[0];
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
    // Caneta = marca-texto: traço translúcido, multiplicado sobre o desenho.
    return (
      <polyline
        points={pts.map((p) => p.join(",")).join(" ")}
        stroke={color}
        strokeWidth={width}
        strokeOpacity={dashed ? 0.3 : 0.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        style={{ mixBlendMode: "multiply" }}
      />
    );
  }
  if (kind === "TEXT") return null;
  if (kind === "CALLOUT") {
    const [tip, box] = pts;
    return <Shape kind="ARROW" pts={[box, tip]} color={color} width={width} dashed={dashed} />;
  }
  const [[x1, y1], [x2, y2]] = pts;
  if (kind === "ARROW") {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const h = Math.max(10, width * 4);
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
  if (kind === "CLOUD") return <path d={cloudPath(x, y, w, hgt, Math.max(12, width * 5))} {...common} />;
  return <rect x={x} y={y} width={w} height={hgt} {...common} />;
}

function TextBox({
  x,
  y,
  width,
  color,
  border,
  children,
}: {
  x: number;
  y: number;
  width: number;
  color: string;
  border: number;
  children: React.ReactNode;
}) {
  return (
    <foreignObject x={x} y={y} width={width} height={76} className="pointer-events-none">
      <div
        className="line-clamp-4 rounded bg-white/95 px-2 py-1 text-[11px] leading-tight"
        style={{ border: `${Math.min(4, Math.max(1, border))}px solid ${color}`, color }}
      >
        {children}
      </div>
    </foreignObject>
  );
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
  color,
  strokeWidth,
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
  color: MarkupColor;
  strokeWidth: number;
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
          onDraftDone({ kind: "TEXT", page, points: [p], color, strokeWidth });
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrawing(true);
        onDraftChange({ kind: tool, page, points: tool === "INK" ? [p] : [p, p], color, strokeWidth });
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
          const sel = m.id === selectedId;
          const hex = COLOR_INFO[m.color].hex;
          const w = screenStroke(m.kind, m.strokeWidth, viewport.scale) * (sel ? 1.4 : 1);
          const [ax, ay] = anchor(m.kind, pts);
          return (
            <g key={m.id}>
              <Shape kind={m.kind} pts={pts} color={hex} width={w} />
              {m.kind === "CALLOUT" ? (
                <TextBox x={calloutBox(pts).x} y={calloutBox(pts).y} width={CALLOUT_W} color={hex} border={w}>
                  {m.comment}
                </TextBox>
              ) : null}
              {m.kind === "TEXT" ? (
                <TextBox x={ax + 12} y={ay - 10} width={220} color={hex} border={1}>
                  {m.comment}
                </TextBox>
              ) : null}
              {m.number != null ? (
                <g
                  className="pointer-events-auto cursor-pointer"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onSelect(m.id)}
                >
                  <circle cx={ax} cy={ay} r={sel ? 12 : 10} fill={badgeColor(m)} stroke="white" strokeWidth={2} />
                  <text x={ax} y={ay + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="white">
                    {m.number}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}
      {draft && draft.page === page && draft.points.length >= 2 ? (
        <Shape
          kind={draft.kind}
          pts={toScreen(viewport, draft.points)}
          color={COLOR_INFO[draft.color].hex}
          width={screenStroke(draft.kind, draft.strokeWidth, viewport.scale)}
          dashed
        />
      ) : null}
      {draft && draft.page === page && draft.kind === "CALLOUT" && draft.points.length === 2
        ? (() => {
            const b = calloutBox(toScreen(viewport, draft.points));
            return (
              <rect
                x={b.x}
                y={b.y}
                width={CALLOUT_W}
                height={28}
                rx={3}
                fill="white"
                fillOpacity={0.8}
                stroke={COLOR_INFO[draft.color].hex}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            );
          })()
        : null}
      {draft && draft.page === page && draft.kind === "TEXT"
        ? (() => {
            const [[x, y]] = toScreen(viewport, draft.points);
            return (
              <circle cx={x} cy={y} r={10} fill="none" stroke={COLOR_INFO[draft.color].hex} strokeWidth={2} strokeDasharray="4 3" />
            );
          })()
        : null}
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

export function ColorDot({ color, className }: { color: MarkupColor; className?: string }) {
  return (
    <span
      className={clsx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", className)}
      style={{ background: COLOR_INFO[color].hex }}
      title={`${COLOR_INFO[color].label} — ${COLOR_INFO[color].meaning}`}
    />
  );
}

/** Desenho que precisa de texto (pendência, ou texto/texto com seta). */
export function draftNeedsText(d: Draft): boolean {
  return isIssueColor(d.color) || d.kind === "TEXT" || d.kind === "CALLOUT";
}

/** Indicação sem texto (amarelo/verde): salva direto ao soltar o mouse. */
export async function saveQuickMark(revisionId: string, d: Draft): Promise<string | null> {
  const fd = new FormData();
  fd.set("revisionId", revisionId);
  fd.set("kind", d.kind);
  fd.set("color", d.color);
  fd.set("strokeWidth", String(d.strokeWidth));
  fd.set("page", String(d.page));
  fd.set("geometry", JSON.stringify({ points: d.points }));
  const r = await createMarkup(fd);
  return r.error ?? null;
}

/** Edição: texto, cor (dentro da mesma categoria) e espessura. */
function EditForm({
  m,
  pending,
  onCancel,
  onSubmit,
}: {
  m: MarkupItem;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (fd: FormData) => void;
}) {
  const sameGroup = MARKUP_COLORS.filter((c) => isIssueColor(c) === isIssueColor(m.color));
  const needsText = isIssueColor(m.color) || m.kind === "TEXT" || m.kind === "CALLOUT";
  return (
    <form
      className="mt-1.5 space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("markupId", m.id);
        onSubmit(fd);
      }}
    >
      <textarea
        name="comment"
        defaultValue={m.comment}
        rows={2}
        required={needsText}
        placeholder={needsText ? "" : "Observação (opcional)"}
        className="w-full rounded border border-line px-2 py-1 text-sm"
      />
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-soft">
        Cor:
        {sameGroup.map((c) => (
          <label key={c} className="flex items-center gap-1" title={COLOR_INFO[c].meaning}>
            <input type="radio" name="color" value={c} defaultChecked={m.color === c} />
            <ColorDot color={c} /> {COLOR_INFO[c].label}
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[11px] text-ink-soft">
        Espessura (pt):
        <input
          type="number"
          name="strokeWidth"
          step="0.5"
          min="0.5"
          max="40"
          defaultValue={m.strokeWidth ?? (m.kind === "INK" ? 8 : 2)}
          className="w-16 rounded border border-line px-1 py-0.5"
        />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="rounded bg-accent px-2.5 py-0.5 text-xs text-white">
          Salvar
        </button>
        <button type="button" onClick={onCancel} className="text-xs text-ink-soft">
          Cancelar
        </button>
      </div>
    </form>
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
  const issues = config.items.filter((m) => isIssueColor(m.color)).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const checks = config.items
    .filter((m) => !isIssueColor(m.color))
    .sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt));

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

  const remove = (m: MarkupItem) => {
    if (!confirm(m.number != null ? `Remover a marcação ${m.number}?` : "Remover esta indicação?")) return;
    const fd = new FormData();
    fd.set("markupId", m.id);
    run(() => deleteMarkup(fd));
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-3 py-2">
        <p className="text-[13px] font-semibold text-ink">Marcações · revisão {config.revisionName}</p>
        <p className="text-xs text-ink-faint">
          {summary.total} pendência(s) · {summary.open} aberta(s) · {summary.addressed} atendida(s)
          {summary.notAddressed ? ` · ${summary.notAddressed} não atendida(s)` : ""}
          {summary.checked ? ` · ${summary.checked} indicação(ões)` : ""}
        </p>
        {config.note ? <p className="mt-1 text-xs text-ink-soft">{config.note}</p> : null}
      </div>

      {draft && draftNeedsText(draft) ? (
        <form
          className="space-y-2 border-b border-line bg-canvas px-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            fd.set("revisionId", config.revisionId);
            fd.set("kind", draft.kind);
            fd.set("color", draft.color);
            fd.set("strokeWidth", String(draft.strokeWidth));
            fd.set("page", String(draft.page));
            fd.set("geometry", JSON.stringify({ points: draft.points }));
            run(() => createMarkup(fd), onSaved);
          }}
        >
          <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: COLOR_INFO[draft.color].hex }}>
            <ColorDot color={draft.color} /> {isIssueColor(draft.color) ? "Nova pendência" : "Nova indicação"} ·{" "}
            {KIND_LABEL[draft.kind]} · pág. {draft.page}
          </p>
          <p className="text-[11px] text-ink-faint">{COLOR_INFO[draft.color].meaning}</p>
          <textarea
            name="comment"
            rows={3}
            autoFocus
            required
            maxLength={2000}
            placeholder={
              draft.color === "BLUE"
                ? "O que deve ser excluído do desenho?"
                : isIssueColor(draft.color)
                  ? "O que precisa ser corrigido?"
                  : "Texto da indicação"
            }
            className="w-full rounded border border-line px-2 py-1.5 text-sm"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
            >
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
        {issues.length === 0 && checks.length === 0 ? (
          <li className="px-3 py-4 text-xs text-ink-faint">
            {config.canCreate
              ? "Nenhuma marcação. Escolha ferramenta, cor e espessura acima e desenhe na folha."
              : "Nenhuma marcação."}
          </li>
        ) : null}
        {issues.map((m) => (
          <li key={m.id} id={`markup-${m.id}`} className={clsx("px-3 py-2.5", m.id === selectedId && "bg-accent-subtle")}>
            <button type="button" onClick={() => onSelect(m)} className="flex w-full items-center gap-2 text-left">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                style={{ background: badgeColor(m) }}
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
              <EditForm
                m={m}
                pending={pending}
                onCancel={() => setEditing(null)}
                onSubmit={(fd) => run(() => updateMarkup(fd), () => setEditing(null))}
              />
            ) : (
              <p className="mt-1 whitespace-pre-wrap text-sm" style={{ color: COLOR_INFO[m.color].hex }}>
                {m.comment}
              </p>
            )}
            <p className="mt-0.5 text-[11px] text-ink-faint">
              {COLOR_INFO[m.color].meaning} · {m.authorName} · {fmt(m.createdAt)}
            </p>

            {m.reply || m.status !== "OPEN" ? (
              <div
                className="mt-1.5 border-l-2 pl-2"
                style={{ borderColor: m.status === "ADDRESSED" ? UI_COLOR.addressed : UI_COLOR.reply }}
              >
                {m.reply ? (
                  <p className="whitespace-pre-wrap text-sm" style={{ color: UI_COLOR.reply }}>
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
                    <input type="radio" name="status" value="NOT_ADDRESSED" defaultChecked={m.status === "NOT_ADDRESSED"} /> Não
                    atendida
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
                  <button type="submit" disabled={pending} className="rounded bg-accent px-2.5 py-0.5 text-xs text-white">
                    Responder
                  </button>
                  <button type="button" onClick={() => setReplying(null)} className="text-xs text-ink-soft">
                    Cancelar
                  </button>
                </div>
              </form>
            ) : null}

            <div className="mt-1 flex gap-3">
              {m.canEdit && editing !== m.id ? (
                <>
                  <button type="button" onClick={() => setEditing(m.id)} className="text-[11px] text-accent hover:underline">
                    Editar
                  </button>
                  <button type="button" onClick={() => remove(m)} className="text-[11px] text-ink-soft hover:text-red-700">
                    Remover
                  </button>
                </>
              ) : null}
              {config.canReply && replying !== m.id ? (
                <button type="button" onClick={() => setReplying(m.id)} className="text-[11px] text-accent hover:underline">
                  {m.status === "OPEN" ? "Responder" : "Alterar resposta"}
                </button>
              ) : null}
            </div>
          </li>
        ))}
        {checks.length ? (
          <li className="px-3 py-2.5">
            <p className="text-xs font-medium text-ink-soft">Indicações ({checks.length}) · não geram pendência</p>
            <ul className="mt-1 space-y-0.5">
              {checks.map((m) => (
                <li
                  key={m.id}
                  id={`markup-${m.id}`}
                  className={clsx("rounded px-1 py-0.5 text-[11px]", m.id === selectedId && "bg-accent-subtle")}
                >
                  {editing === m.id ? (
                    <EditForm
                      m={m}
                      pending={pending}
                      onCancel={() => setEditing(null)}
                      onSubmit={(fd) => run(() => updateMarkup(fd), () => setEditing(null))}
                    />
                  ) : (
                    <div className="flex items-center gap-2">
                      <ColorDot color={m.color} />
                      <button type="button" onClick={() => onSelect(m)} className="min-w-0 text-left text-ink-soft hover:text-ink">
                        <span className="font-medium">{m.color === "YELLOW" ? "Conferido" : "Correção confirmada"}</span>
                        {" · "}
                        {KIND_LABEL[m.kind]} · pág. {m.page} · {m.authorName}
                        {m.comment ? <span className="block truncate text-ink">{m.comment}</span> : null}
                      </button>
                      {m.canEdit ? (
                        <span className="ml-auto flex shrink-0 gap-2">
                          <button type="button" onClick={() => setEditing(m.id)} className="text-accent hover:underline">
                            Editar
                          </button>
                          <button type="button" onClick={() => remove(m)} className="text-ink-faint hover:text-red-700">
                            Remover
                          </button>
                        </span>
                      ) : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
