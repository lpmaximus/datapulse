-- Etapa 1 do beta (08/12/2026): base do arquivo imutável e cota por workspace.
-- Só aditiva: colunas opcionais e um índice. Nenhum dado existente muda.

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "storageQuotaMb" INTEGER;

-- AlterTable
ALTER TABLE "ProjectFile" ADD COLUMN "sha256" TEXT;

-- CreateIndex
CREATE INDEX "ProjectFile_organizationId_sha256_idx" ON "ProjectFile"("organizationId", "sha256");
