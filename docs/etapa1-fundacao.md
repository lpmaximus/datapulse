# Etapa 1 — Fundação técnica: o que mudou e como aplicar

Branch `claude/etapa1-fundacao` (08/12/2026). Plano: "DataPulse — Plano de implementação do beta", etapa 1.

## Passos do plano

| # | Passo | Situação |
|---|---|---|
| 1 | Branch dev no Neon e `.env` local apontando para ele | **Você** — pendente |
| 2 | Previews da Vercel no branch dev | **Você** — pendente (eu guio) |
| 3 | Vercel Pro + armazenamento pago | **Você** assina. A cota por workspace já está no código (abaixo) |
| 4 | Consolidar patches e migrações pendentes | Inventário abaixo. Nada para aplicar agora |
| 5 | Cron fail-closed com teste | Feito |
| 6 | `xlsx` → `exceljs` | Feito, com teste de ida e volta da CONTROLE MASTER |
| 7 | CI no GitHub + Sentry | Feito. Sentry fica desligado até existir `SENTRY_DSN` |
| 8 | Testes de isolamento | Feito, em Postgres real (`npm run test:isolation`) |
| 9 | SHA-256 no upload | Feito, mais o script de backfill |
| 10 | Termos, privacidade e DPA no app | Aguardando o texto do advogado |
| 11 | Marcar `beta-1` e aplicar em produção | **Você**, depois de testar no branch dev |

## O que mudou

- **Cron fail-closed** (`lib/cron-auth.ts`, `lib/server/cron-guard.ts`). Sem `CRON_SECRET`, ou com menos de 16 caracteres, as rotas respondem 503 em vez de ficarem públicas. A comparação é feita em tempo constante. Um teste garante que toda rota nova em `app/api/cron` usa o guarda.
- **Leitura de planilhas com ExcelJS** (`lib/xlsx-read.ts`). O pacote `xlsx` saiu. A importação da Camada 1 e a carga da CONTROLE MASTER devolvem a mesma grade de antes. Arquivo `.xls` antigo agora é recusado com mensagem clara, porque o ExcelJS só lê `.xlsx`.
- **Arquivo imutável, a base**: `ProjectFile.sha256` é calculado no servidor, lendo o próprio blob no registro, e nunca a partir do que o navegador informa.
- **Cota por workspace**: o campo `Organization.storageQuotaMb` define a cota de cada organização. Vazio usa o padrão `WORKSPACE_QUOTA_MB` (500 MB, provisório até a decisão da etapa 0). Essa cota é somada ao teto da plataforma, `BLOB_STORE_CAP_MB` (900 MB enquanto o plano for o Hobby). Quando o envio é recusado, a mensagem diz qual dos dois limites estourou.
- **Isolamento** (`test/isolation/`): duas organizações completas. O admin de B tenta usar ids de A em todas as rotas de arquivo, relatórios e upload, e em **todas** as server actions, com o id de A em todos os campos. Uma fotografia do banco antes e depois prova que nenhuma linha de A muda. Há dois controles. Com ids do próprio B, as mesmas chamadas gravam em 40 de 112 actions, o que mostra que o teste alcança o banco. E o detector acusa uma alteração em A feita de propósito.
- **CI** (`.github/workflows/ci.yml`): `tsc`, testes, `next build`, isolamento com Postgres 16 e `npm audit`, que falha em alerta crítico. Os alertas altos aceitos estão explicados em `docs/seguranca-dependencias.md`.
- **Sentry no servidor** (`instrumentation.ts`): fica inerte sem `SENTRY_DSN`. Não envia cookies, cabeçalhos, corpo, query nem dados do usuário.
- `next` subiu para 15.5.29, que corrige um alerta crítico.

## Como aplicar (na ordem)

1. **Neon**: crie o branch `dev` a partir de `production` e aponte `DATABASE_URL` e `DIRECT_URL` do `.env` local para ele.
2. `git fetch && git checkout claude/etapa1-fundacao && npm install`
3. `npx prisma migrate status`: confere se o branch dev está com todas as migrações até `20261207120000_administrador_plataforma`.
4. `npx prisma migrate deploy` aplica `20261208120000_hash_arquivo_cota_workspace`. Ela só adiciona: duas colunas opcionais e um índice.
5. Hash dos arquivos antigos. Antes, simulação: `npx tsx --env-file=.env scripts/backfill-file-hashes.ts`. Depois, `--aplicar`.
6. **Vercel, variáveis de ambiente**:
   - confira se `CRON_SECRET` existe em Production e tem 16+ caracteres. **Sem isso, os crons do DRI e do ACC param** (respondem 503);
   - opcionais: `SENTRY_DSN` (conta no Sentry, de preferência na região UE), `WORKSPACE_QUOTA_MB` e `BLOB_STORE_CAP_MB`.
7. Teste no navegador, contra o branch dev:
   - importar a planilha de cronograma (.xlsx e .csv) num projeto;
   - rodar `npm run import:master -- "examples/CONTROLE MASTER MRS.xlsx" --organizacao "L2tech" --dry` e comparar a contagem com a última carga;
   - enviar um PDF em Arquivos do projeto, abrir e baixar. O rodapé passa a mostrar "Seu workspace usa X de Y";
   - abrir a ata em Excel de uma reunião.
8. Revisar e mesclar o PR. O merge na `main` faz o deploy de produção. Antes de aplicar a migração em produção, faça backup do Neon.

## Inventário dos patches pendentes (passo 4)

As migrações de medição, encerramento e avanço da produção, citadas no plano, **já estão na `main`**. Falta só confirmar com `prisma migrate status` em produção.

Os 9 patches de 23/10 (`Claude outputs/auto-2026-10-23/`) **não devem ser aplicados como estão**:

| Patch | Destino |
|---|---|
| 0001 cron fail-closed + prazo legado | Cron refeito neste branch. O prazo legado foi superado pela migração `20261106120000_prazo_revisao_documento` |
| 0002 varredura de blobs órfãos | Superado por `findOrphans` em `/admin/saude` |
| 0003 A1 equivalente, devolução, documento-tarefa | Aproveitar na etapa 4 (área do contratante, "x% concluído") |
| 0004 LD e orçamento | Aproveitar na etapa 4 (importação da LD) |
| 0005 schema Demand/Budget | Conflita com o schema atual. Refazer a partir da especificação da etapa 4 |
| 0006 tarefa por documento | Conflita. O modelo atual de pacotes já cobre parte disso |
| 0007 DRI mvp-3 | Conflita. Reavaliar com o painel "Onde o projeto está travando" (etapa 5) |
| 0008 e-mail plugável e caixa de entrada | Aproveitar na etapa 4 (e-mail transacional) |
| 0009 visão do cliente e Decision OS | Etapa 4/5. Decision OS fica desligado no beta |

Sugestão: depois do merge, mover `Claude outputs/` para fora do repositório, porque são saídas antigas.

## Limites conhecidos

- O build e os testes rodaram na nuvem sem o engine nativo do Prisma. O teste de isolamento usa o compilador em WASM com um Postgres 16 real. O CI do GitHub roda tudo com os engines normais.
- A interface não foi vista no navegador. O checklist do item 7 é a conferência.
- O Sentry só cobre o servidor. Os erros do navegador ficam para depois do beta-1.
