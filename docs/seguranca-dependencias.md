# Dependências com alerta aceito (revisado em 08/12/2026)

O CI roda `npm audit --omit=dev --audit-level=critical`: falha em qualquer
alerta crítico. Os alertas altos abaixo foram avaliados e aceitos por enquanto,
porque não alcançam entrada de usuário em produção. Reavaliar a cada atualização.

| Pacote | Alerta | Por que não nos afeta hoje | Saída |
|---|---|---|---|
| `exceljs` → `unzipper` | Zip Slip (gravação fora da pasta) | Só o leitor em fluxo (`WorkbookReader`) usa `unzipper`, e ele extrai para disco. O DataPulse usa `wb.xlsx.load` (JSZip, em memória) e nunca extrai arquivos. | Acompanhar exceljs 5 |
| `exceljs` → `archiver`, `glob`, `uuid` (moderados) | Diversos | Caminho de escrita da ata em Excel, com dados do próprio sistema. | Idem |
| `prisma` / `@prisma/config` → `effect`, `deepmerge-ts` | ReDoS, estouro de pilha | Só a CLI usa (migrações e `generate`), em build — nunca com entrada de usuário. | Prisma 7 (mudança grande, planejar) |
| `@vercel/blob` → `@vercel/oidc` → `zod` | Consumo de memória | Valida configuração da própria Vercel, não dado de usuário. | Atualização do `@vercel/blob` |
| `next` → `postcss` | XSS no stringify de CSS | Só em build, sobre o CSS do próprio projeto. | Próxima versão do Next 15 |

Removido nesta revisão: `xlsx` (SheetJS 0.18.5, prototype pollution e ReDoS sem
correção no npm), trocado por `exceljs` em `lib/xlsx-read.ts`. `next` subiu para
15.5.29 (corrige o alerta crítico).
