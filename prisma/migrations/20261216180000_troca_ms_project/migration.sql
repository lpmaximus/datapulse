-- Troca com o MS Project: UID da tarefa e registro das importações/exportações (aditiva).
ALTER TABLE "Milestone" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "Milestone_projectId_externalId_key" ON "Milestone"("projectId", "externalId");

CREATE TABLE "ScheduleExchange" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "fileName" TEXT,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "cancelled" INTEGER NOT NULL DEFAULT 0,
    "baseline" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduleExchange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScheduleExchange_projectId_createdAt_idx" ON "ScheduleExchange"("projectId", "createdAt");
ALTER TABLE "ScheduleExchange" ADD CONSTRAINT "ScheduleExchange_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
