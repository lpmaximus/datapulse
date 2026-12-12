-- Marcações sobre o PDF da revisão (aditiva).
CREATE TYPE "MarkupKind" AS ENUM ('CLOUD', 'RECT', 'ARROW', 'TEXT', 'INK');
CREATE TYPE "MarkupStatus" AS ENUM ('OPEN', 'ADDRESSED', 'NOT_ADDRESSED');

CREATE TABLE "DocumentMarkup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "page" INTEGER NOT NULL,
    "kind" "MarkupKind" NOT NULL,
    "geometry" JSONB NOT NULL,
    "comment" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "status" "MarkupStatus" NOT NULL DEFAULT 'OPEN',
    "reply" TEXT,
    "repliedById" TEXT,
    "repliedByName" TEXT,
    "repliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentMarkup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DocumentMarkup_revisionId_number_key" ON "DocumentMarkup"("revisionId", "number");
CREATE INDEX "DocumentMarkup_organizationId_idx" ON "DocumentMarkup"("organizationId");
CREATE INDEX "DocumentMarkup_fileId_page_idx" ON "DocumentMarkup"("fileId", "page");

ALTER TABLE "DocumentMarkup" ADD CONSTRAINT "DocumentMarkup_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "DocumentRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentMarkup" ADD CONSTRAINT "DocumentMarkup_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "ProjectFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
