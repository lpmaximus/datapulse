"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize,
  MoveHorizontal,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import {
  baseRenderScale,
  clampPage,
  clampZoom,
  fitPageZoom,
  fitWidthZoom,
  pageOffsetIn,
  pdfPointAt,
  scrollToKeep,
  sheetFormat,
  stepZoom,
  visibleRect,
  zoomPercent,
  type Size,
} from "@/lib/pdf-viewer";

type Fit = "width" | "page" | null;
type Anchor = { pdf: { x: number; y: number }; point: { x: number; y: number } };

const PAD = 16;

/**
 * Visualizador de PDF somente leitura (Etapa 3, fase F1).
 *
 * Mostra uma página por vez. O canvas da página inteira é limitado em pixels
 * (folhas A1/A0 em zoom alto estourariam a memória); quando o limite corta, um
 * segundo canvas redesenha só a área visível na resolução cheia, depois que a
 * rolagem para. Arraste com o mouse move a folha; Ctrl + roda (ou pinça no
 * trackpad) dá zoom ancorado no cursor.
 */
export function PdfViewer({ url, downloadUrl, fileName }: { url: string; downloadUrl: string; fileName: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const baseCanvas = useRef<HTMLCanvasElement>(null);
  const detailCanvas = useRef<HTMLCanvasElement>(null);
  const baseTask = useRef<RenderTask | null>(null);
  const detailTask = useRef<RenderTask | null>(null);
  const anchor = useRef<Anchor | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState<Fit>("page");
  const [rotation, setRotation] = useState(0);
  const [area, setArea] = useState<Size>({ width: 0, height: 0 });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailTick, setDetailTick] = useState(0);
  const [capped, setCapped] = useState(false);

  // Tamanho da página em pontos, já com a rotação aplicada.
  const pageSize: Size | null = page
    ? (() => {
        const v = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
        return { width: v.width, height: v.height };
      })()
    : null;
  const pageCss: Size | null = pageSize ? { width: pageSize.width * zoom, height: pageSize.height * zoom } : null;
  const offset = pageCss ? pageOffsetIn(pageCss, area, PAD) : { left: PAD, top: PAD };

  // 1. Documento.
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const task = pdfjs.getDocument({ url, disableRange: true });
        destroy = () => void task.destroy();
        const loaded = await task.promise;
        if (cancelled) return;
        setDoc(loaded);
      } catch (e) {
        if (!cancelled) {
          setError(
            e && typeof e === "object" && "name" in e && e.name === "InvalidPDFException"
              ? "O arquivo não é um PDF válido."
              : "Não foi possível abrir o PDF. Tente baixar o arquivo.",
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [url]);

  // 2. Página atual.
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    setLoading(true);
    doc.getPage(pageNum).then(
      (p) => {
        if (!cancelled) setPage(p);
      },
      () => {
        if (!cancelled) setError("Não foi possível ler esta página.");
      },
    );
    setPageInput(String(pageNum));
    return () => {
      cancelled = true;
    };
  }, [doc, pageNum]);

  // 3. Tamanho da área visível.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setArea({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 4. Ajuste automático (largura ou página inteira).
  useEffect(() => {
    if (!pageSize || !fit || area.width === 0) return;
    setZoom(fit === "width" ? fitWidthZoom(pageSize, area, PAD) : fitPageZoom(pageSize, area, PAD));
    // pageSize muda junto com page/rotation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, area.width, area.height, page, rotation]);

  // 5. Zoom ancorado: depois de o layout crescer, devolve o ponto ao cursor.
  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    const s = scrollToKeep(a.pdf, a.point, offset, zoom);
    el.scrollLeft = s.left;
    el.scrollTop = s.top;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  // 6. Canvas da página inteira (com espera curta, para não redesenhar a cada passo do zoom).
  useEffect(() => {
    const canvas = baseCanvas.current;
    if (!page || !canvas || !pageSize) return;
    const dpr = window.devicePixelRatio || 1;
    const { scale, capped: isCapped } = baseRenderScale(pageSize, zoom, dpr);
    const timer = window.setTimeout(async () => {
      baseTask.current?.cancel();
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
      const off = document.createElement("canvas");
      off.width = Math.floor(viewport.width);
      off.height = Math.floor(viewport.height);
      const task = page.render({ canvas: off, viewport });
      baseTask.current = task;
      try {
        await task.promise;
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext("2d")?.drawImage(off, 0, 0);
        setCapped(isCapped);
        setDetailTick((t) => t + 1);
        setLoading(false);
      } catch {
        /* cancelado por um novo desenho */
      }
    }, 80);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, zoom, rotation]);

  // 7. Canvas de detalhe: só a área visível, na resolução cheia, quando o canvas base foi limitado.
  useEffect(() => {
    const canvas = detailCanvas.current;
    const el = scroller.current;
    if (!canvas || !el) return;
    canvas.style.display = "none";
    if (!capped || !page || !pageCss) return;
    const timer = window.setTimeout(async () => {
      const rect = visibleRect(offset, pageCss, { left: el.scrollLeft, top: el.scrollTop }, area);
      if (!rect) return;
      const dpr = window.devicePixelRatio || 1;
      detailTask.current?.cancel();
      const viewport = page.getViewport({ scale: zoom * dpr, rotation: (page.rotate + rotation) % 360 });
      const off = document.createElement("canvas");
      off.width = Math.ceil(rect.width * dpr);
      off.height = Math.ceil(rect.height * dpr);
      const task = page.render({
        canvas: off,
        viewport,
        transform: [1, 0, 0, 1, -rect.x * dpr, -rect.y * dpr],
      });
      detailTask.current = task;
      try {
        await task.promise;
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext("2d")?.drawImage(off, 0, 0);
        Object.assign(canvas.style, {
          display: "block",
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        });
      } catch {
        /* cancelado */
      }
    }, 150);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailTick, capped]);

  const changeZoom = useCallback(
    (next: number, point?: { x: number; y: number }) => {
      const el = scroller.current;
      if (!el) return;
      const p = point ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
      const z = clampZoom(next);
      if (z === zoom) return;
      anchor.current = { pdf: pdfPointAt({ left: el.scrollLeft, top: el.scrollTop }, p, offset, zoom), point: p };
      setFit(null);
      setZoom(z);
    },
    [zoom, offset],
  );

  // Ctrl + roda / pinça: listener não passivo para impedir o zoom da página.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0025);
      changeZoom(zoom * factor, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [changeZoom, zoom]);

  const total = doc?.numPages ?? 0;
  const go = (n: number) => setPageNum(clampPage(n, total));

  function onKey(e: React.KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "+" || e.key === "=") changeZoom(stepZoom(zoom, 1));
    else if (e.key === "-") changeZoom(stepZoom(zoom, -1));
    else if (e.key === "0") setFit("page");
    else if (e.key === "PageDown" || (e.key === "ArrowRight" && e.altKey)) go(pageNum + 1);
    else if (e.key === "PageUp" || (e.key === "ArrowLeft" && e.altKey)) go(pageNum - 1);
    else return;
    e.preventDefault();
  }

  const format = pageSize ? sheetFormat(pageSize) : null;
  const btn =
    "inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] text-ink-body hover:bg-canvas disabled:opacity-40";

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5" role="toolbar" aria-label="Controles do PDF">
        <button type="button" className={btn} onClick={() => go(pageNum - 1)} disabled={pageNum <= 1} title="Página anterior (PageUp)">
          <ChevronLeft size={16} />
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(Number(pageInput));
          }}
          className="flex items-center gap-1 text-[13px] text-ink-soft"
        >
          <input
            aria-label="Página"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => go(Number(pageInput))}
            className="h-7 w-11 rounded border border-line px-1 text-center tabular-nums text-ink"
            inputMode="numeric"
          />
          <span>de {total || "—"}</span>
        </form>
        <button type="button" className={btn} onClick={() => go(pageNum + 1)} disabled={pageNum >= total} title="Próxima página (PageDown)">
          <ChevronRight size={16} />
        </button>

        <span className="mx-1 h-5 w-px bg-line" />

        <button type="button" className={btn} onClick={() => changeZoom(stepZoom(zoom, -1))} title="Diminuir (−)">
          <ZoomOut size={16} />
        </button>
        <span className="w-12 text-center text-[13px] tabular-nums text-ink">{zoomPercent(zoom)}%</span>
        <button type="button" className={btn} onClick={() => changeZoom(stepZoom(zoom, 1))} title="Aumentar (+)">
          <ZoomIn size={16} />
        </button>
        <button type="button" className={btn} onClick={() => setFit("width")} aria-pressed={fit === "width"} title="Ajustar à largura">
          <MoveHorizontal size={16} /> <span className="hidden sm:inline">Largura</span>
        </button>
        <button type="button" className={btn} onClick={() => setFit("page")} aria-pressed={fit === "page"} title="Página inteira (0)">
          <Maximize size={15} /> <span className="hidden sm:inline">Página</span>
        </button>
        <button type="button" className={btn} onClick={() => setRotation((r) => (r + 90) % 360)} title="Girar 90°">
          <RotateCw size={15} />
        </button>

        <span className="ml-auto flex items-center gap-2 text-xs text-ink-faint">
          {format ? <span>Folha {format}</span> : null}
          <a href={downloadUrl} className={btn} title={`Baixar ${fileName}`}>
            <Download size={15} /> <span className="hidden sm:inline">Baixar</span>
          </a>
        </span>
      </div>

      <div
        ref={scroller}
        tabIndex={0}
        onKeyDown={onKey}
        onScroll={() => capped && setDetailTick((t) => t + 1)}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" || e.button !== 0) return;
          const el = scroller.current!;
          // Clique na barra de rolagem: deixa o navegador cuidar.
          const r = el.getBoundingClientRect();
          if (e.clientX - r.left >= el.clientWidth || e.clientY - r.top >= el.clientHeight) return;
          drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
          el.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const el = scroller.current!;
          el.scrollLeft = d.left - (e.clientX - d.x);
          el.scrollTop = d.top - (e.clientY - d.y);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        className="relative h-[calc(100vh-13rem)] min-h-[420px] cursor-grab select-none overflow-auto bg-sunken outline-none active:cursor-grabbing"
        aria-label={`Visualização de ${fileName}`}
      >
        {error ? (
          <p className="m-6 rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">
            {error}{" "}
            <a href={downloadUrl} className="underline">
              Baixar o arquivo
            </a>
          </p>
        ) : null}
        {pageCss ? (
          <div
            style={{
              width: Math.max(area.width, pageCss.width + 2 * PAD),
              height: Math.max(area.height, pageCss.height + 2 * PAD),
              position: "relative",
            }}
          >
            <div
              className="absolute bg-white shadow-md"
              style={{ left: offset.left, top: offset.top, width: pageCss.width, height: pageCss.height }}
            >
              <canvas ref={baseCanvas} className="absolute inset-0 h-full w-full" />
              <canvas ref={detailCanvas} className="absolute" style={{ display: "none" }} />
            </div>
          </div>
        ) : null}
        {loading && !error ? (
          <p className="pointer-events-none absolute right-3 top-3 rounded bg-surface/90 px-2 py-1 text-xs text-ink-soft shadow">
            Carregando…
          </p>
        ) : null}
      </div>
    </div>
  );
}
