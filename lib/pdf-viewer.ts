/**
 * Contas do visualizador de PDF (puras, testadas em test/pdf-viewer.test.mjs).
 *
 * Convenção: `zoom` é a escala em pixels CSS por ponto do PDF (1 pt = 1/72").
 * 100% na tela = tamanho real = PDF_TO_CSS (96/72), igual ao leitor do Firefox.
 */

export const PDF_TO_CSS = 96 / 72;
export const MIN_ZOOM = 0.05 * PDF_TO_CSS;
export const MAX_ZOOM = 16 * PDF_TO_CSS;
/** Limite de pixels de um canvas (Safari/iOS recusa acima de ~16,7 Mpx). */
export const MAX_CANVAS_PIXELS = 16_777_216;
/** Passos dos botões +/− (multiplicador). */
export const ZOOM_STEP = 1.25;

export interface Size {
  width: number;
  height: number;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return PDF_TO_CSS;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Zoom para a largura da página (em pontos) caber na área visível (px CSS). */
export function fitWidthZoom(page: Size, area: Size, margin = 16): number {
  return clampZoom(Math.max(1, area.width - 2 * margin) / page.width);
}

/** Zoom para a página inteira caber na área visível. */
export function fitPageZoom(page: Size, area: Size, margin = 16): number {
  return clampZoom(
    Math.min(Math.max(1, area.width - 2 * margin) / page.width, Math.max(1, area.height - 2 * margin) / page.height),
  );
}

/** Percentual exibido ao usuário (100% = tamanho real). */
export function zoomPercent(zoom: number): number {
  return Math.round((zoom / PDF_TO_CSS) * 100);
}

export function stepZoom(zoom: number, direction: 1 | -1): number {
  return clampZoom(direction > 0 ? zoom * ZOOM_STEP : zoom / ZOOM_STEP);
}

/**
 * Escala de renderização do canvas da página inteira: zoom × densidade da
 * tela, limitada para o canvas não passar de MAX_CANVAS_PIXELS. Quando o
 * limite corta, `capped` avisa que o detalhe precisa de um segundo canvas
 * (só da área visível) para ficar nítido.
 */
export function baseRenderScale(
  page: Size,
  zoom: number,
  dpr: number,
  maxPixels = MAX_CANVAS_PIXELS,
): { scale: number; capped: boolean } {
  const wanted = zoom * Math.max(1, dpr);
  const pixels = page.width * page.height * wanted * wanted;
  if (pixels <= maxPixels) return { scale: wanted, capped: false };
  return { scale: Math.sqrt(maxPixels / (page.width * page.height)), capped: true };
}

/**
 * Ponto do PDF (em pontos, relativo ao canto da página) que está sob o
 * cursor. `point` é a posição do cursor dentro da área visível.
 */
export function pdfPointAt(
  scroll: { left: number; top: number },
  point: { x: number; y: number },
  pageOffset: { left: number; top: number },
  zoom: number,
): { x: number; y: number } {
  return {
    x: (scroll.left + point.x - pageOffset.left) / zoom,
    y: (scroll.top + point.y - pageOffset.top) / zoom,
  };
}

/**
 * Rolagem que coloca o ponto do PDF de volta sob o cursor depois de trocar o
 * zoom (zoom "ancorado" no cursor, como nos leitores de desenho).
 */
export function scrollToKeep(
  pdfPoint: { x: number; y: number },
  point: { x: number; y: number },
  pageOffset: { left: number; top: number },
  zoom: number,
): { left: number; top: number } {
  return {
    left: Math.max(0, pageOffset.left + pdfPoint.x * zoom - point.x),
    top: Math.max(0, pageOffset.top + pdfPoint.y * zoom - point.y),
  };
}

/** Deslocamento da página dentro da área rolável: centralizada quando menor. */
export function pageOffsetIn(pageCss: Size, area: Size, pad = 16): { left: number; top: number } {
  return {
    left: Math.max(pad, (area.width - pageCss.width) / 2),
    top: Math.max(pad, (area.height - pageCss.height) / 2),
  };
}

/**
 * Retângulo visível da página, em px CSS relativos ao canto da página,
 * cortado pelos limites dela. Base do canvas de detalhe. Null se a página
 * não está visível.
 */
export function visibleRect(
  pageOffset: { left: number; top: number },
  pageSize: Size,
  scroll: { left: number; top: number },
  area: Size,
): { x: number; y: number; width: number; height: number } | null {
  const x0 = Math.max(0, scroll.left - pageOffset.left);
  const y0 = Math.max(0, scroll.top - pageOffset.top);
  const x1 = Math.min(pageSize.width, scroll.left + area.width - pageOffset.left);
  const y1 = Math.min(pageSize.height, scroll.top + area.height - pageOffset.top);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: Math.floor(x0), y: Math.floor(y0), width: Math.ceil(x1 - x0), height: Math.ceil(y1 - y0) };
}

/** Página válida (1..total) a partir do que foi digitado. */
export function clampPage(value: number, total: number): number {
  if (!Number.isFinite(value) || total < 1) return 1;
  return Math.min(total, Math.max(1, Math.round(value)));
}

/** Nome do formato da folha (ISO A0–A4) a partir do tamanho em pontos, com tolerância. */
export function sheetFormat(page: Size, tolerancePt = 12): string | null {
  const mm = (pt: number) => (pt * 25.4) / 72;
  const a = Math.max(mm(page.width), mm(page.height));
  const b = Math.min(mm(page.width), mm(page.height));
  const tol = (tolerancePt * 25.4) / 72;
  const formats: [string, number, number][] = [
    ["A0", 1189, 841],
    ["A1", 841, 594],
    ["A2", 594, 420],
    ["A3", 420, 297],
    ["A4", 297, 210],
  ];
  for (const [name, long, short] of formats) {
    if (Math.abs(a - long) <= tol && Math.abs(b - short) <= tol) return name;
  }
  return null;
}
