-- Emissão final direta após a aprovação, arquivo original e reabertura (aditiva).
ALTER TYPE "RevisionFileRole" ADD VALUE 'ORIGINAL';
ALTER TYPE "DocumentAction" ADD VALUE 'DELIVERED';
ALTER TYPE "DocumentAction" ADD VALUE 'REOPENED';
ALTER TABLE "DocumentRevision" ADD COLUMN "directIssue" BOOLEAN NOT NULL DEFAULT false;
