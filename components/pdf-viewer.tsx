"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  Hand,
  Highlighter,
  Square,
  Type,
  Maximize,
  Maximize2,
  Minimize2,
  MessageSquareText,
  MoveHorizontal,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import {
  FormatPanel,
  MarkupOverlay,
  MarkupPanel,
  draftNeedsText,
  patchMarkup,
  saveQuickMark,
  type Draft,
  type MarkupConfig,
  type MarkupItem,
  type MarkupStyle,
} from "@/components/pdf-markups";
import { useRouter } from "next/navigation";
import { KIND_LABEL, defaultStroke, type MarkupKind, type MarkupLineStyle, type MarkupColor } from "@/lib/markups";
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
const TOOLS: { kind: MarkupKind; label: string; icon: React.ReactNode }[] = [
  { kind: "CLOUD", label: "Nuvem", icon: <Cloud size={15} /> },
  { kind: "RECT", label: "Retângulo", icon: <Square size={14} /> },
  { kind: "ARROW", label: "Seta", icon: <ArrowUpRight size={15} /> },
  { kind: "TEXT", label: "Texto", icon: <Type size={15} /> },
  { kind: "CALLOUT", label: "Texto com seta", icon: <MessageSquareText size={15} /> },
  { kind: "INK", label: "Caneta", icon: <Highlighter size={15} /> },
];

export function PdfViewer({
  url,
  downloadUrl,
  fileName,
  markup,
  exportUrl,
}: {
  url: string;
  downloadUrl: string;
  fileName: string;
  /** Marcações (só para o PDF da emissão de uma revisão). */
  markup?: MarkupConfig;
  /** Download com as marcações desenhadas (+ lista de pendências). */
  exportUrl?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // Tela cheia: usa a API do navegador (o visualizador ocupa o monitor todo);
  // onde ela não existe (ex.: iPhone), cobre a janela com position: fixed.
  const [full, setFull] = useState<false | "native" | "window">(false);
  const baseCanvas = useRef<HTMLCanvasElement>(null);
  const detailCanvas = useRef<HTMLCanvasElement>(null);
  const baseTask = useRef<RenderTask | null>(null);
  const detailTask = useRef<RenderTask | null>(null);
  const anchor = useRef<Anchor | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; middle?: boolean } | null>(null);
  // Mão pelo botão do meio (rodinha pressionada): move a folha com qualquer ferramenta ativa.
  const [panning, setPanning] = useState(false);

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
  const [tool, setTool] = useState<MarkupKind | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const focusOn = useRef<MarkupItem | null>(null);
  const router = useRouter();
  const [checkError, setCheckError] = useState<string | null>(null);
  // Formato do próximo desenho (painel da esquerda).
  const [color, setColor] = useState<MarkupColor>("RED");
  const [shapeWidth, setShapeWidth] = useState<number>(2);
  const [inkWidth, setInkWidth] = useState<number>(8);
  const [lineStyle, setLineStyle] = useState<MarkupLineStyle>("SOLID");
  const newStyle: MarkupStyle = { color, strokeWidth: tool === "INK" ? inkWidth : shapeWidth, lineStyle };
  const selectedItem = markup?.items.find((m) => m.id === selectedId) ?? null;
  const editSelected = !tool && selectedItem?.canEdit ? selectedItem : null;

  const applyNewStyle = (p: Partial<MarkupStyle>) => {
    if (p.color) setColor(p.color);
    if (p.lineStyle) setLineStyle(p.lineStyle);
    if (p.strokeWidth) (tool === "INK" ? setInkWidth : setShapeWidth)(p.strokeWidth);
  };
  const applySelectedStyle = (p: Partial<MarkupStyle>) => {
    if (!editSelected) return;
    void patchMarkup(editSelected.id, p).then((err) => {
      setCheckError(err);
      if (!err) router.refresh();
    });
  };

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
    if (e.key === "Escape" && (draft || tool || selectedId)) {
      if (draft) setDraft(null);
      else if (tool) setTool(null);
      else setSelectedId(null);
      e.preventDefault();
      return;
    }
    if (e.key === "+" || e.key === "=") changeZoom(stepZoom(zoom, 1));
    else if (e.key === "-") changeZoom(stepZoom(zoom, -1));
    else if (e.key === "0") setFit("page");
    else if (e.key === "PageDown" || (e.key === "ArrowRight" && e.altKey)) go(pageNum + 1);
    else if (e.key === "PageUp" || (e.key === "ArrowLeft" && e.altKey)) go(pageNum - 1);
    else return;
    e.preventDefault();
  }

  const viewport = page ? page.getViewport({ scale: zoom, rotation: (page.rotate + rotation) % 360 }) : null;

  // Levar a folha até a marcação escolhida na lista (depois de trocar de página).
  useEffect(() => {
    const m = focusOn.current;
    const el = scroller.current;
    if (!m || !el || !page || m.page !== pageNum) return;
    focusOn.current = null;
    scrollToMarkup(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageNum, zoom]);

  const scrollToMarkup = (m: MarkupItem) => {
    const el = scroller.current;
    if (!el || !page) return;
    const vp = page.getViewport({ scale: zoom, rotation: (page.rotate + rotation) % 360 });
    const [x, y] = vp.convertToViewportPoint(m.points[0][0], m.points[0][1]);
    el.scrollTo({ left: offset.left + x - el.clientWidth / 2, top: offset.top + y - el.clientHeight / 2, behavior: "smooth" });
  };

  const selectFromList = (m: MarkupItem) => {
    setSelectedId(m.id);
    if (m.page !== pageNum) {
      // Troca a página; o efeito acima rola até a marcação quando ela carregar.
      focusOn.current = m;
      setPageNum(m.page);
    } else {
      scrollToMarkup(m);
    }
  };

  const format = pageSize ? sheetFormat(pageSize) : null;
  const btn =
    "inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] text-ink-body hover:bg-canvas disabled:opacity-40";

  useEffect(() => {
    const onChange = () => setFull((f) => (document.fullscreenElement === root.current ? "native" : f === "native" ? false : f));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (full !== "window") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Esc sai da tela cheia simulada quando não há desenho, ferramenta ou seleção a desfazer.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [full]);

  const toggleFull = useCallback(async () => {
    if (full === "native") return void (await document.exitFullscreen().catch(() => {}));
    if (full === "window") return setFull(false);
    const el = root.current;
    if (el?.requestFullscreen && document.fullscreenEnabled) {
      try {
        await el.requestFullscreen({ navigationUI: "hide" });
        return;
      } catch {
        /* cai para a janela inteira */
      }
    }
    setFull("window");
  }, [full]);

  // Alturas: fora da tela cheia, a página tem cabeçalho; dentro, só a barra.
  const paneH = full ? "lg:h-[calc(100dvh-2.75rem)]" : "lg:h-[calc(100vh-13rem)]";
  const scrollH = full ? "h-[calc(100dvh-2.75rem)]" : "h-[calc(100vh-13rem)]";

  return (
    <div
      ref={root}
      className={clsx(
        "flex flex-col overflow-hidden bg-surface",
        full ? "h-dvh w-full" : "rounded-lg border border-line",
        full === "window" && "fixed inset-0 z-50",
      )}
    >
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

        {markup?.canCreate ? (
          <>
            <span className="mx-1 h-5 w-px bg-line" />
            <button
              type="button"
              className={`${btn} ${tool === null ? "bg-canvas text-ink" : ""}`}
              onClick={() => setTool(null)}
              aria-pressed={tool === null}
              title="Mover a folha"
            >
              <Hand size={15} />
            </button>
            {TOOLS.map((t) => (
              <button
                key={t.kind}
                type="button"
                className={`${btn} ${tool === t.kind ? "bg-canvas font-medium text-ink ring-1 ring-line" : ""}`}
                onClick={() => setTool(tool === t.kind ? null : t.kind)}
                aria-pressed={tool === t.kind}
                title={
                  t.kind === "INK"
                    ? "Caneta (marca-texto translúcido) — passe sobre a área"
                    : t.kind === "CALLOUT"
                      ? "Texto com seta — clique no ponto a indicar e arraste até onde quer a caixa de texto"
                      : `${t.label} — desenhe na folha (Esc cancela)`
                }
              >
                {t.icon} <span className="hidden xl:inline">{t.label}</span>
              </button>
            ))}
          </>
        ) : null}

        <span className="ml-auto flex items-center gap-2 text-xs text-ink-faint">
          {format ? <span>Folha {format}</span> : null}
          {exportUrl ? (
            <details className="relative">
              <summary className={`${btn} list-none`} title="Baixar o PDF">
                <Download size={15} /> <span className="hidden sm:inline">Baixar</span>
              </summary>
              <div className="absolute right-0 z-20 mt-1 w-72 rounded-md border border-line bg-surface p-1 text-[13px] shadow-lg">
                <a href={`${exportUrl}`} className="block rounded px-3 py-2 text-ink hover:bg-canvas">
                  <span className="font-medium">Com marcações e lista de pendências</span>
                  <span className="block text-xs text-ink-faint">Folhas marcadas + lista de ISSUES no final</span>
                </a>
                <a href={`${exportUrl}?lista=0`} className="block rounded px-3 py-2 text-ink hover:bg-canvas">
                  <span className="font-medium">Só as folhas com marcações</span>
                  <span className="block text-xs text-ink-faint">Sem a lista de pendências</span>
                </a>
                <a href={`${exportUrl}?cliente=1`} className="block rounded px-3 py-2 text-ink hover:bg-canvas">
                  <span className="font-medium">Versão do cliente</span>
                  <span className="block text-xs text-ink-faint">Só as marcações do cliente; autorrevisão e verificação ficam de fora</span>
                </a>
                <a href={downloadUrl} className="block rounded px-3 py-2 text-ink hover:bg-canvas">
                  <span className="font-medium">Original, sem marcações</span>
                  <span className="block text-xs text-ink-faint">{fileName}</span>
                </a>
              </div>
            </details>
          ) : (
            <a href={downloadUrl} className={btn} title={`Baixar ${fileName}`}>
              <Download size={15} /> <span className="hidden sm:inline">Baixar</span>
            </a>
          )}
          <button
            type="button"
            onClick={toggleFull}
            className={btn}
            title={full ? "Sair da tela cheia (Esc)" : "Tela cheia: o visualizador ocupa a tela toda"}
            aria-pressed={!!full}
          >
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            <span className="hidden sm:inline">{full ? "Sair da tela cheia" : "Tela cheia"}</span>
          </button>
        </span>
      </div>

      <div className="flex flex-col lg:flex-row">
      {markup && (tool && markup.canCreate || editSelected) ? (
        <aside className={clsx("border-b border-line lg:min-h-[420px] lg:w-52 lg:shrink-0 lg:border-b-0 lg:border-r", paneH)}>
          {editSelected ? (
            <FormatPanel
              heading={`${editSelected.number != null ? `Marcação ${editSelected.number}` : "Indicação"} · ${KIND_LABEL[editSelected.kind]}`}
              kind={editSelected.kind}
              value={{
                color: editSelected.color,
                strokeWidth: editSelected.strokeWidth ?? defaultStroke(editSelected.kind),
                lineStyle: editSelected.lineStyle,
              }}
              lockCategory
              onChange={applySelectedStyle}
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <FormatPanel
              heading={`Formatação · ${KIND_LABEL[tool!]}`}
              kind={tool!}
              value={newStyle}
              lockCategory={false}
              onChange={applyNewStyle}
            />
          )}
        </aside>
      ) : null}
      <div
        ref={scroller}
        tabIndex={0}
        onKeyDown={onKey}
        onScroll={() => capped && setDetailTick((t) => t + 1)}
        onMouseDownCapture={(e) => {
          // Sem a rolagem automática do navegador no botão do meio: aqui ele é a mão.
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => e.button === 1 && e.preventDefault()}
        onPointerDownCapture={(e) => {
          if (e.pointerType !== "mouse" || e.button !== 1) return;
          // Antes do desenho/seleção das marcações: o botão do meio sempre arrasta a folha.
          e.preventDefault();
          e.stopPropagation();
          const el = scroller.current!;
          drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, middle: true };
          el.setPointerCapture(e.pointerId);
          setPanning(true);
        }}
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
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          setPanning(false);
          // Clique sem arrastar na área vazia: tira a seleção.
          if (d && !d.middle && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) setSelectedId(null);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setPanning(false);
        }}
        className={clsx(
          "relative min-h-[420px] flex-1 cursor-grab select-none overflow-auto bg-sunken outline-none active:cursor-grabbing",
          panning && "cursor-grabbing! [&_*]:cursor-grabbing!",
          scrollH,
        )}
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
              {markup && viewport ? (
                <MarkupOverlay
                  viewport={viewport}
                  page={pageNum}
                  items={markup.items}
                  tool={markup.canCreate ? tool : null}
                  style={newStyle}
                  onGeometryCommit={(id, points) => {
                    void patchMarkup(id, { points }).then((err) => {
                      setCheckError(err);
                      router.refresh();
                    });
                  }}
                  draft={draft}
                  selectedId={selectedId}
                  onDraftChange={setDraft}
                  onDraftDone={(d) => {
                    if (draftNeedsText(d)) return setDraft(d);
                    // Indicação (amarelo/verde) sem texto: salva na hora; fica tracejada até confirmar.
                    setDraft(d);
                    void saveQuickMark(markup.revisionId, d).then((err) => {
                      setCheckError(err);
                      setDraft(null);
                      if (!err) router.refresh();
                    });
                  }}
                  onSelect={(id) => {
                    setSelectedId(id);
                    document.getElementById(`markup-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                  }}
                />
              ) : null}
            </div>
          </div>
        ) : null}
        {loading && !error ? (
          <p className="pointer-events-none absolute right-3 top-3 rounded bg-surface/90 px-2 py-1 text-xs text-ink-soft shadow">
            Carregando…
          </p>
        ) : null}
      </div>
      {markup ? (
        <aside className={clsx("max-h-96 border-t border-line lg:max-h-none lg:min-h-[420px] lg:w-80 lg:shrink-0 lg:border-l lg:border-t-0", paneH)}>
          <MarkupPanel
            error={checkError}
            config={markup}
            draft={draft}
            selectedId={selectedId}
            onCancelDraft={() => setDraft(null)}
            onSaved={() => setDraft(null)}
            onSelect={selectFromList}
          />
        </aside>
      ) : null}
      </div>
    </div>
  );
}
