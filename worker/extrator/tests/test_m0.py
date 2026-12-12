import csv
import json

from extrator import m0


def test_formatos_iso():
    assert m0.sheet_format(2384, 1684) == "A1"
    assert m0.sheet_format(1684, 2384) == "A1"
    assert m0.sheet_format(595, 842) == "A4"
    assert m0.sheet_format(1191, 842) == "A3"
    assert m0.sheet_format(612, 792) == "fora do padrão"  # Carta


def test_classificacao_pura():
    assert m0.classify(chars=500, vector_objects=300, image_coverage=0.0) == "vetorial"
    assert m0.classify(chars=0, vector_objects=0, image_coverage=1.0) == "escaneada"
    assert m0.classify(chars=400, vector_objects=2, image_coverage=1.0) == "escaneada com OCR"
    assert m0.classify(chars=50, vector_objects=40, image_coverage=0.4) == "mista"
    assert m0.classify(chars=0, vector_objects=0, image_coverage=0.0) == "vazia"
    assert m0.is_verifiable("vetorial") and m0.is_verifiable("mista")
    assert not m0.is_verifiable("escaneada com OCR")


def test_tipo_e_revisao_pelo_nome():
    assert m0.doc_type_of("DE-100-TUB-001_R0.pdf") == "DE"
    assert m0.doc_type_of("planta.pdf") == "sem tipo"
    assert m0.revision_of("DE-100-TUB-001_R0.pdf") == "0"
    assert m0.revision_of("DE-100-TUB-001 REV B.pdf") == "B"
    assert m0.revision_of("DE-100-TUB-001_R01_comentado.pdf") == "01"
    assert m0.revision_of("planta.pdf") is None


def _by_name(results):
    return {r.file_name: r for r in results}


def test_lote_completo(lote, tmp_path):
    out = tmp_path / "saida"
    results = _by_name(m0.run(lote, out))
    assert "notas.txt" not in results
    assert len(results) == 8  # inclui subpasta

    a1 = results["DE-100-TUB-001_R0.pdf"].pages[0]
    assert (a1.format, a1.orientation, a1.page_class, a1.verifiable) == ("A1", "paisagem", "vetorial", True)
    assert "DE-100-TUB-001" in a1.title_block_text and "REV 0" in a1.title_block_text
    tag = next(w for w in a1.words if w.text == "TAG-000")
    assert 95 < tag.x0 < 105  # coordenada em pontos, origem no topo

    mc = results["MC-100-001_R0.pdf"]
    assert len(mc.pages) == 3 and all(p.page_class == "vetorial" and p.format == "A4" for p in mc.pages)

    assert results["DE-200-EST-002_R0.pdf"].pages[0].page_class == "escaneada"
    assert results["DE-200-EST-003_R0.pdf"].pages[0].page_class == "escaneada com OCR"
    assert results["RT-300-001_R0.pdf"].pages[0].page_class == "mista"
    assert results["LM-000-001_R0.pdf"].pages[0].page_class == "vazia"

    bad = results["quebrado.pdf"]
    assert bad.error and bad.pages == []

    # revisões diferentes do mesmo desenho têm hashes diferentes
    assert results["DE-100-TUB-001_R0.pdf"].sha256 != results["DE-100-TUB-001_R1.pdf"].sha256

    # saídas
    r0 = results["DE-100-TUB-001_R0.pdf"]
    data = json.loads((out / f"{r0.sha256}.json").read_text(encoding="utf-8"))
    assert data["extractor"] == m0.VERSION and data["pages"][0]["format"] == "A1"
    with (out / "paginas.csv").open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f, delimiter=";"))
    assert len(rows) == 1 + 1 + 3 + 1 + 1 + 1 + 1 + 1  # páginas + 1 linha de erro
    resumo = (out / "resumo.md").read_text(encoding="utf-8")
    assert "Verificáveis na v0" in resumo and "quebrado.pdf" in resumo


def test_cli_pasta_inexistente(tmp_path):
    assert m0.main([str(tmp_path / "nao-existe")]) == 2
