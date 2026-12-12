-- Ciclo interno (autorrevisão P1 + verificação P2) e ciclo da pendência.

-- Projeto: ciclo interno ligado por padrão nas revisões novas.
ALTER TABLE "Project" ADD COLUMN "internalReview" BOOLEAN NOT NULL DEFAULT true;

-- Eventos do ciclo interno no histórico.
ALTER TYPE "DocumentAction" ADD VALUE 'SELF_REVIEW_STARTED';
ALTER TYPE "DocumentAction" ADD VALUE 'SENT_TO_VERIFICATION';
ALTER TYPE "DocumentAction" ADD VALUE 'VERIFICATION_APPROVED';
ALTER TYPE "DocumentAction" ADD VALUE 'VERIFICATION_REJECTED';

CREATE TYPE "InternalStage" AS ENUM ('SELF_REVIEW', 'VERIFICATION', 'VERIFIED');

-- Revisão: revisões existentes ficam fora do ciclo (legado).
ALTER TABLE "DocumentRevision" ADD COLUMN "internalReview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DocumentRevision" ADD COLUMN "internalStage" "InternalStage";
ALTER TABLE "DocumentRevision" ADD COLUMN "internalRound" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DocumentRevision" ADD COLUMN "fileVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DocumentRevision" ADD COLUMN "selfReviewedAt" TIMESTAMP(3);
ALTER TABLE "DocumentRevision" ADD COLUMN "selfReviewedById" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "selfReviewedByName" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "selfReviewChecklist" JSONB;
ALTER TABLE "DocumentRevision" ADD COLUMN "selfReviewFileId" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "verifierId" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "verifierName" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "verifiedAt" TIMESTAMP(3);
ALTER TABLE "DocumentRevision" ADD COLUMN "verifiedFileId" TEXT;
CREATE INDEX "DocumentRevision_verifierId_idx" ON "DocumentRevision"("verifierId");
ALTER TABLE "DocumentRevision" ADD CONSTRAINT "DocumentRevision_verifierId_fkey" FOREIGN KEY ("verifierId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checklist da autorrevisão por tipo de documento.
CREATE TABLE "ChecklistTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "documentType" TEXT NOT NULL DEFAULT '',
    "items" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChecklistTemplate_organizationId_documentType_key" ON "ChecklistTemplate"("organizationId", "documentType");
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Marcação: origem, resposta, conferência.
CREATE TYPE "MarkupOrigin" AS ENUM ('SELF_REVIEW', 'VERIFICATION', 'CLIENT', 'AI');
CREATE TYPE "MarkupAnswer" AS ENUM ('IMPLEMENTED', 'NOT_IMPLEMENTED');
ALTER TABLE "DocumentMarkup" ADD COLUMN "origin" "MarkupOrigin" NOT NULL DEFAULT 'CLIENT';
ALTER TABLE "DocumentMarkup" ADD COLUMN "internalRound" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DocumentMarkup" ADD COLUMN "answer" "MarkupAnswer";
ALTER TABLE "DocumentMarkup" ADD COLUMN "checkedById" TEXT;
ALTER TABLE "DocumentMarkup" ADD COLUMN "checkedByName" TEXT;
ALTER TABLE "DocumentMarkup" ADD COLUMN "checkedAt" TIMESTAMP(3);
ALTER TABLE "DocumentMarkup" ADD COLUMN "checkNote" TEXT;

-- Atendida / Não atendida (3 estados antigos) viram Respondida + implementada / não implementada.
UPDATE "DocumentMarkup" SET "answer" = 'IMPLEMENTED' WHERE "status"::text = 'ADDRESSED';
UPDATE "DocumentMarkup" SET "answer" = 'NOT_IMPLEMENTED' WHERE "status"::text = 'NOT_ADDRESSED';

CREATE TYPE "MarkupStatus_new" AS ENUM ('OPEN', 'IN_CORRECTION', 'ANSWERED', 'AWAITING_RECHECK', 'CLOSED', 'REOPENED', 'DEVIATION');
ALTER TABLE "DocumentMarkup" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "DocumentMarkup" ALTER COLUMN "status" TYPE "MarkupStatus_new"
  USING (CASE "status"::text WHEN 'ADDRESSED' THEN 'ANSWERED' WHEN 'NOT_ADDRESSED' THEN 'ANSWERED' ELSE "status"::text END)::"MarkupStatus_new";
ALTER TYPE "MarkupStatus" RENAME TO "MarkupStatus_old";
ALTER TYPE "MarkupStatus_new" RENAME TO "MarkupStatus";
DROP TYPE "MarkupStatus_old";
ALTER TABLE "DocumentMarkup" ALTER COLUMN "status" SET DEFAULT 'OPEN';
