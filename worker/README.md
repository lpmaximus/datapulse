# Extrator do motor de verificação — M0

Prova de extração da Etapa 2 (ver `claude/arquitetura-motor-verificacao.md` no Projeto).
Lê uma pasta de PDFs e mede, por página, o que o motor vai conseguir verificar.

**O que sai** (na pasta `--saida`):

- `resumo.md`: páginas por classe (vetorial, escaneada, escaneada com OCR, mista, vazia), por formato (A0–A4) e por tipo de documento (prefixo do nome: `DE-`, `MC-`...), com a fração verificável na v0.
- `paginas.csv` (separador `;`, abre no Excel): uma linha por página, com classe, formato, contagens e o texto do carimbo (canto inferior direito).
- `<sha256>.json`: tudo de cada arquivo, inclusive as palavras com coordenadas (pontos, origem no canto superior esquerdo). A chave é o mesmo SHA-256 que o DataPulse grava em `ProjectFile.sha256`.

Sem OCR e sem visão computacional: página escaneada sai como "não verificável". Erro de leitura sai como erro, nunca como não conformidade.

## Rodar no Windows

Precisa do Python 3.11 ou mais novo (python.org). No terminal, dentro de `D:\dev\datapulse\worker`:

```
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m extrator.m0 "C:\caminho\do\lote" --saida "C:\caminho\do\lote\saida-m0"
```

Os PDFs nunca saem do computador. Só mande para análise o `resumo.md` e o `paginas.csv` se quiser.

## Testes

```
pip install -r requirements-dev.txt
python -m pytest extrator
```

Os PDFs de teste são gerados na hora (`extrator/tests/conftest.py`); nenhum arquivo de cliente fica no repositório.

## Limiares a calibrar com o lote real

Em `extrator/m0.py`: cobertura de imagem para "escaneada" (85%) e "mista" (30%), mínimo de objetos vetoriais (20) e de caracteres (20), região do carimbo (40% × 30% do canto inferior direito) e a convenção de nome (`TIPO-...` e `_R0`, `REV B`).

Licenças: pdfplumber/pdfminer.six (MIT). Não usar PyMuPDF (AGPL).
