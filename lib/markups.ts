/**
 * Marcações sobre o PDF da revisão — regras puras (test/markups.test.mjs).
 *
 * Decisões de 12/12/2026 (Luiz Paulo):
 * - Cores: vermelho = analista/cliente (marcação aberta), azul = resposta da
 *   projetista, verde = atendido.
 * - Status e resposta já na primeira entrega.
 * - Analista da vez e gerente marcam; a projetista só responde.
 *
 * Ciclo: o analista marca enquanto a revisão está em análise (e só ele, ou o
 * gerente, edita/remove a própria marcação até o parecer). Depois do parecer
 * as marcações travam e a projetista responde cada uma (Atendido / Não
 * atendido + texto).
 */

export type MarkupKind = "CLOUD" | "RECT" | "ARROW" | "TEXT" | "INK";
export type MarkupStatus = "OPEN" | "ADDRESSED" | "NOT_ADDRESSED";
export type Point = [number, number];

export const MARKUP_KINDS: MarkupKind[] = ["CLOUD", "RECT", "ARROW", "TEXT", "INK"];

export const KIND_LABEL: Record<MarkupKind, string> = {
  CLOUD: "Nuvem",
  RECT: "Retângulo",
  ARROW: "Seta",
  TEXT: "Texto",
  INK: "Caneta",
};

export const STATUS_LABEL: Record<MarkupStatus, string> = {
  OPEN: "Aberta",
  ADDRESSED: "Atendida",
  NOT_ADDRESSED: "Não atendida",
};

export const MARKUP_COLOR = {
  analyst: "#dc2626",
  reply: "#2563eb",
  addressed: "#16a34a",
} as const;

/** Cor do desenho na folha pelo status. */
export function markupColor(status: MarkupStatus): string {
  return status === "ADDRESSED" ? MARKUP_COLOR.addressed : MARKUP_COLOR.analyst;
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
  if (n !== 2) return null;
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

/** Próximo número da marcação na revisão. */
export function nextMarkupNumber(existing: number[]): number {
  return existing.length ? Math.max(...existing) + 1 : 1;
}

export interface MarkupSummary {
  total: number;
  open: number;
  addressed: number;
  notAddressed: number;
}

export function summarizeMarkups(items: { status: MarkupStatus }[]): MarkupSummary {
  return {
    total: items.length,
    open: items.filter((m) => m.status === "OPEN").length,
    addressed: items.filter((m) => m.status === "ADDRESSED").length,
    notAddressed: items.filter((m) => m.status === "NOT_ADDRESSED").length,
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
