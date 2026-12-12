-- PDF por revisão (emissão) e PDF comentado por passagem (aditiva).
CREATE TYPE "RevisionFileRole" AS ENUM ('ISSUE', 'COMMENTED');

ALTER TABLE "ProjectFile" ADD COLUMN "revisionId" TEXT;
ALTER TABLE "ProjectFile" ADD COLUMN "revisionRole" "RevisionFileRole";
ALTER TABLE "ProjectFile" ADD COLUMN "revisionRound" INTEGER;

CREATE UNIQUE INDEX "ProjectFile_revisionId_revisionRole_revisionRound_key" ON "ProjectFile"("revisionId", "revisionRole", "revisionRound");

ALTER TABLE "ProjectFile" ADD CONSTRAINT "ProjectFile_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "DocumentRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
