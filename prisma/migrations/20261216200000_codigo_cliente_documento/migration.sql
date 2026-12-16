-- Documento passa a ter dois códigos: o da projetista (coluna "number", já
-- existente — os documentos cadastrados guardam nela o código da projetista)
-- e o do cliente (nova coluna "clientNumber", começa vazia).
ALTER TABLE "Document" ADD COLUMN "clientNumber" TEXT;

CREATE INDEX "Document_clientNumber_idx" ON "Document"("clientNumber");
