/**
 * Marcações sobre o PDF da revisão — regras puras (test/markups.test.mjs).
 *
 * Decisões de 12/12/2026 (Luiz Paulo):
 * - A cor é a situação, pela tabela clássica de CQP: vermelho = correção,
 *   alteração ou acréscimo; azul = excluir/apagar do desenho (ambas são
 *   pendência: número, comentário, status e resposta); amarelo = conferido;
 *   verde = correção confirmada (ambas só indicação: sem número nem resposta,
 *   fora das contagens de pendência).
 * - Todo desenho tem cor e espessura escolhidas; a caneta é marca-texto
 *   translúcido.
 * - Status e resposta já na primeira entrega.
 * - Analista da vez e gerente marcam; a projetista só responde.
 *
 * Texto com seta (CALLOUT): 3 pontos — [ponta da seta, canto da caixa, canto
 * oposto]; a caixa é redimensionável. Formato antigo de 2 pontos ainda é lido.
 *
 * Ajustes (mover, redimensionar a caixa, formatar) seguem canEditMarkup:
 * só antes do parecer, pelo autor ou gerente.
 *
 * Ciclo: o analista marca enquanto a revisão está em análise (e só ele, ou o
 * gerente, edita/remove a própria marcação até o parecer). Depois do parecer
 * as marcações travam e a projetista responde cada uma (Atendido / Não
 * atendido + texto).
 */

export type MarkupKind = "CLOUD" | "RECT" | "ARROW" | "TEXT" | "INK" | "CALLOUT";
export type MarkupColor = "RED" | "BLUE" | "YELLOW" | "GREEN";
export type MarkupLineStyle = "SOLID" | "DASHED" | "DOTTED" | "DASHDOT";

export const LINE_STYLES: { value: MarkupLineStyle; label: string }[] = [
  { value: "SOLID", label: "Contínua" },
  { value: "DASHED", label: "Tracejada" },
  { value: "DOTTED", label: "Pontilhada" },
  { value: "DASHDOT", label: "Traço-ponto" },
];

export function parseLineStyle(v: unknown): MarkupLineStyle | null {
  return LINE_STYLES.some((l) => l.value === v) ? (v as MarkupLineStyle) : null;
}

/** stroke-dasharray do SVG para o tipo de linha, proporcional à espessura na tela. */
export function dashArray(style: MarkupLineStyle | null | undefined, width: number): string | undefined {
  const w = Math.max(1, width);
  switch (style) {
    case "DASHED":
      return `${(4 * w).toFixed(1)} ${(3 * w).toFixed(1)}`;
    case "DOTTED":
      return `0.1 ${(2.2 * w).toFixed(1)}`;
    case "DASHDOT":
      return `${(6 * w).toFixed(1)} ${(2.5 * w).toFixed(1)} 0.1 ${(2.5 * w).toFixed(1)}`;
    default:
      return undefined;
  }
}
export type MarkupStatus = "OPEN" | "ADDRESSED" | "NOT_ADDRESSED";
export type Point = [number, number];

export const MARKUP_KINDS: MarkupKind[] = ["CLOUD", "RECT", "ARROW", "TEXT", "CALLOUT", "INK"];
export const MARKUP_COLORS: MarkupColor[] = ["RED", "BLUE", "YELLOW", "GREEN"];

/** Tabela de cores (situação). */
export const COLOR_INFO: Record<MarkupColor, { label: string; meaning: string; hex: string; issue: boolean }> = {
  RED: { label: "Vermelho", meaning: "Correção, alteração ou acréscimo", hex: "#dc2626", issue: true },
  BLUE: { label: "Azul", meaning: "Excluir / apagar do desenho", hex: "#2563eb", issue: true },
  YELLOW: { label: "Amarelo", meaning: "Conferido e aprovado (não gera pendência)", hex: "#eab308", issue: false },
  GREEN: { label: "Verde", meaning: "Correção confirmada (não gera pendência)", hex: "#16a34a", issue: false },
};

/** Vermelho e azul pedem ação (pendência); amarelo e verde são indicação. */
export function isIssueColor(color: MarkupColor): boolean {
  return COLOR_INFO[color].issue;
}

/** Marcação de indicação (amarelo/verde): sem número, comentário opcional, sem resposta. */
export function isCheckMark(m: { color: MarkupColor }): boolean {
  return !isIssueColor(m.color);
}

export function parseColor(v: unknown): MarkupColor | null {
  return MARKUP_COLORS.includes(v as MarkupColor) ? (v as MarkupColor) : null;
}

/** Espessuras oferecidas (pontos do PDF): formas e marca-texto têm escalas próprias. */
export const STROKE_OPTIONS = {
  shape: [
    { label: "Fino", pt: 1 },
    { label: "Médio", pt: 2 },
    { label: "Grosso", pt: 4 },
    { label: "Extra", pt: 7 },
  ],
  ink: [
    { label: "Fino", pt: 4 },
    { label: "Médio", pt: 8 },
    { label: "Grosso", pt: 14 },
    { label: "Extra", pt: 24 },
  ],
} as const;

export function defaultStroke(kind: MarkupKind): number {
  return kind === "INK" ? 8 : 2;
}

/** Espessura aceita (0,5 a 40 pt); inválida ou vazia = padrão da ferramenta. */
export function parseStrokeWidth(kind: MarkupKind, v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return defaultStroke(kind);
  return Math.min(40, Math.max(0.5, Math.round(n * 10) / 10));
}

/** Espessura na tela: acompanha o zoom, com um mínimo para continuar visível. */
export function screenStroke(kind: MarkupKind, pt: number | null | undefined, scale: number): number {
  const w = (pt ?? defaultStroke(kind)) * scale;
  return Math.max(kind === "INK" ? 3 : 1.5, w);
}

export const KIND_LABEL: Record<MarkupKind, string> = {
  CLOUD: "Nuvem",
  RECT: "Retângulo",
  ARROW: "Seta",
  TEXT: "Texto",
  INK: "Caneta (marca-texto)",
  CALLOUT: "Texto com seta",
};

export const STATUS_LABEL: Record<MarkupStatus, string> = {
  OPEN: "Aberta",
  ADDRESSED: "Atendida",
  NOT_ADDRESSED: "Não atendida",
};

/** Cores de interface: resposta da projetista (texto do painel) e "atendida". */
export const UI_COLOR = {
  reply: "#334155",
  addressed: "#16a34a",
} as const;

/** Cor do número na folha: a da marcação, ou verde quando já atendida. */
export function badgeColor(m: { color: MarkupColor; status: MarkupStatus }): string {
  return m.status === "ADDRESSED" ? UI_COLOR.addressed : COLOR_INFO[m.color].hex;
}

export const MAX_COMMENT = 2000;
export const MAX_INK_POINTS = 2000;
/** Coordenada máxima aceita, em pontos (A0 tem 3370 pt; folga para formatos longos). */
const MAX_COORD = 20_000;

/** Revisão em que o parecer já saiu: marcações travadas, resposta liberada. */
const ANSWERABLE = ["COMMENTED", "REJECTED", "APPROVED", "SUPERSEDED"];

export interface Actor {
  isManager: boolean;
  /** Analista da vez (designado, ou o responsável quando não há designado). */
  isAnalyst: boolean;
  /** Projetista (responsável) do documento. */
  isResponsible: boolean;
  isExecutive?: boolean;
}

export function canCreateMarkup(status: string, a: Actor): boolean {
  return !a.isExecutive && status === "IN_REVIEW" && (a.isManager || a.isAnalyst);
}

export function canEditMarkup(status: string, a: Actor & { isAuthor: boolean }): boolean {
  return !a.isExecutive && status === "IN_REVIEW" && (a.isManager || a.isAuthor);
}

export function canReplyMarkup(status: string, a: Actor): boolean {
  return !a.isExecutive && ANSWERABLE.includes(status) && (a.isManager || a.isResponsible);
}

export function parseKind(v: unknown): MarkupKind | null {
  return MARKUP_KINDS.includes(v as MarkupKind) ? (v as MarkupKind) : null;
}

export function parseReplyStatus(v: unknown): MarkupStatus | null {
  return v === "ADDRESSED" || v === "NOT_ADDRESSED" || v === "OPEN" ? v : null;
}

const isCoord = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_COORD;

/**
 * Valida e normaliza a geometria (arredonda a 0,01 pt). Nuvem, retângulo e
 * seta = 2 pontos; texto = 1; caneta = 2 a MAX_INK_POINTS.
 */
export function parseGeometry(kind: MarkupKind, raw: unknown): { points: Point[] } | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const pts = (value as { points?: unknown })?.points;
  if (!Array.isArray(pts)) return null;
  const points: Point[] = [];
  for (const p of pts) {
    if (!Array.isArray(p) || p.length !== 2 || !isCoord(p[0]) || !isCoord(p[1])) return null;
    points.push([Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
  }
  const n = points.length;
  if (kind === "TEXT") return n === 1 ? { points } : null;
  if (kind === "INK") return n >= 2 && n <= MAX_INK_POINTS ? { points } : null;
  if (kind === "CALLOUT") {
    // [ponta, canto da caixa, canto oposto da caixa]; 2 pontos = formato antigo (caixa padrão).
    if (n === 3) {
      const [, [ax, ay], [bx, by]] = points;
      return Math.abs(bx - ax) >= 10 && Math.abs(by - ay) >= 6 ? { points } : null;
    }
    if (n !== 2) return null;
  } else if (n !== 2) return null;
  // Forma degenerada (clique sem arrastar) não é marcação.
  const [[x1, y1], [x2, y2]] = points;
  if (Math.abs(x2 - x1) < 1 && Math.abs(y2 - y1) < 1) return null;
  return { points };
}

export function cleanComment(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.slice(0, MAX_COMMENT);
}

/** Próximo número da marcação na revisão (indicação amarela/verde não tem número). */
export function nextMarkupNumber(existing: (number | null)[]): number {
  const used = existing.filter((n): n is number => typeof n === "number");
  return used.length ? Math.max(...used) + 1 : 1;
}

export interface MarkupSummary {
  /** Pendências (vermelho/azul); indicações amarelas/verdes ficam fora. */
  total: number;
  open: number;
  addressed: number;
  notAddressed: number;
  /** Indicações (amarelo = conferido, verde = correção confirmada). */
  checked: number;
}

export function summarizeMarkups(items: { status: MarkupStatus; color?: MarkupColor }[]): MarkupSummary {
  const issues = items.filter((m) => !m.color || isIssueColor(m.color));
  return {
    total: issues.length,
    open: issues.filter((m) => m.status === "OPEN").length,
    addressed: issues.filter((m) => m.status === "ADDRESSED").length,
    notAddressed: issues.filter((m) => m.status === "NOT_ADDRESSED").length,
    checked: items.length - issues.length,
  };
}

/**
 * Caminho SVG da nuvem de revisão sobre um retângulo (em px da tela):
 * arcos para fora ao longo do perímetro, percorrido no sentido horário.
 */
export function cloudPath(x: number, y: number, w: number, h: number, bump = 12): string {
  const edges: [number, number, number, number][] = [
    [x, y, x + w, y],
    [x + w, y, x + w, y + h],
    [x + w, y + h, x, y + h],
    [x, y + h, x, y],
  ];
  let d = `M ${x} ${y}`;
  for (const [ax, ay, bx, by] of edges) {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / bump));
    const sx = (bx - ax) / n;
    const sy = (by - ay) / n;
    const r = Math.hypot(sx, sy) / 2;
    for (let i = 1; i <= n; i++) {
      d += ` A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${(ax + sx * i).toFixed(2)} ${(ay + sy * i).toFixed(2)}`;
    }
  }
  return d + " Z";
}


/** Caixa padrão do texto com seta, em pontos do PDF. */
export const CALLOUT_DEFAULT = { w: 150, h: 40 } as const;

/**
 * Normaliza o texto com seta para [ponta, canto, canto oposto]. No formato
 * antigo (2 pontos) a caixa nasce no 2º ponto com o tamanho padrão, crescendo
 * para o lado oposto ao da ponta.
 */
export function calloutPoints(points: Point[]): [Point, Point, Point] {
  if (points.length >= 3) return [points[0], points[1], points[2]];
  const [tip, box] = points;
  const dir = box[0] >= tip[0] ? 1 : -1;
  const c1: Point = [box[0], box[1] + CALLOUT_DEFAULT.h / 2];
  const c2: Point = [box[0] + dir * CALLOUT_DEFAULT.w, box[1] - CALLOUT_DEFAULT.h / 2];
  return [tip, c1, c2];
}

/** Desloca todos os pontos (mover a marcação), em pontos do PDF. */
export function translatePoints(points: Point[], dx: number, dy: number): Point[] {
  return points.map(([x, y]) => [Math.round((x + dx) * 100) / 100, Math.round((y + dy) * 100) / 100]);
}

/** Ponto do meio da borda do retângulo (tela) mais perto de p: onde a seta encosta na caixa. */
export function nearestEdgeMid(r: { x: number; y: number; w: number; h: number }, p: Point): Point {
  const mids: Point[] = [
    [r.x + r.w / 2, r.y],
    [r.x + r.w, r.y + r.h / 2],
    [r.x + r.w / 2, r.y + r.h],
    [r.x, r.y + r.h / 2],
  ];
  let best = mids[0];
  let d = Infinity;
  for (const m of mids) {
    const dm = Math.hypot(m[0] - p[0], m[1] - p[1]);
    if (dm < d) {
      d = dm;
      best = m;
    }
  }
  return best;
}

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Novo retângulo (tela) ao arrastar uma alça; nunca menor que o mínimo. */
export function resizeRect(
  r: { x: number; y: number; w: number; h: number },
  handle: ResizeHandle,
  dx: number,
  dy: number,
  min = { w: 30, h: 16 },
): { x: number; y: number; w: number; h: number } {
  let { x, y, w, h } = r;
  if (handle.includes("e")) w = Math.max(min.w, w + dx);
  if (handle.includes("s")) h = Math.max(min.h, h + dy);
  if (handle.includes("w")) {
    const nw = Math.max(min.w, w - dx);
    x += w - nw;
    w = nw;
  }
  if (handle.includes("n")) {
    const nh = Math.max(min.h, h - dy);
    y += h - nh;
    h = nh;
  }
  return { x, y, w, h };
}
