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
 * Ciclo de vida (12/12, claude/fluxo-documental-regras.md): marca o P1 na
 * autorrevisão, o P2 na verificação e o cliente (analista) na análise; cada
 * marcação guarda a origem. O projetista responde (em correção, implementada,
 * não implementada); quem achou confere (encerra, reabre ou aceita desvio).
 * Pendência vermelha/azul não resolvida trava a emissão (blockersFor*).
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
/**
 * Ciclo da pendência (fluxo de 12/12): Aberta → Em correção → Respondida →
 * Aguardando reconferência → Encerrada; mais Reaberta e Aceito como desvio.
 * Responder não encerra: quem encerra é quem confere.
 */
export type MarkupStatus =
  | "OPEN"
  | "IN_CORRECTION"
  | "ANSWERED"
  | "AWAITING_RECHECK"
  | "CLOSED"
  | "REOPENED"
  | "DEVIATION";
/** Quem achou: autorrevisão (P1), verificação (P2), cliente; IA depois. */
export type MarkupOrigin = "SELF_REVIEW" | "VERIFICATION" | "CLIENT" | "AI";
/** Resposta do projetista: implementada ou não (com justificativa). */
export type MarkupAnswer = "IMPLEMENTED" | "NOT_IMPLEMENTED";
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
  IN_CORRECTION: "Em correção",
  ANSWERED: "Respondida",
  AWAITING_RECHECK: "Aguardando reconferência",
  CLOSED: "Encerrada",
  REOPENED: "Reaberta",
  DEVIATION: "Aceito como desvio",
};

export const ORIGIN_LABEL: Record<MarkupOrigin, string> = {
  SELF_REVIEW: "Autorrevisão",
  VERIFICATION: "Verificação",
  CLIENT: "Cliente",
  AI: "IA",
};

export const ANSWER_LABEL: Record<MarkupAnswer, string> = {
  IMPLEMENTED: "Implementada",
  NOT_IMPLEMENTED: "Não implementada",
};

/** Ainda com o projetista: aberta, em correção ou reaberta. */
export const WITH_ISSUER: MarkupStatus[] = ["OPEN", "IN_CORRECTION", "REOPENED"];
/** Respondida, esperando quem confere. */
export const WITH_CHECKER: MarkupStatus[] = ["ANSWERED", "AWAITING_RECHECK"];
/** Resolvida: encerrada ou aceita como desvio (desvio libera a emissão — decisão provisória de 12/12). */
export const RESOLVED: MarkupStatus[] = ["CLOSED", "DEVIATION"];

export function isResolved(status: MarkupStatus): boolean {
  return RESOLVED.includes(status);
}

/** Origens internas: não vão ao cliente. */
export function isInternalOrigin(origin: MarkupOrigin): boolean {
  return origin === "SELF_REVIEW" || origin === "VERIFICATION";
}

/** Cores de interface: resposta da projetista (texto do painel) e "resolvida". */
export const UI_COLOR = {
  reply: "#334155",
  addressed: "#16a34a",
} as const;

/** Cor do número na folha: a da marcação, ou verde quando já encerrada. */
export function badgeColor(m: { color: MarkupColor; status: MarkupStatus }): string {
  return m.status === "CLOSED" ? UI_COLOR.addressed : COLOR_INFO[m.color].hex;
}

export const MAX_COMMENT = 2000;
export const MAX_INK_POINTS = 2000;
/** Coordenada máxima aceita, em pontos (A0 tem 3370 pt; folga para formatos longos). */
const MAX_COORD = 20_000;

/** Revisão em que o parecer do cliente já saiu: o projetista responde as pendências do cliente. */
const ANSWERABLE = ["COMMENTED", "REJECTED", "APPROVED", "SUPERSEDED"];

export interface Actor {
  isManager: boolean;
  /** Analista da vez (designado, ou o responsável quando não há designado). */
  isAnalyst: boolean;
  /** Projetista (responsável) do documento — o P1. */
  isResponsible: boolean;
  /** Verificador interno (P2) designado para a revisão. */
  isVerifier?: boolean;
  isExecutive?: boolean;
}

/** Situação da revisão que decide quem marca (status + etapa do ciclo interno). */
export interface MarkupStage {
  status: string;
  /** null = em produção / sem ciclo interno; SELF_REVIEW, VERIFICATION, VERIFIED. */
  internalStage?: string | null;
}

/**
 * Origem da marcação que este usuário pode fazer agora, ou null se não pode
 * marcar. Autorrevisão: P1 (ou gerente). Verificação: P2 (ou gerente).
 * Análise do cliente: analista da vez (ou gerente, registrando pelo cliente).
 */
export function markingOrigin(st: MarkupStage, a: Actor): MarkupOrigin | null {
  if (a.isExecutive) return null;
  if (st.status === "IN_REVIEW") return a.isManager || a.isAnalyst ? "CLIENT" : null;
  if (st.status !== "DRAFT") return null;
  if (st.internalStage === "SELF_REVIEW") return a.isManager || a.isResponsible ? "SELF_REVIEW" : null;
  if (st.internalStage === "VERIFICATION") return a.isManager || a.isVerifier ? "VERIFICATION" : null;
  return null;
}

export function canCreateMarkup(st: MarkupStage, a: Actor): boolean {
  return markingOrigin(st, a) != null;
}

/** Ajustar/remover: o autor (ou gerente), enquanto a etapa em que marcou continua aberta. */
export function canEditMarkup(st: MarkupStage, a: Actor & { isAuthor: boolean }, origin: MarkupOrigin): boolean {
  return markingOrigin(st, a) === origin && (a.isManager || a.isAuthor);
}

/**
 * O projetista (P1) ou o gerente responde a pendência: Em correção, ou
 * Respondida (implementada / não implementada).
 * - Autorrevisão e verificação: durante a autorrevisão da mesma revisão
 *   (a verificação reprovada volta para ela).
 * - Cliente: depois do parecer do cliente sobre aquela revisão.
 */
export function canAnswerMarkup(
  m: { origin: MarkupOrigin; status: MarkupStatus },
  st: MarkupStage,
  a: Actor,
): boolean {
  if (a.isExecutive || !(a.isManager || a.isResponsible)) return false;
  if (!(WITH_ISSUER.includes(m.status) || m.status === "ANSWERED")) return false;
  if (m.origin === "CLIENT" || m.origin === "AI") return ANSWERABLE.includes(st.status);
  return st.status === "DRAFT" && st.internalStage === "SELF_REVIEW";
}

/**
 * Quem confere a pendência (encerra, reabre ou aceita como desvio):
 * - Autorrevisão: o próprio P1 (ou gerente), durante a autorrevisão.
 * - Verificação: o P2 (ou gerente), durante a verificação.
 * - Cliente: o analista da revisão em análise (ou gerente), quando a revisão
 *   seguinte está com o cliente; o gerente também a qualquer momento depois
 *   de respondida (registro pelo cliente).
 * `current` é a situação da revisão vigente do documento (para pendência do cliente).
 */
export function canRecheckMarkup(
  m: { origin: MarkupOrigin; status: MarkupStatus },
  own: MarkupStage,
  current: MarkupStage & { isCurrentAnalyst?: boolean; sameRevision?: boolean },
  a: Actor,
): boolean {
  if (a.isExecutive || isResolved(m.status)) return false;
  if (m.origin === "SELF_REVIEW") {
    return own.status === "DRAFT" && own.internalStage === "SELF_REVIEW" && (a.isManager || a.isResponsible);
  }
  if (m.origin === "VERIFICATION") {
    return own.status === "DRAFT" && own.internalStage === "VERIFICATION" && (a.isManager || !!a.isVerifier);
  }
  // Cliente (ou IA): o gerente registra pelo cliente a qualquer momento; o
  // analista, quando a revisão seguinte está com ele em análise.
  if (a.isManager) return true;
  return current.status === "IN_REVIEW" && !current.sameRevision && !!current.isCurrentAnalyst;
}

export type RecheckVerdict = "CLOSE" | "REOPEN" | "DEVIATION";

export function parseVerdict(v: unknown): RecheckVerdict | null {
  return v === "CLOSE" || v === "REOPEN" || v === "DEVIATION" ? v : null;
}

/** Novo status pela conferência. Encerrar/reabrir só o que foi respondido; desvio vale de qualquer situação aberta. */
export function statusAfterRecheck(current: MarkupStatus, v: RecheckVerdict): MarkupStatus | null {
  if (isResolved(current)) return null;
  if (v === "DEVIATION") return "DEVIATION";
  if (!WITH_CHECKER.includes(current)) return null;
  return v === "CLOSE" ? "CLOSED" : "REOPENED";
}

export type AnswerChoice = "IN_CORRECTION" | MarkupAnswer;

export function parseAnswer(v: unknown): AnswerChoice | null {
  return v === "IN_CORRECTION" || v === "IMPLEMENTED" || v === "NOT_IMPLEMENTED" ? v : null;
}

export function parseKind(v: unknown): MarkupKind | null {
  return MARKUP_KINDS.includes(v as MarkupKind) ? (v as MarkupKind) : null;
}

// ---------------------------------------------------------------------------
// Travas de emissão (bloqueio automático por pendência)

export interface BlockingInput {
  color: MarkupColor;
  status: MarkupStatus;
  origin: MarkupOrigin;
  revisionId: string;
}

/**
 * Pendências que impedem o envio para a verificação (P1 → P2): qualquer
 * pendência do documento ainda com o projetista (aberta, em correção,
 * reaberta) e as da própria autorrevisão desta revisão que não foram
 * encerradas pelo P1.
 */
export function blockersForVerification<T extends BlockingInput>(items: T[], revisionId: string): T[] {
  return items.filter(
    (m) =>
      isIssueColor(m.color) &&
      (WITH_ISSUER.includes(m.status) || (m.origin === "SELF_REVIEW" && m.revisionId === revisionId && !isResolved(m.status))),
  );
}

/**
 * Pendências que impedem a aprovação do revisor e o envio ao cliente:
 * qualquer pendência ainda com o projetista e toda pendência interna desta
 * revisão (autorrevisão e verificação) não resolvida. As do cliente já
 * respondidas seguem para a reconferência do próprio cliente.
 */
export function blockersForRelease<T extends BlockingInput>(items: T[], revisionId: string): T[] {
  return items.filter(
    (m) =>
      isIssueColor(m.color) &&
      (WITH_ISSUER.includes(m.status) ||
        (isInternalOrigin(m.origin) && m.revisionId === revisionId && !isResolved(m.status))),
  );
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
  /** Com o projetista: aberta, em correção ou reaberta. */
  open: number;
  /** Respondidas, esperando a reconferência. */
  answered: number;
  /** Encerradas ou aceitas como desvio. */
  resolved: number;
  /** Indicações (amarelo = conferido, verde = correção confirmada). */
  checked: number;
  /** Pendências por origem (onde os erros são achados). */
  byOrigin: Record<MarkupOrigin, number>;
}

export function summarizeMarkups(
  items: { status: MarkupStatus; color?: MarkupColor; origin?: MarkupOrigin }[],
): MarkupSummary {
  const issues = items.filter((m) => !m.color || isIssueColor(m.color));
  const byOrigin: Record<MarkupOrigin, number> = { SELF_REVIEW: 0, VERIFICATION: 0, CLIENT: 0, AI: 0 };
  for (const m of issues) byOrigin[m.origin ?? "CLIENT"]++;
  return {
    total: issues.length,
    open: issues.filter((m) => WITH_ISSUER.includes(m.status)).length,
    answered: issues.filter((m) => WITH_CHECKER.includes(m.status)).length,
    resolved: issues.filter((m) => isResolved(m.status)).length,
    checked: items.length - issues.length,
    byOrigin,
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

/**
 * Onde os erros são achados (diferencial frente ao ACC Forma): pendências por
 * origem, com a fatia de cada uma. IA só aparece quando houver.
 */
export function originBreakdown(byOrigin: Record<MarkupOrigin, number>): { origin: MarkupOrigin; count: number; pct: number }[] {
  const order: MarkupOrigin[] = ["SELF_REVIEW", "VERIFICATION", "CLIENT", "AI"];
  const total = order.reduce((n, o) => n + (byOrigin[o] ?? 0), 0);
  return order
    .filter((o) => o !== "AI" || (byOrigin.AI ?? 0) > 0)
    .map((o) => ({ origin: o, count: byOrigin[o] ?? 0, pct: total ? Math.round(((byOrigin[o] ?? 0) / total) * 100) : 0 }));
}
