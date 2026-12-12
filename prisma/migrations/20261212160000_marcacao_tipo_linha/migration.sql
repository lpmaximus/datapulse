-- Tipo de linha das marcações (aditiva).
CREATE TYPE "MarkupLineStyle" AS ENUM ('SOLID', 'DASHED', 'DOTTED', 'DASHDOT');
ALTER TABLE "DocumentMarkup" ADD COLUMN "lineStyle" "MarkupLineStyle" NOT NULL DEFAULT 'SOLID';
