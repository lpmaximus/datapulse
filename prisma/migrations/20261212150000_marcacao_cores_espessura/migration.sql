-- Texto com seta, cor por situação (tabela clássica de CQP) e espessura do
-- traço nas marcações (aditiva).
ALTER TYPE "MarkupKind" ADD VALUE 'CALLOUT';

CREATE TYPE "MarkupColor" AS ENUM ('RED', 'BLUE', 'YELLOW', 'GREEN');
ALTER TABLE "DocumentMarkup" ADD COLUMN "color" "MarkupColor" NOT NULL DEFAULT 'RED';
ALTER TABLE "DocumentMarkup" ADD COLUMN "strokeWidth" DOUBLE PRECISION;

-- Marcação de indicação (amarelo/verde) não tem número.
ALTER TABLE "DocumentMarkup" ALTER COLUMN "number" DROP NOT NULL;
