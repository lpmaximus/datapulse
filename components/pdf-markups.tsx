"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { PageViewport } from "pdfjs-dist";
import { answerMarkup, createMarkup, deleteMarkup, recheckMarkup, updateMarkup } from "@/app/actions/markups";
import {
  COLOR_INFO,
  ANSWER_LABEL,
  KIND_LABEL,
  LINE_STYLES,
  ORIGIN_LABEL,
  MARKUP_COLORS,
  STATUS_LABEL,
  STROKE_OPTIONS,
  UI_COLOR,
  badgeColor,
  calloutPoints,
  cloudPath,
  dashArray,
  isIssueColor,
  nearestEdgeMid,
  resizeRect,
  screenStroke,
  summarizeMarkups,
  translatePoints,
  type MarkupColor,
  type MarkupKind,
  type MarkupAnswer,
  type MarkupLineStyle,
  type MarkupOrigin,
  type MarkupStatus,
  type Point,
  type ResizeHandle,
} from "@/lib/markups";

export interface MarkupItem {
  id: string;
  /** Nulo nas indicações (amarelo/verde). */
  number: number | null;
  page: number;
  kind: MarkupKind;
  color: MarkupColor;
  strokeWidth: number | null;
  lineStyle: MarkupLineStyle;
  points: Point[];
  comment: string;
  authorName: string;
  createdAt: string;
  /** Onde foi achada: autorrevisão, verificação, cliente. */
  origin: MarkupOrigin;
  status: MarkupStatus;
  answer: MarkupAnswer | null;
  reply: string | null;
  repliedByName: string | null;
  repliedAt: string | null;
  checkedByName: string | null;
  checkedAt: string | null;
  checkNote: string | null;
  /** O usuário atual pode ajustar/remover (autor ou gerente, com a etapa aberta). */
  canEdit: boolean;
  /** Pode responder (projetista/gerente). */
  canAnswer: boolean;
  /** Pode conferir: encerrar, reabrir, aceitar como desvio (quem achou/gerente). */
  canRecheck: boolean;
  /** Pendência de versão ou revisão anterior, trazida para reconferência. */
  carried?: { label: string } | null;
}

export interface MarkupConfig {
  revisionId: string;
  revisionName: string;
  items: MarkupItem[];
  canCreate: boolean;
  /** Origem das marcações novas deste usuário agora (autorrevisão, verificação, cliente). */
  origin?: MarkupOrigin | null;
  /** Frase curta para quem não pode marcar nem responder agora. */
  note?: string;
}

export interface Draft {
  kind: MarkupKind;
  page: number;
  points: Point[];
  color: MarkupColor;
  strokeWidth: number;
  lineStyle: MarkupLineStyle;
}

export interface MarkupStyle {
  color: MarkupColor;
  strokeWidth: number;
  lineStyle: MarkupLineStyle;
}

type Rect = { x: number; y: number; w: number; h: number };

const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Pontos do PDF → pixels da página na tela (com zoom e rotação). */
function toScreen(vp: PageViewport, pts: Point[]): Point[] {
  return pts.map(([x, y]) => vp.convertToViewportPoint(x, y) as Point);
}

/** Retângulo (tela) da caixa do texto com seta. */
function calloutRect(vp: PageViewport, pts: Point[]): { tip: Point; rect: Rect } {
  const [tip, c1, c2] = toScreen(vp, calloutPoints(pts));
  const x = Math.min(c1[0], c2[0]);
  const y = Math.min(c1[1], c2[1]);
  return { tip, rect: { x, y, w: Math.abs(c2[0] - c1[0]), h: Math.abs(c2[1] - c1[1]) } };
}

/** Ponto onde vai o número da marcação (tela). */
function anchor(vp: PageViewport, kind: MarkupKind, pts: Point[]): Point {
  if (kind === "CALLOUT") {
    const { rect } = calloutRect(vp, pts);
    return [rect.x, rect.y];
  }
  const s = toScreen(vp, pts);
  if (kind === "RECT" || kind === "CLOUD") return [Math.min(s[0][0], s[1][0]), Math.min(s[0][1], s[1][1])];
  return s[0];
}

function Shape({
  kind,
  pts,
  color,
  width,
  lineStyle,
  opacity = 1,
}: {
  kind: MarkupKind;
  pts: Point[];
  color: string;
  width: number;
  lineStyle?: MarkupLineStyle;
  opacity?: number;
}) {
  const common = {
    stroke: color,
    strokeWidth: width,
    fill: "none",
    strokeDasharray: dashArray(lineStyle, width),
    strokeLinecap: lineStyle === "DOTTED" || lineStyle === "DASHDOT" ? ("round" as const) : undefined,
    strokeOpacity: opacity,
  };
  if (kind === "INK") {
    // Caneta = marca-texto: traço translúcido, multiplicado sobre o desenho.
    return (
      <polyline
        points={pts.map((p) => p.join(",")).join(" ")}
        {...common}
        strokeOpacity={0.4 * opacity}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ mixBlendMode: "multiply" }}
      />
    );
  }
  if (kind === "TEXT" || kind === "CALLOUT") return null;
  const [[x1, y1], [x2, y2]] = pts;
  if (kind === "ARROW") return <Arrow from={[x1, y1]} to={[x2, y2]} color={color} width={width} lineStyle={lineStyle} opacity={opacity} />;
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  if (kind === "CLOUD") return <path d={cloudPath(x, y, w, h, Math.max(12, width * 5))} {...common} />;
  return <rect x={x} y={y} width={w} height={h} {...common} />;
}

function Arrow({
  from,
  to,
  color,
  width,
  lineStyle,
  opacity = 1,
}: {
  from: Point;
  to: Point;
  color: string;
  width: number;
  lineStyle?: MarkupLineStyle;
  opacity?: number;
}) {
  const [x1, y1] = from;
  const [x2, y2] = to;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const h = Math.max(10, width * 4);
  const a1: Point = [x2 - h * Math.cos(ang - 0.45), y2 - h * Math.sin(ang - 0.45)];
  const a2: Point = [x2 - h * Math.cos(ang + 0.45), y2 - h * Math.sin(ang + 0.45)];
  return (
    <g opacity={opacity}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashArray(lineStyle, width)}
        strokeLinecap="round"
      />
      <polygon points={`${x2},${y2} ${a1.join(",")} ${a2.join(",")}`} fill={color} stroke="none" />
    </g>
  );
}

/** Caixa de texto do "texto com seta": tamanho e letra acompanham o zoom. */
function CalloutBox({
  rect,
  color,
  width,
  lineStyle,
  scale,
  text,
  opacity = 1,
}: {
  rect: Rect;
  color: string;
  width: number;
  lineStyle?: MarkupLineStyle;
  scale: number;
  text: string;
  opacity?: number;
}) {
  const font = Math.min(40, Math.max(7, 9 * scale));
  return (
    <g opacity={opacity}>
      <rect
        x={rect.x}
        y={rect.y}
        width={rect.w}
        height={rect.h}
        rx={2}
        fill="white"
        fillOpacity={0.95}
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashArray(lineStyle, width)}
      />
      {text ? (
        <foreignObject x={rect.x} y={rect.y} width={rect.w} height={rect.h} className="pointer-events-none">
          <div
            className="h-full overflow-hidden whitespace-pre-wrap break-words leading-tight"
            style={{ color, fontSize: font, padding: Math.max(2, font * 0.35) }}
          >
            {text}
          </div>
        </foreignObject>
      ) : null}
    </g>
  );
}

const HANDLES: { h: ResizeHandle; fx: number; fy: number; cursor: string }[] = [
  { h: "nw", fx: 0, fy: 0, cursor: "nwse-resize" },
  { h: "n", fx: 0.5, fy: 0, cursor: "ns-resize" },
  { h: "ne", fx: 1, fy: 0, cursor: "nesw-resize" },
  { h: "e", fx: 1, fy: 0.5, cursor: "ew-resize" },
  { h: "se", fx: 1, fy: 1, cursor: "nwse-resize" },
  { h: "s", fx: 0.5, fy: 1, cursor: "ns-resize" },
  { h: "sw", fx: 0, fy: 1, cursor: "nesw-resize" },
  { h: "w", fx: 0, fy: 0.5, cursor: "ew-resize" },
];

type DragState = {
  id: string;
  mode: "move" | "tip" | ResizeHandle;
  start: Point; // tela
  startPoints: Point[]; // PDF
  startRect?: Rect; // tela (redimensionar a caixa)
  moved: boolean;
};

/**
 * Camada SVG sobre a página: desenha as marcações da página atual; com uma
 * ferramenta escolhida, captura o desenho novo; sem ferramenta, seleciona e
 * — se a marcação ainda é editável — arrasta e redimensiona.
 */
export function MarkupOverlay({
  viewport,
  page,
  items,
  tool,
  style,
  draft,
  selectedId,
  onDraftChange,
  onDraftDone,
  onSelect,
  onGeometryCommit,
}: {
  viewport: PageViewport;
  page: number;
  items: MarkupItem[];
  tool: MarkupKind | null;
  style: MarkupStyle;
  draft: Draft | null;
  selectedId: string | null;
  onDraftChange: (d: Draft | null) => void;
  onDraftDone: (d: Draft) => void;
  onSelect: (id: string) => void;
  onGeometryCommit: (id: string, points: Point[]) => void;
}) {
  const [drawing, setDrawing] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [override, setOverride] = useState<{ id: string; points: Point[] } | null>(null);

  // Quando os dados voltam do servidor, a posição salva substitui a provisória.
  useEffect(() => setOverride(null), [items]);

  const local = (clientX: number, clientY: number): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return [clientX - r.left, clientY - r.top];
  };
  const toPdf = (p: Point): Point => viewport.convertToPdfPoint(p[0], p[1]) as Point;

  const startDrag = (e: React.PointerEvent, m: MarkupItem, mode: DragState["mode"], startRect?: Rect) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(m.id);
    if (!m.canEdit || tool) return;
    const start = local(e.clientX, e.clientY);
    const startPoints = m.kind === "CALLOUT" ? calloutPoints(m.points) : m.points;
    dragRef.current = { id: m.id, mode, start, startPoints, startRect, moved: false };

    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const cur = local(ev.clientX, ev.clientY);
      const dxs = cur[0] - d.start[0];
      const dys = cur[1] - d.start[1];
      if (!d.moved && Math.hypot(dxs, dys) < 3) return;
      d.moved = true;
      let pts: Point[];
      if (d.mode === "move") {
        const a = toPdf(d.start);
        const b = toPdf(cur);
        pts = translatePoints(d.startPoints, b[0] - a[0], b[1] - a[1]);
      } else if (d.mode === "tip") {
        pts = [toPdf(cur), d.startPoints[1], d.startPoints[2]];
      } else {
        const r = resizeRect(d.startRect!, d.mode, dxs, dys);
        pts = [d.startPoints[0], toPdf([r.x, r.y]), toPdf([r.x + r.w, r.y + r.h])];
      }
      setOverride({ id: d.id, points: pts });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const d = dragRef.current;
      dragRef.current = null;
      if (!d?.moved) return;
      setOverride((o) => {
        if (o && o.id === d.id) onGeometryCommit(d.id, o.points);
        return o;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const editingItems = !tool; // sem ferramenta: marcações clicáveis

  return (
    <svg
      ref={svgRef}
      className={clsx("absolute inset-0 h-full w-full", tool ? "cursor-crosshair" : "pointer-events-none")}
      onPointerDown={(e) => {
        if (!tool || e.button !== 0) return;
        e.stopPropagation();
        const p = toPdf(local(e.clientX, e.clientY));
        const base = { page, color: style.color, strokeWidth: style.strokeWidth, lineStyle: style.lineStyle };
        if (tool === "TEXT") {
          onDraftDone({ ...base, kind: "TEXT", points: [p] });
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrawing(true);
        onDraftChange({ ...base, kind: tool, points: tool === "INK" ? [p] : [p, p] });
      }}
      onPointerMove={(e) => {
        if (!drawing || !draft) return;
        const p = toPdf(local(e.clientX, e.clientY));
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
        else onDraftDone(draft.kind === "CALLOUT" ? { ...draft, points: calloutPoints(draft.points) } : draft);
      }}
    >
      {items
        .filter((m) => m.page === page)
        .map((m) => {
          const pdfPts = override?.id === m.id ? override.points : m.points;
          const sel = m.id === selectedId;
          const hex = COLOR_INFO[m.color].hex;
          const w = screenStroke(m.kind, m.strokeWidth, viewport.scale) * (sel ? 1.25 : 1);
          const [ax, ay] = anchor(viewport, m.kind, pdfPts);
          const movable = editingItems && m.canEdit;
          const hitProps = {
            className: clsx(editingItems ? "pointer-events-auto" : "pointer-events-none", movable ? "cursor-move" : "cursor-pointer"),
            onPointerDown: (e: React.PointerEvent) => startDrag(e, { ...m, points: pdfPts }, "move"),
          };
          const scr = toScreen(viewport, pdfPts);

          if (m.kind === "CALLOUT") {
            const { tip, rect } = calloutRect(viewport, pdfPts);
            const joint = nearestEdgeMid(rect, tip);
            return (
              <g key={m.id} opacity={m.carried ? 0.55 : 1}>
                <Arrow from={joint} to={tip} color={hex} width={w} lineStyle={m.lineStyle} />
                <CalloutBox rect={rect} color={hex} width={w} lineStyle={m.lineStyle} scale={viewport.scale} text={m.comment} />
                {/* área de clique: caixa inteira + linha da seta */}
                <g {...hitProps}>
                  <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="transparent" />
                  <line x1={joint[0]} y1={joint[1]} x2={tip[0]} y2={tip[1]} stroke="transparent" strokeWidth={Math.max(12, w)} />
                </g>
                {sel && movable ? (
                  <g className="pointer-events-auto">
                    {HANDLES.map((hd) => (
                      <rect
                        key={hd.h}
                        x={rect.x + rect.w * hd.fx - 4}
                        y={rect.y + rect.h * hd.fy - 4}
                        width={8}
                        height={8}
                        fill="white"
                        stroke={hex}
                        strokeWidth={1.5}
                        style={{ cursor: hd.cursor }}
                        onPointerDown={(e) => startDrag(e, { ...m, points: pdfPts }, hd.h, rect)}
                      />
                    ))}
                    <circle
                      cx={tip[0]}
                      cy={tip[1]}
                      r={5}
                      fill="white"
                      stroke={hex}
                      strokeWidth={1.5}
                      style={{ cursor: "crosshair" }}
                      onPointerDown={(e) => startDrag(e, { ...m, points: pdfPts }, "tip")}
                    />
                  </g>
                ) : null}
                {m.number != null ? <Badge m={m} at={[ax, ay]} sel={sel} onSelect={onSelect} /> : null}
              </g>
            );
          }

          return (
            <g key={m.id} opacity={m.carried ? 0.55 : 1}>
              <Shape kind={m.kind} pts={scr} color={hex} width={w} lineStyle={m.lineStyle} />
              {m.kind === "TEXT" ? (
                <foreignObject x={ax + 12} y={ay - 10} width={220} height={76} className="pointer-events-none">
                  <div
                    className="line-clamp-4 rounded bg-white/95 px-2 py-1 text-[11px] leading-tight"
                    style={{ border: `1px solid ${hex}`, color: hex }}
                  >
                    {m.comment}
                  </div>
                </foreignObject>
              ) : null}
              {/* área de clique mais larga que o traço */}
              <g {...hitProps}>
                {m.kind === "TEXT" ? (
                  <rect x={ax - 10} y={ay - 10} width={242} height={40} fill="transparent" />
                ) : m.kind === "INK" ? (
                  <polyline points={scr.map((p) => p.join(",")).join(" ")} stroke="transparent" strokeWidth={Math.max(14, w)} fill="none" />
                ) : (
                  <Shape kind={m.kind} pts={scr} color="transparent" width={Math.max(14, w)} />
                )}
              </g>
              {sel && movable ? (
                <rect
                  className="pointer-events-none"
                  x={Math.min(...scr.map((p) => p[0])) - 6}
                  y={Math.min(...scr.map((p) => p[1])) - 6}
                  width={Math.max(...scr.map((p) => p[0])) - Math.min(...scr.map((p) => p[0])) + 12}
                  height={Math.max(...scr.map((p) => p[1])) - Math.min(...scr.map((p) => p[1])) + 12}
                  fill="none"
                  stroke="#64748b"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              ) : null}
              {m.number != null ? <Badge m={m} at={[ax, ay]} sel={sel} onSelect={onSelect} /> : null}
            </g>
          );
        })}

      {draft && draft.page === page ? <DraftPreview draft={draft} viewport={viewport} /> : null}
    </svg>
  );
}

function Badge({ m, at, sel, onSelect }: { m: MarkupItem; at: Point; sel: boolean; onSelect: (id: string) => void }) {
  return (
    <g className="pointer-events-auto cursor-pointer" onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelect(m.id)}>
      <circle cx={at[0]} cy={at[1]} r={sel ? 12 : 10} fill={badgeColor(m)} stroke="white" strokeWidth={2} />
      <text x={at[0]} y={at[1] + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="white">
        {m.number}
      </text>
    </g>
  );
}

function DraftPreview({ draft, viewport }: { draft: Draft; viewport: PageViewport }) {
  const hex = COLOR_INFO[draft.color].hex;
  const w = screenStroke(draft.kind, draft.strokeWidth, viewport.scale);
  if (draft.kind === "TEXT") {
    const [[x, y]] = toScreen(viewport, draft.points);
    return <circle cx={x} cy={y} r={10} fill="none" stroke={hex} strokeWidth={2} strokeDasharray="4 3" />;
  }
  if (draft.points.length < 2) return null;
  if (draft.kind === "CALLOUT") {
    const { tip, rect } = calloutRect(viewport, draft.points);
    return (
      <g>
        <Arrow from={nearestEdgeMid(rect, tip)} to={tip} color={hex} width={w} lineStyle={draft.lineStyle} opacity={0.6} />
        <CalloutBox rect={rect} color={hex} width={w} lineStyle={draft.lineStyle} scale={viewport.scale} text="" opacity={0.6} />
      </g>
    );
  }
  return (
    <Shape kind={draft.kind} pts={toScreen(viewport, draft.points)} color={hex} width={w} lineStyle={draft.lineStyle} opacity={0.6} />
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

/**
 * Painel de formatação (lateral esquerda): cor, espessura e tipo de linha.
 * Aparece só com uma ferramenta escolhida (vale para o próximo desenho) ou com
 * uma marcação editável selecionada (altera aquela marcação).
 */
export function FormatPanel({
  heading,
  kind,
  value,
  lockCategory,
  onChange,
  onClose,
}: {
  heading: string;
  /** Ferramenta/marcação: define a escala de espessura (marca-texto × formas). */
  kind: MarkupKind;
  value: MarkupStyle;
  /** Marcação existente: a cor só troca dentro da mesma categoria. */
  lockCategory: boolean;
  onChange: (patch: Partial<MarkupStyle>) => void;
  onClose?: () => void;
}) {
  const widths = kind === "INK" ? STROKE_OPTIONS.ink : STROKE_OPTIONS.shape;
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto px-3 py-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold text-ink">{heading}</p>
        {onClose ? (
          <button type="button" onClick={onClose} className="text-ink-faint hover:text-ink" title="Fechar (Esc)">
            ✕
          </button>
        ) : null}
      </div>

      <fieldset>
        <legend className="mb-1.5 font-medium text-ink-soft">Cor (situação)</legend>
        <div className="space-y-1">
          {MARKUP_COLORS.map((c) => {
            const blocked = lockCategory && isIssueColor(c) !== isIssueColor(value.color);
            return (
              <button
                key={c}
                type="button"
                disabled={blocked}
                onClick={() => onChange({ color: c })}
                aria-pressed={value.color === c}
                title={blocked ? "Pendência e indicação não se trocam: remova e marque de novo" : COLOR_INFO[c].meaning}
                className={clsx(
                  "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left",
                  value.color === c ? "bg-canvas ring-1 ring-ink-soft" : "hover:bg-canvas",
                  blocked && "opacity-40",
                )}
              >
                <ColorDot color={c} className="mt-0.5 h-3.5 w-3.5" />
                <span>
                  <span className="block font-medium text-ink">{COLOR_INFO[c].label}</span>
                  <span className="block leading-tight text-ink-faint">{COLOR_INFO[c].meaning}</span>
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 font-medium text-ink-soft">Espessura</legend>
        <div className="space-y-1">
          {widths.map((o) => (
            <button
              key={o.pt}
              type="button"
              onClick={() => onChange({ strokeWidth: o.pt })}
              aria-pressed={value.strokeWidth === o.pt}
              className={clsx(
                "flex w-full items-center gap-2 rounded-md px-2 py-1",
                value.strokeWidth === o.pt ? "bg-canvas ring-1 ring-ink-soft" : "hover:bg-canvas",
              )}
            >
              <svg width="44" height="14" aria-hidden>
                <line
                  x1="2"
                  y1="7"
                  x2="42"
                  y2="7"
                  stroke={COLOR_INFO[value.color].hex}
                  strokeOpacity={kind === "INK" ? 0.5 : 1}
                  strokeWidth={kind === "INK" ? Math.min(12, o.pt / 2) : Math.min(6, o.pt)}
                  strokeLinecap="round"
                />
              </svg>
              <span className="text-ink-body">{o.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 font-medium text-ink-soft">Tipo de linha</legend>
        <div className="space-y-1">
          {LINE_STYLES.map((l) => (
            <button
              key={l.value}
              type="button"
              onClick={() => onChange({ lineStyle: l.value })}
              aria-pressed={value.lineStyle === l.value}
              className={clsx(
                "flex w-full items-center gap-2 rounded-md px-2 py-1",
                value.lineStyle === l.value ? "bg-canvas ring-1 ring-ink-soft" : "hover:bg-canvas",
              )}
            >
              <svg width="44" height="10" aria-hidden>
                <line
                  x1="2"
                  y1="5"
                  x2="42"
                  y2="5"
                  stroke="#334155"
                  strokeWidth={2}
                  strokeDasharray={dashArray(l.value, 2)}
                  strokeLinecap={l.value === "DOTTED" || l.value === "DASHDOT" ? "round" : undefined}
                />
              </svg>
              <span className="text-ink-body">{l.label}</span>
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

const STATUS_STYLE: Record<MarkupStatus, string> = {
  OPEN: "bg-canvas text-ink-soft",
  IN_CORRECTION: "bg-amber-50 text-amber-800",
  ANSWERED: "bg-sky-50 text-sky-800",
  AWAITING_RECHECK: "bg-sky-50 text-sky-800",
  CLOSED: "bg-green-50 text-green-700",
  REOPENED: "bg-red-50 text-red-700",
  DEVIATION: "bg-violet-50 text-violet-700",
};

function StatusChip({ status }: { status: MarkupStatus }) {
  return <span className={clsx("rounded px-1.5 py-0.5 text-[11px] font-medium", STATUS_STYLE[status])}>{STATUS_LABEL[status]}</span>;
}

function OriginChip({ origin }: { origin: MarkupOrigin }) {
  return (
    <span
      className={clsx(
        "rounded border px-1 py-px text-[10px]",
        origin === "CLIENT" ? "border-line text-ink-soft" : "border-amber-200 bg-amber-50/60 text-amber-800",
      )}
      title={origin === "CLIENT" ? "Achada pelo cliente" : "Interna: não vai ao cliente"}
    >
      {ORIGIN_LABEL[origin]}
    </span>
  );
}

/** Desenho que precisa de texto (pendência, ou texto/texto com seta). */
export function draftNeedsText(d: Draft): boolean {
  return isIssueColor(d.color) || d.kind === "TEXT" || d.kind === "CALLOUT";
}

function draftForm(fd: FormData, revisionId: string, d: Draft) {
  fd.set("revisionId", revisionId);
  fd.set("kind", d.kind);
  fd.set("color", d.color);
  fd.set("strokeWidth", String(d.strokeWidth));
  fd.set("lineStyle", d.lineStyle);
  fd.set("page", String(d.page));
  fd.set("geometry", JSON.stringify({ points: d.points }));
  return fd;
}

/** Indicação sem texto (amarelo/verde): salva direto ao soltar o mouse. */
export async function saveQuickMark(revisionId: string, d: Draft): Promise<string | null> {
  const r = await createMarkup(draftForm(new FormData(), revisionId, d));
  return r.error ?? null;
}

/** Ajuste parcial (formato ou posição) de uma marcação existente. */
export async function patchMarkup(id: string, patch: Partial<MarkupStyle> & { points?: Point[] }): Promise<string | null> {
  const fd = new FormData();
  fd.set("markupId", id);
  if (patch.color) fd.set("color", patch.color);
  if (patch.strokeWidth) fd.set("strokeWidth", String(patch.strokeWidth));
  if (patch.lineStyle) fd.set("lineStyle", patch.lineStyle);
  if (patch.points) fd.set("geometry", JSON.stringify({ points: patch.points }));
  const r = await updateMarkup(fd);
  return r.error ?? null;
}

/** Edição do texto da marcação (formato fica no painel da esquerda). */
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

/** Painel lateral direito: nova marcação (comentário), lista, edição e resposta. */
export function MarkupPanel({
  config,
  draft,
  selectedId,
  error: externalError,
  onCancelDraft,
  onSaved,
  onSelect,
}: {
  config: MarkupConfig;
  draft: Draft | null;
  selectedId: string | null;
  error?: string | null;
  onCancelDraft: () => void;
  onSaved: () => void;
  onSelect: (m: MarkupItem) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [replying, setReplying] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const summary = summarizeMarkups(config.items.filter((m) => !m.carried));
  // Pendências desta folha primeiro; depois as trazidas de versões/revisões
  // anteriores para reconferência (back-check).
  const byNumber = (a: MarkupItem, b: MarkupItem) => (a.number ?? 0) - (b.number ?? 0);
  const issues = [
    ...config.items.filter((m) => isIssueColor(m.color) && !m.carried).sort(byNumber),
    ...config.items.filter((m) => isIssueColor(m.color) && m.carried).sort(byNumber),
  ];
  const checks = config.items
    .filter((m) => !isIssueColor(m.color))
    .sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt));
  const shownError = error ?? externalError ?? null;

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
          {summary.total} pendência(s) · {summary.open} com o projetista · {summary.answered} respondida(s) ·{" "}
          {summary.resolved} encerrada(s)
          {summary.checked ? ` · ${summary.checked} indicação(ões)` : ""}
        </p>
        {config.note ? <p className="mt-1 text-xs text-ink-soft">{config.note}</p> : null}
      </div>

      {draft && draftNeedsText(draft) ? (
        <form
          className="space-y-2 border-b border-line bg-canvas px-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => createMarkup(draftForm(new FormData(e.currentTarget), config.revisionId, draft)), onSaved);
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

      {shownError ? <p className="mx-3 mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{shownError}</p> : null}

      <ul className="flex-1 divide-y divide-line overflow-y-auto">
        {issues.length === 0 && checks.length === 0 ? (
          <li className="px-3 py-4 text-xs text-ink-faint">
            {config.canCreate ? "Nenhuma marcação. Escolha uma ferramenta acima e desenhe na folha." : "Nenhuma marcação."}
          </li>
        ) : null}
        {issues.map((m, i) => (
          <li key={m.id} id={`markup-${m.id}`} className={clsx("px-3 py-2.5", m.id === selectedId && "bg-accent-subtle")}>
            {m.carried && !issues[i - 1]?.carried ? (
              <p className="-mx-3 -mt-2.5 mb-2 border-b border-line bg-canvas px-3 py-1.5 text-[11px] font-medium text-ink-soft">
                Para reconferir · pendências de versões ou revisões anteriores, na mesma posição da folha
              </p>
            ) : null}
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
              <OriginChip origin={m.origin} />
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
              {m.carried ? <span className="font-medium text-ink-soft">{m.carried.label} · </span> : null}
              {COLOR_INFO[m.color].meaning} · {m.authorName} · {fmt(m.createdAt)}
            </p>

            {m.reply || m.answer || m.status === "IN_CORRECTION" ? (
              <div
                className="mt-1.5 border-l-2 pl-2"
                style={{ borderColor: m.status === "CLOSED" ? UI_COLOR.addressed : UI_COLOR.reply }}
              >
                {m.reply ? (
                  <p className="whitespace-pre-wrap text-sm" style={{ color: UI_COLOR.reply }}>
                    {m.reply}
                  </p>
                ) : null}
                <p className="text-[11px] text-ink-faint">
                  {m.answer ? ANSWER_LABEL[m.answer] : STATUS_LABEL[m.status]}
                  {m.repliedByName ? ` · ${m.repliedByName}` : ""}
                  {m.repliedAt ? ` · ${fmt(m.repliedAt)}` : ""}
                </p>
              </div>
            ) : null}

            {m.checkedByName && (m.status === "CLOSED" || m.status === "REOPENED" || m.status === "DEVIATION") ? (
              <div className="mt-1 border-l-2 border-line pl-2">
                {m.checkNote ? <p className="whitespace-pre-wrap text-sm text-ink-body">{m.checkNote}</p> : null}
                <p className="text-[11px] text-ink-faint">
                  {STATUS_LABEL[m.status]} · {m.checkedByName}
                  {m.checkedAt ? ` · ${fmt(m.checkedAt)}` : ""}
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
                  run(() => answerMarkup(fd), () => setReplying(null));
                }}
              >
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="radio" name="answer" value="IN_CORRECTION" defaultChecked={m.status === "OPEN" || m.status === "REOPENED"} /> Em correção
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" name="answer" value="IMPLEMENTED" defaultChecked={m.status === "IN_CORRECTION" || m.answer === "IMPLEMENTED"} /> Implementada
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" name="answer" value="NOT_IMPLEMENTED" defaultChecked={m.answer === "NOT_IMPLEMENTED"} /> Não
                    implementada
                  </label>
                </div>
                <textarea
                  name="reply"
                  defaultValue={m.reply ?? ""}
                  rows={2}
                  placeholder="Resposta (obrigatória se não implementada)"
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

            {checking === m.id ? (
              <form
                className="mt-1.5 space-y-1.5 rounded border border-line p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  fd.set("markupId", m.id);
                  run(() => recheckMarkup(fd), () => setChecking(null));
                }}
              >
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {m.status === "ANSWERED" || m.status === "AWAITING_RECHECK" ? (
                    <>
                      <label className="flex items-center gap-1">
                        <input type="radio" name="verdict" value="CLOSE" defaultChecked /> Correção confirmada (encerrar)
                      </label>
                      <label className="flex items-center gap-1">
                        <input type="radio" name="verdict" value="REOPEN" /> Reabrir
                      </label>
                    </>
                  ) : null}
                  <label className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="verdict"
                      value="DEVIATION"
                      defaultChecked={!(m.status === "ANSWERED" || m.status === "AWAITING_RECHECK")}
                    />{" "}
                    Aceitar como desvio
                  </label>
                </div>
                <textarea
                  name="note"
                  rows={2}
                  placeholder="Observação (obrigatória para reabrir ou aceitar como desvio)"
                  className="w-full rounded border border-line px-2 py-1 text-sm"
                />
                <div className="flex gap-2">
                  <button type="submit" disabled={pending} className="rounded bg-accent px-2.5 py-0.5 text-xs text-white">
                    Registrar conferência
                  </button>
                  <button type="button" onClick={() => setChecking(null)} className="text-xs text-ink-soft">
                    Cancelar
                  </button>
                </div>
              </form>
            ) : null}

            <div className="mt-1 flex flex-wrap gap-3">
              {m.canEdit && editing !== m.id ? (
                <>
                  <button type="button" onClick={() => setEditing(m.id)} className="text-[11px] text-accent hover:underline">
                    Editar texto
                  </button>
                  <button type="button" onClick={() => remove(m)} className="text-[11px] text-ink-soft hover:text-red-700">
                    Remover
                  </button>
                </>
              ) : null}
              {m.canAnswer && replying !== m.id ? (
                <button type="button" onClick={() => setReplying(m.id)} className="text-[11px] text-accent hover:underline">
                  {m.status === "ANSWERED" ? "Alterar resposta" : "Responder"}
                </button>
              ) : null}
              {m.canRecheck && checking !== m.id ? (
                <button type="button" onClick={() => setChecking(m.id)} className="text-[11px] text-accent hover:underline">
                  Conferir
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
