/**
 * Exportação do PDF com as marcações desenhadas e a lista de pendências
 * (ISSUES) no final — fase F4 do visualizador. Gerado na hora, não é gravado.
 *
 * As marcações estão em pontos do PDF (espaço do usuário da página, o mesmo
 * que o pdf-lib usa), então são desenhadas direto, sem conversão.
 * Testado em test/markup-export.test.mjs.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import {
  COLOR_INFO,
  KIND_LABEL,
  STATUS_LABEL,
  calloutPoints,
  defaultStroke,
  isIssueColor,
  nearestEdgeMid,
  type MarkupColor,
  type MarkupKind,
  type MarkupLineStyle,
  type MarkupStatus,
  type Point,
} from "@/lib/markups";

export interface ExportMarkup {
  number: number | null;
  page: number;
  kind: MarkupKind;
  color: MarkupColor;
  strokeWidth: number | null;
  lineStyle: MarkupLineStyle;
  points: Point[];
  comment: string;
  authorName: string;
  createdAt: Date;
  status: MarkupStatus;
  reply: string | null;
  repliedByName: string | null;
  repliedAt: Date | null;
}

export interface ExportInfo {
  documentNumber: string;
  documentName: string;
  revisionName: string;
  projectName: string;
  fileName: string;
  sha256: string | null;
  generatedBy: string;
  generatedAt: Date;
}

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Padrão de traço em pontos (mesma lógica da tela, em pt). */
export function dashPattern(style: MarkupLineStyle, w: number): number[] | undefined {
  const s = Math.max(0.75, w);
  switch (style) {
    case "DASHED":
      return [4 * s, 3 * s];
    case "DOTTED":
      return [0.5, 2.2 * s];
    case "DASHDOT":
      return [6 * s, 2.5 * s, 0.5, 2.5 * s];
    default:
      return undefined;
  }
}

/**
 * Texto seguro para as fontes padrão do PDF (WinAnsi): acentos do português
 * passam; o que a fonte não codifica vira "?".
 */
export function safeText(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text.replace(/\r/g, "")) {
    if (ch === "\n") {
      out += ch;
      continue;
    }
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

/** Quebra o texto em linhas que cabem na largura (pt). */
export function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of safeText(font, text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      // Palavra maior que a linha: corta.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > maxWidth && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > maxWidth) cut--;
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

/** Caminho SVG (eixo y para baixo) de pontos do PDF, para drawSvgPath com origem em (0,0). */
const svgY = (p: Point) => `${p[0].toFixed(2)} ${(-p[1]).toFixed(2)}`;

function cloudSvg(x1: number, y1: number, x2: number, y2: number, bump: number): string {
  // Retângulo em coordenadas SVG (y invertido), percorrido no sentido horário da tela.
  const x = Math.min(x1, x2);
  const w = Math.abs(x2 - x1);
  const top = -Math.max(y1, y2);
  const h = Math.abs(y2 - y1);
  const edges: [number, number, number, number][] = [
    [x, top, x + w, top],
    [x + w, top, x + w, top + h],
    [x + w, top + h, x, top + h],
    [x, top + h, x, top],
  ];
  let d = `M ${x} ${top}`;
  for (const [ax, ay, bx, by] of edges) {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / bump));
    const sx = (bx - ax) / n;
    const sy = (by - ay) / n;
    const r = Math.hypot(sx, sy) / 2;
    for (let i = 1; i <= n; i++) d += ` A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${(ax + sx * i).toFixed(2)} ${(ay + sy * i).toFixed(2)}`;
  }
  return d + " Z";
}

function drawArrow(page: PDFPage, from: Point, to: Point, color: RGB, w: number, dash?: number[]) {
  page.drawLine({ start: { x: from[0], y: from[1] }, end: { x: to[0], y: to[1] }, thickness: w, color, dashArray: dash });
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const h = Math.max(6, w * 4);
  const a1: Point = [to[0] - h * Math.cos(ang - 0.45), to[1] - h * Math.sin(ang - 0.45)];
  const a2: Point = [to[0] - h * Math.cos(ang + 0.45), to[1] - h * Math.sin(ang + 0.45)];
  page.drawSvgPath(`M ${svgY(to)} L ${svgY(a1)} L ${svgY(a2)} Z`, { x: 0, y: 0, color, borderWidth: 0 });
}

function drawBadge(page: PDFPage, bold: PDFFont, at: Point, n: number, color: RGB, r = 7) {
  page.drawCircle({ x: at[0], y: at[1], size: r, color, borderColor: rgb(1, 1, 1), borderWidth: 1.2 });
  const label = String(n);
  const size = (label.length > 2 ? 6 : 7.5) * (r / 7);
  page.drawText(label, {
    x: at[0] - bold.widthOfTextAtSize(label, size) / 2,
    y: at[1] - size * 0.35,
    size,
    font: bold,
    color: rgb(1, 1, 1),
  });
}

/** Desenha uma marcação na página (pontos já no espaço do PDF). */
function drawMarkup(page: PDFPage, font: PDFFont, bold: PDFFont, m: ExportMarkup) {
  const color = hexToRgb(COLOR_INFO[m.color].hex);
  const w = m.strokeWidth ?? defaultStroke(m.kind);
  const dash = dashPattern(m.lineStyle, w);
  const pts = m.points;
  let badgeAt: Point = pts[0];

  switch (m.kind) {
    case "RECT": {
      const [[x1, y1], [x2, y2]] = pts;
      page.drawRectangle({
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
        borderColor: color,
        borderWidth: w,
        borderDashArray: dash,
      });
      badgeAt = [Math.min(x1, x2), Math.max(y1, y2)];
      break;
    }
    case "CLOUD": {
      const [[x1, y1], [x2, y2]] = pts;
      page.drawSvgPath(cloudSvg(x1, y1, x2, y2, Math.max(9, w * 5)), {
        x: 0,
        y: 0,
        borderColor: color,
        borderWidth: w,
        borderDashArray: dash,
      });
      badgeAt = [Math.min(x1, x2), Math.max(y1, y2)];
      break;
    }
    case "ARROW":
      drawArrow(page, pts[0], pts[1], color, w, dash);
      break;
    case "INK":
      page.drawSvgPath(`M ${pts.map(svgY).join(" L ")}`, {
        x: 0,
        y: 0,
        borderColor: color,
        borderWidth: w,
        borderOpacity: 0.4,
        borderLineCap: 1, // redonda
        borderDashArray: dash,
      });
      break;
    case "TEXT": {
      const size = 8;
      const lines = wrapText(font, m.comment, size, 160).slice(0, 6);
      const h = lines.length * size * 1.25 + 6;
      const [x, y] = pts[0];
      page.drawRectangle({ x: x + 10, y: y - h + 6, width: 166, height: h, color: rgb(1, 1, 1), opacity: 0.9, borderColor: color, borderWidth: 0.8 });
      lines.forEach((ln, i) => page.drawText(ln, { x: x + 13, y: y - (i + 1) * size * 1.25 + 4, size, font, color }));
      break;
    }
    case "CALLOUT": {
      const [tip, c1, c2] = calloutPoints(pts);
      const x = Math.min(c1[0], c2[0]);
      const top = Math.max(c1[1], c2[1]);
      const bw = Math.abs(c2[0] - c1[0]);
      const bh = Math.abs(c2[1] - c1[1]);
      // nearestEdgeMid trabalha com y para baixo: usa -y.
      const j = nearestEdgeMid({ x, y: -top, w: bw, h: bh }, [tip[0], -tip[1]]);
      drawArrow(page, [j[0], -j[1]], tip, color, w, dash);
      page.drawRectangle({ x, y: top - bh, width: bw, height: bh, color: rgb(1, 1, 1), opacity: 0.95, borderColor: color, borderWidth: w, borderDashArray: dash });
      const size = 9;
      const pad = 3;
      const lines = wrapText(font, m.comment, size, Math.max(10, bw - 2 * pad));
      const maxLines = Math.max(1, Math.floor((bh - 2 * pad) / (size * 1.2)));
      lines.slice(0, maxLines).forEach((ln, i) =>
        page.drawText(ln, { x: x + pad, y: top - pad - (i + 1) * size * 1.2 + size * 0.25, size, font, color }),
      );
      badgeAt = [x, top];
      break;
    }
  }
  if (m.number != null) {
    const badgeColor = m.status === "CLOSED" ? hexToRgb("#16a34a") : color;
    // Número proporcional à folha (A4 ≈ 7 pt, A1 ≈ 9 pt de raio).
    const { width, height } = page.getSize();
    drawBadge(page, bold, badgeAt, m.number, badgeColor, Math.max(7, Math.max(width, height) / 260));
  }
}

const fmtDate = (d: Date) =>
  d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Páginas A4 com a lista de pendências (ISSUES) e o resumo das indicações. */
async function appendIssueList(pdf: PDFDocument, font: PDFFont, bold: PDFFont, markups: ExportMarkup[], info: ExportInfo) {
  const issues = markups.filter((m) => isIssueColor(m.color)).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const checks = markups.filter((m) => !isIssueColor(m.color));
  const W = 595.28;
  const H = 841.89;
  const M = 40;
  const ink = rgb(0.12, 0.16, 0.22);
  const soft = rgb(0.4, 0.45, 0.52);
  const line = rgb(0.85, 0.87, 0.9);
  const cols = [
    { title: "Nº", w: 26 },
    { title: "Pág.", w: 30 },
    { title: "Situação", w: 88 },
    { title: "Comentário", w: 205 },
    { title: "Status / resposta", w: 166 },
  ];
  let page = pdf.addPage([W, H]);
  let y = H - M;
  let pageNo = 1;

  const footer = () => {
    const t = safeText(
      font,
      `${info.documentNumber} ${info.revisionName} · gerado por ${info.generatedBy} em ${fmtDate(info.generatedAt)} · DataPulse · página ${pageNo}`,
    );
    page.drawText(t, { x: M, y: 22, size: 7, font, color: soft });
  };
  const header = (first: boolean) => {
    if (first) {
      page.drawText(safeText(bold, "Lista de pendências (ISSUES)"), { x: M, y, size: 15, font: bold, color: ink });
      y -= 18;
      page.drawText(safeText(font, `${info.documentNumber} — ${info.documentName}`.slice(0, 120)), { x: M, y, size: 9, font, color: ink });
      y -= 12;
      page.drawText(safeText(font, `Revisão ${info.revisionName} · ${info.projectName}`.slice(0, 120)), { x: M, y, size: 9, font, color: ink });
      y -= 12;
      page.drawText(
        safeText(font, `Arquivo: ${info.fileName}${info.sha256 ? ` · código ${info.sha256.slice(0, 12)}` : ""}`.slice(0, 130)),
        { x: M, y, size: 8, font, color: soft },
      );
      y -= 12;
      const open = issues.filter((m) => m.status === "OPEN" || m.status === "IN_CORRECTION" || m.status === "REOPENED").length;
      const done = issues.filter((m) => m.status === "CLOSED" || m.status === "DEVIATION").length;
      const answered = issues.filter((m) => m.status === "ANSWERED" || m.status === "AWAITING_RECHECK").length;
      page.drawText(
        safeText(font, `${issues.length} pendência(s): ${open} com o projetista, ${answered} respondida(s), ${done} encerrada(s) · ${checks.length} indicação(ões) de conferência`),
        { x: M, y, size: 8.5, font: bold, color: ink },
      );
      y -= 20;
    }
    let x = M;
    for (const c of cols) {
      page.drawText(safeText(bold, c.title), { x: x + 2, y, size: 8, font: bold, color: soft });
      x += c.w;
    }
    y -= 5;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: line });
    y -= 11;
  };

  header(true);
  if (issues.length === 0) {
    page.drawText(safeText(font, "Nenhuma pendência registrada nesta revisão."), { x: M, y, size: 9, font, color: soft });
    y -= 14;
  }

  for (const m of issues) {
    const size = 8;
    const lh = size * 1.25;
    const comment = wrapText(font, `${m.comment}\n${m.authorName} · ${fmtDate(m.createdAt)}`, size, cols[3].w - 6);
    const statusText = STATUS_LABEL[m.status] + (m.repliedByName ? ` · ${m.repliedByName}${m.repliedAt ? `, ${fmtDate(m.repliedAt)}` : ""}` : "");
    const reply = wrapText(font, m.reply ? `${statusText}\n${m.reply}` : statusText, size, cols[4].w - 6);
    const situation = wrapText(font, `${COLOR_INFO[m.color].label}: ${COLOR_INFO[m.color].meaning}\n${KIND_LABEL[m.kind]}`, size - 0.5, cols[2].w - 6);
    const rows = Math.max(comment.length, reply.length, situation.length, 1);
    const h = rows * lh + 6;
    if (y - h < 40) {
      footer();
      page = pdf.addPage([W, H]);
      pageNo++;
      y = H - M;
      header(false);
    }
    const color = hexToRgb(COLOR_INFO[m.color].hex);
    let x = M;
    drawBadge(page, bold, [x + 9, y + 2], m.number ?? 0, m.status === "CLOSED" ? hexToRgb("#16a34a") : color);
    x += cols[0].w;
    page.drawText(String(m.page), { x: x + 2, y, size, font, color: ink });
    x += cols[1].w;
    situation.forEach((ln, i) => page.drawText(ln, { x: x + 2, y: y - i * lh, size: size - 0.5, font, color: i === 0 ? color : soft }));
    x += cols[2].w;
    comment.forEach((ln, i) => page.drawText(ln, { x: x + 2, y: y - i * lh, size, font, color: i === comment.length - 1 ? soft : ink }));
    x += cols[3].w;
    reply.forEach((ln, i) =>
      page.drawText(ln, { x: x + 2, y: y - i * lh, size, font: i === 0 ? bold : font, color: i === 0 && m.status === "CLOSED" ? hexToRgb("#16a34a") : ink }),
    );
    y -= h;
    page.drawLine({ start: { x: M, y: y + lh * 0.6 }, end: { x: W - M, y: y + lh * 0.6 }, thickness: 0.4, color: line });
  }
  footer();
}

/**
 * PDF original + marcações desenhadas nas folhas + lista de pendências no fim.
 * `includeList` = false gera só as folhas marcadas.
 */
export async function exportPdfWithMarkups(
  original: Uint8Array,
  markups: ExportMarkup[],
  info: ExportInfo,
  options: { includeList?: boolean } = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true, updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  // Indicações (amarelo/verde) primeiro, pendências por cima.
  const order = [...markups].sort((a, b) => Number(isIssueColor(a.color)) - Number(isIssueColor(b.color)));
  const wrapped = new Set<number>();
  for (const m of order) {
    const page = pages[m.page - 1];
    if (!page || m.points.length === 0) continue;
    if (!wrapped.has(m.page)) {
      // Isola o conteúdo original (q … Q): se o desenho deixar o sistema de
      // coordenadas alterado, as marcações ainda caem no lugar certo.
      page.translateContent(0, 0);
      wrapped.add(m.page);
    }
    drawMarkup(page, font, bold, m);
  }
  if (options.includeList !== false) await appendIssueList(pdf, font, bold, markups, info);
  pdf.setProducer("DataPulse");
  pdf.setTitle(`${info.documentNumber} ${info.revisionName} — com marcações`);
  return pdf.save();
}
