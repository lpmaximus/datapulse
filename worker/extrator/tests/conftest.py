"""PDFs de exemplo gerados na hora (nada de arquivo de cliente no repositório)."""
import io
import random

import pytest
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import A1, A3, A4, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas


def _noise_image(w_px, h_px, seed=1):
    random.seed(seed)
    img = Image.new("L", (w_px, h_px), 245)
    d = ImageDraw.Draw(img)
    for _ in range(200):
        x, y = random.randint(0, w_px), random.randint(0, h_px)
        d.line((x, y, x + random.randint(-200, 200), y + random.randint(-200, 200)), fill=30, width=2)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=60)
    buf.seek(0)
    return ImageReader(buf)


def _a1_vector(path, rev="0"):
    w, h = landscape(A1)
    c = canvas.Canvas(str(path), pagesize=(w, h))
    c.rect(20, 20, w - 40, h - 40)
    random.seed(3)
    for _ in range(100):
        x, y = random.uniform(60, w - 700), random.uniform(300, h - 80)
        c.line(x, y, x + 80, y + 40)
    c.setFont("Helvetica", 8)
    for i in range(30):
        c.drawString(100 + (i % 6) * 250, 400 + (i // 6) * 150, f"TAG-{i:03d}")
    bx, by = w - 560, 30
    c.rect(bx, by, 520, 220)
    c.setFont("Helvetica", 9)
    c.drawString(bx + 10, by + 150, "TITULO: PLANTA DE TUBULACAO")
    c.drawString(bx + 10, by + 100, f"DESENHO DE-100-TUB-001 REV {rev}")
    c.showPage()
    c.save()


def _a4_text(path, pages=3):
    c = canvas.Canvas(str(path), pagesize=A4)
    for p in range(pages):
        c.setFont("Helvetica", 11)
        for i in range(30):
            c.drawString(72, 780 - i * 18, f"Pagina {p + 1} linha {i + 1}: vazao de projeto")
        c.showPage()
    c.save()


def _a3_scanned(path, ocr=False):
    w, h = landscape(A3)
    c = canvas.Canvas(str(path), pagesize=(w, h))
    c.drawImage(_noise_image(int(w), int(h)), 0, 0, w, h)
    if ocr:
        t = c.beginText(100, 300)
        t.setTextRenderMode(3)  # texto invisível, como OCR
        t.setFont("Helvetica", 10)
        for i in range(10):
            t.textLine(f"texto reconhecido por OCR linha {i}")
        c.drawText(t)
    c.showPage()
    c.save()


def _mixed(path):
    w, h = A3
    c = canvas.Canvas(str(path), pagesize=(w, h))
    c.drawImage(_noise_image(500, 400), 50, 400, w * 0.7, h * 0.5)
    for i in range(40):
        c.line(50, 50 + i * 8, 600, 50 + i * 8)
    c.setFont("Helvetica", 9)
    for i in range(5):
        c.drawString(60, 380 - i * 12, f"Legenda da foto {i}")
    c.showPage()
    c.save()


def _blank(path):
    c = canvas.Canvas(str(path), pagesize=A4)
    c.showPage()
    c.save()


@pytest.fixture(scope="session")
def lote(tmp_path_factory):
    d = tmp_path_factory.mktemp("lote")
    _a1_vector(d / "DE-100-TUB-001_R0.pdf", "0")
    _a1_vector(d / "DE-100-TUB-001_R1.pdf", "1")
    _a4_text(d / "MC-100-001_R0.pdf")
    sub = d / "escaneados"
    sub.mkdir()
    _a3_scanned(sub / "DE-200-EST-002_R0.pdf")
    _a3_scanned(sub / "DE-200-EST-003_R0.pdf", ocr=True)
    _mixed(d / "RT-300-001_R0.pdf")
    _blank(d / "LM-000-001_R0.pdf")
    (d / "quebrado.pdf").write_bytes(b"%PDF-1.4\nisto nao e um pdf")
    (d / "notas.txt").write_text("ignorar")
    return d
