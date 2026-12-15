-- Prazos configuráveis, avanço físico por marcos e calendário de feriados (aditiva).
ALTER TABLE "Organization" ADD COLUMN "clientReviewDays" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "Organization" ADD COLUMN "reissueDays" INTEGER;
ALTER TABLE "Organization" ADD COLUMN "issuedProgressPct" INTEGER NOT NULL DEFAULT 55;
ALTER TABLE "Organization" ADD COLUMN "hhPerA1" DECIMAL(8,2) NOT NULL DEFAULT 24;
ALTER TABLE "Organization" ADD COLUMN "considerHolidays" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Project" ADD COLUMN "clientReviewDays" INTEGER;
ALTER TABLE "Project" ADD COLUMN "reissueDays" INTEGER;
ALTER TABLE "Project" ADD COLUMN "issuedProgressPct" INTEGER;
ALTER TABLE "Project" ADD COLUMN "hhPerA1" DECIMAL(8,2);
ALTER TABLE "Project" ADD COLUMN "considerHolidays" BOOLEAN;

CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Holiday_organizationId_projectId_idx" ON "Holiday"("organizationId", "projectId");
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
