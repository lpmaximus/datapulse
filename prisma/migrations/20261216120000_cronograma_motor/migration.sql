-- Motor de cronograma: modo, duração, HH, pessoas, restrição, folga, dependências,
-- vínculo documento → atividade e origem do histórico de prazo (aditiva).
CREATE TYPE "ScheduleMode" AS ENUM ('AUTO', 'MANUAL');
CREATE TYPE "ScheduleConstraint" AS ENUM ('ASAP', 'SNET', 'MSO');
CREATE TYPE "DependencyType" AS ENUM ('FS', 'SS', 'FF', 'SF');

ALTER TABLE "Milestone" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Milestone" ADD COLUMN "scheduleMode" "ScheduleMode" NOT NULL DEFAULT 'MANUAL';
ALTER TABLE "Milestone" ADD COLUMN "durationDays" INTEGER;
ALTER TABLE "Milestone" ADD COLUMN "durationFromHH" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Milestone" ADD COLUMN "hh" DECIMAL(10,2);
ALTER TABLE "Milestone" ADD COLUMN "crew" DECIMAL(6,2);
ALTER TABLE "Milestone" ADD COLUMN "constraintType" "ScheduleConstraint" NOT NULL DEFAULT 'ASAP';
ALTER TABLE "Milestone" ADD COLUMN "constraintDate" TIMESTAMP(3);
ALTER TABLE "Milestone" ADD COLUMN "actualStart" TIMESTAMP(3);
ALTER TABLE "Milestone" ADD COLUMN "lateStart" TIMESTAMP(3);
ALTER TABLE "Milestone" ADD COLUMN "lateFinish" TIMESTAMP(3);
ALTER TABLE "Milestone" ADD COLUMN "totalFloat" INTEGER;
ALTER TABLE "Milestone" ADD COLUMN "critical" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Milestone" ADD COLUMN "scheduledAt" TIMESTAMP(3);

ALTER TABLE "Document" ADD COLUMN "scheduleTaskId" TEXT;
CREATE INDEX "Document_scheduleTaskId_idx" ON "Document"("scheduleTaskId");
ALTER TABLE "Document" ADD CONSTRAINT "Document_scheduleTaskId_fkey" FOREIGN KEY ("scheduleTaskId") REFERENCES "Milestone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DeadlineChange" ADD COLUMN "origin" TEXT;
ALTER TABLE "DeadlineChange" ADD COLUMN "sourceTaskId" TEXT;

CREATE TABLE "TaskDependency" (
    "id" TEXT NOT NULL,
    "predecessorId" TEXT NOT NULL,
    "successorId" TEXT NOT NULL,
    "type" "DependencyType" NOT NULL DEFAULT 'FS',
    "lagDays" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TaskDependency_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TaskDependency_predecessorId_successorId_key" ON "TaskDependency"("predecessorId", "successorId");
CREATE INDEX "TaskDependency_successorId_idx" ON "TaskDependency"("successorId");
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_successorId_fkey" FOREIGN KEY ("successorId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
