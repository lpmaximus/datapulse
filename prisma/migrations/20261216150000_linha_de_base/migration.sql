-- Linha de base congelada do cronograma (aditiva).
CREATE TABLE "ScheduleBaseline" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "reason" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduleBaseline_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScheduleBaseline_projectId_number_key" ON "ScheduleBaseline"("projectId", "number");
CREATE INDEX "ScheduleBaseline_projectId_active_idx" ON "ScheduleBaseline"("projectId", "active");
ALTER TABLE "ScheduleBaseline" ADD CONSTRAINT "ScheduleBaseline_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ScheduleBaselineItem" (
    "id" TEXT NOT NULL,
    "baselineId" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "finish" TIMESTAMP(3) NOT NULL,
    "hh" DECIMAL(12,2) NOT NULL,
    "hhFromDuration" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "ScheduleBaselineItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScheduleBaselineItem_baselineId_idx" ON "ScheduleBaselineItem"("baselineId");
CREATE INDEX "ScheduleBaselineItem_milestoneId_idx" ON "ScheduleBaselineItem"("milestoneId");
ALTER TABLE "ScheduleBaselineItem" ADD CONSTRAINT "ScheduleBaselineItem_baselineId_fkey" FOREIGN KEY ("baselineId") REFERENCES "ScheduleBaseline"("id") ON DELETE CASCADE ON UPDATE CASCADE;
