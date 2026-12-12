"""
M0 — prova de extração (Etapa 2 do plano do beta).

Para cada PDF de uma pasta, e para cada página:
  - formato da folha (A0–A4, ou "fora do padrão") e orientação;
  - classe da página: vetorial, escaneada, escaneada com OCR, mista ou vazia;
  - texto com coordenadas (palavras, em pontos, origem no canto superior esquerdo);
  - candidatos de carimbo: o texto do canto inferior direito.

A chave de cada arquivo é o SHA-256 dos bytes — a mesma do DataPulse
(ProjectFile.sha256), então a extração é feita uma vez por versão.

Sem OCR e sem visão computacional: página escaneada é marcada como "não
verificável" na v0. Falha de leitura vira registro de erro, nunca não
conformidade.

Uso:
    python -m extrator.m0 PASTA_DOS_PDFS --saida PASTA_DE_SAIDA

Saída: um JSON por PDF (nome = sha256.json), paginas.csv (uma linha por
página) e resumo.md (frações por classe, por formato e por tipo de documento).
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field
from pathlib import Path

import pdfplumber

VERSION = "m0-1"
PT_TO_MM = 25.4 / 72

# (nome, lado maior, lado menor) em mm — ISO 216.
ISO_FORMATS = [("A0", 1189, 841), ("A1", 841, 594), ("A2", 594, 420), ("A3", 420, 297), ("A4", 297, 210)]
FORMAT_TOLERANCE_MM = 5.0

# Limiares da classificação (calibrar com o lote real).
SCAN_IMAGE_COVERAGE = 0.85   # imagem cobre quase a página inteira
MIXED_IMAGE_COVERAGE = 0.30  # imagem relevante convivendo com vetor
MIN_VECTOR_OBJECTS = 20      # linhas + retângulos + curvas
MIN_CHARS = 20

# Região do carimbo: canto inferior direito (fração da largura e da altura).
TITLE_BLOCK_W = 0.40
TITLE_BLOCK_H = 0.30


@dataclass
class Word:
    text: str
    x0: float
    top: float
    x1: float
    bottom: float


@dataclass
class PageResult:
    number: int
    width_pt: float
    height_pt: float
    format: str
    orientation: str
    rotation: int
    page_class: str
    verifiable: bool
    chars: int
    vector_objects: int
    image_count: int
    image_coverage: float
    words: list[Word] = field(default_factory=list)
    title_block_text: str = ""
    error: str | None = None


@dataclass
class FileResult:
    path: str
    file_name: str
    sha256: str
    size_bytes: int
    doc_type: str
    revision: str | None
    pages: list[PageResult] = field(default_factory=list)
    error: str | None = None
    extractor: str = VERSION


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sheet_format(width_pt: float, height_pt: float, tol_mm: float = FORMAT_TOLERANCE_MM) -> str:
    a = max(width_pt, height_pt) * PT_TO_MM
    b = min(width_pt, height_pt) * PT_TO_MM
    for name, long_mm, short_mm in ISO_FORMATS:
        if abs(a - long_mm) <= tol_mm and abs(b - short_mm) <= tol_mm:
            return name
    return "fora do padrão"


def orientation(width_pt: float, height_pt: float) -> str:
    return "paisagem" if width_pt > height_pt else "retrato"


def classify(chars: int, vector_objects: int, image_coverage: float) -> str:
    """Classe da página a partir das contagens (função pura, testada)."""
    if image_coverage >= SCAN_IMAGE_COVERAGE and vector_objects < MIN_VECTOR_OBJECTS:
        # Texto por cima de uma imagem de página inteira = OCR (texto invisível).
        return "escaneada com OCR" if chars >= MIN_CHARS else "escaneada"
    has_vector = vector_objects >= MIN_VECTOR_OBJECTS or chars >= MIN_CHARS
    if has_vector and image_coverage >= MIXED_IMAGE_COVERAGE:
        return "mista"
    if has_vector:
        return "vetorial"
    if image_coverage > 0:
        return "escaneada"
    return "vazia"


def is_verifiable(page_class: str) -> bool:
    """Na v0 só página vetorial (ou mista, na parte vetorial) é verificável."""
    return page_class in ("vetorial", "mista")


def _image_coverage(page) -> float:
    area = float(page.width * page.height) or 1.0
    covered = 0.0
    for im in page.images:
        x0 = max(0.0, float(im["x0"]))
        x1 = min(float(page.width), float(im["x1"]))
        top = max(0.0, float(im["top"]))
        bottom = min(float(page.height), float(im["bottom"]))
        if x1 > x0 and bottom > top:
            covered += (x1 - x0) * (bottom - top)
    return min(1.0, covered / area)


DOC_TYPE_PATTERN = re.compile(r"^([A-Za-z]{2,4})-")
REVISION_PATTERN = re.compile(r"[_\- ]R(?:EV)?[_\-. ]?([0-9A-Z]{1,3})(?=[_\-. ]|$)", re.IGNORECASE)


def doc_type_of(file_name: str) -> str:
    """Tipo do documento pelo prefixo do nome (DE-, MC-, LM-...). Convenção a confirmar no lote."""
    m = DOC_TYPE_PATTERN.match(file_name)
    return m.group(1).upper() if m else "sem tipo"


def revision_of(file_name: str) -> str | None:
    stem = Path(file_name).stem
    m = REVISION_PATTERN.search(stem)
    return m.group(1).upper() if m else None


def extract_page(page, number: int) -> PageResult:
    width, height = float(page.width), float(page.height)
    chars = len(page.chars)
    vector_objects = len(page.lines) + len(page.rects) + len(page.curves)
    coverage = _image_coverage(page)
    page_class = classify(chars, vector_objects, coverage)
    words = [
        Word(w["text"], round(float(w["x0"]), 2), round(float(w["top"]), 2), round(float(w["x1"]), 2), round(float(w["bottom"]), 2))
        for w in page.extract_words(keep_blank_chars=False, use_text_flow=False)
    ]
    bx, by = width * (1 - TITLE_BLOCK_W), height * (1 - TITLE_BLOCK_H)
    tb_words = sorted((w for w in words if w.x0 >= bx and w.top >= by), key=lambda w: (round(w.top / 3), w.x0))
    return PageResult(
        number=number,
        width_pt=round(width, 2),
        height_pt=round(height, 2),
        format=sheet_format(width, height),
        orientation=orientation(width, height),
        rotation=int(page.rotation or 0),
        page_class=page_class,
        verifiable=is_verifiable(page_class),
        chars=chars,
        vector_objects=vector_objects,
        image_count=len(page.images),
        image_coverage=round(coverage, 3),
        words=words,
        title_block_text=" ".join(w.text for w in tb_words),
    )


def extract_file(path: Path) -> FileResult:
    result = FileResult(
        path=str(path),
        file_name=path.name,
        sha256=sha256_of(path),
        size_bytes=path.stat().st_size,
        doc_type=doc_type_of(path.name),
        revision=revision_of(path.name),
    )
    try:
        with pdfplumber.open(path) as pdf:
            for i, page in enumerate(pdf.pages, start=1):
                try:
                    result.pages.append(extract_page(page, i))
                except Exception as e:  # página ilegível não derruba o arquivo
                    result.pages.append(
                        PageResult(i, 0, 0, "?", "?", 0, "erro de leitura", False, 0, 0, 0, 0.0, error=str(e)[:300])
                    )
                finally:
                    page.flush_cache()
    except Exception as e:
        result.error = f"{type(e).__name__}: {str(e)[:300]}"
    return result


def summarize(results: list[FileResult]) -> str:
    pages = [p for r in results for p in r.pages]
    total = len(pages)
    lines = [f"# Resumo da extração M0 ({VERSION})", ""]
    lines.append(f"Arquivos: {len(results)} · com erro: {sum(1 for r in results if r.error)} · páginas: {total}")
    lines.append("")
    if total:
        by_class = Counter(p.page_class for p in pages)
        lines += ["## Páginas por classe", "", "| Classe | Páginas | % |", "|---|---:|---:|"]
        for cls, n in by_class.most_common():
            lines.append(f"| {cls} | {n} | {100 * n / total:.0f}% |")
        verifiable = sum(1 for p in pages if p.verifiable)
        lines += ["", f"**Verificáveis na v0 (vetorial ou mista): {verifiable} de {total} ({100 * verifiable / total:.0f}%)**", ""]

        lines += ["## Por formato", "", "| Formato | Páginas | Verificáveis |", "|---|---:|---:|"]
        fmt: dict[str, list[PageResult]] = defaultdict(list)
        for p in pages:
            fmt[p.format].append(p)
        for name, ps in sorted(fmt.items()):
            lines.append(f"| {name} | {len(ps)} | {sum(1 for p in ps if p.verifiable)} |")

        lines += ["", "## Por tipo de documento (prefixo do nome)", "", "| Tipo | Arquivos | Páginas | Verificáveis | Com texto no carimbo |", "|---|---:|---:|---:|---:|"]
        types: dict[str, list[FileResult]] = defaultdict(list)
        for r in results:
            types[r.doc_type].append(r)
        for t, rs in sorted(types.items()):
            ps = [p for r in rs for p in r.pages]
            lines.append(
                f"| {t} | {len(rs)} | {len(ps)} | {sum(1 for p in ps if p.verifiable)} | {sum(1 for p in ps if p.title_block_text)} |"
            )
    errors = [r for r in results if r.error]
    if errors:
        lines += ["", "## Arquivos com erro de leitura", ""]
        lines += [f"- {r.file_name}: {r.error}" for r in errors]
    return "\n".join(lines) + "\n"


def run(folder: Path, out: Path) -> list[FileResult]:
    out.mkdir(parents=True, exist_ok=True)
    pdfs = sorted(p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() == ".pdf")
    results: list[FileResult] = []
    with (out / "paginas.csv").open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["arquivo", "sha256", "tipo", "revisao", "pagina", "formato", "orientacao", "classe", "verificavel",
                    "caracteres", "objetos_vetoriais", "imagens", "cobertura_imagem", "texto_carimbo", "erro"])
        for path in pdfs:
            r = extract_file(path)
            results.append(r)
            (out / f"{r.sha256}.json").write_text(json.dumps(asdict(r), ensure_ascii=False), encoding="utf-8")
            if r.error:
                w.writerow([r.file_name, r.sha256, r.doc_type, r.revision or "", "", "", "", "erro", "não", "", "", "", "", "", r.error])
            for p in r.pages:
                w.writerow([r.file_name, r.sha256, r.doc_type, r.revision or "", p.number, p.format, p.orientation, p.page_class,
                            "sim" if p.verifiable else "não", p.chars, p.vector_objects, p.image_count,
                            f"{p.image_coverage:.3f}".replace(".", ","), p.title_block_text[:300], p.error or ""])
            print(f"{r.file_name}: {len(r.pages)} pág. {'ERRO ' + r.error if r.error else ''}", file=sys.stderr)
    (out / "resumo.md").write_text(summarize(results), encoding="utf-8")
    return results


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Extração M0 de uma pasta de PDFs (DataPulse).")
    ap.add_argument("pasta", type=Path, help="pasta com os PDFs (busca em subpastas)")
    ap.add_argument("--saida", type=Path, default=Path("saida-m0"), help="pasta de saída (padrão: saida-m0)")
    args = ap.parse_args(argv)
    if not args.pasta.is_dir():
        print(f"Pasta não encontrada: {args.pasta}", file=sys.stderr)
        return 2
    results = run(args.pasta, args.saida)
    print(summarize(results))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
