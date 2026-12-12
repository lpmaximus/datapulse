-- Tipos de emissão por cliente (aditiva).
CREATE TABLE "IssueType" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "closesDocument" BOOLEAN NOT NULL DEFAULT false,
    "phases" TEXT[],
    "documentTypes" TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IssueType_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IssueType_clientId_code_key" ON "IssueType"("clientId", "code");
CREATE INDEX "IssueType_organizationId_idx" ON "IssueType"("organizationId");
ALTER TABLE "IssueType" ADD CONSTRAINT "IssueType_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IssueType" ADD CONSTRAINT "IssueType_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentRevision" ADD COLUMN "issueTypeId" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "issueTypeCode" TEXT;
ALTER TABLE "DocumentRevision" ADD COLUMN "issueTypeName" TEXT;
CREATE INDEX "DocumentRevision_issueTypeId_idx" ON "DocumentRevision"("issueTypeId");
ALTER TABLE "DocumentRevision" ADD CONSTRAINT "DocumentRevision_issueTypeId_fkey" FOREIGN KEY ("issueTypeId") REFERENCES "IssueType"("id") ON DELETE SET NULL ON UPDATE CASCADE;
