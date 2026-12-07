-- Administrador da plataforma (decisão de 07/12/2026).
-- Substitui o superadmin: o acesso implícito a todos os workspaces vira
-- OrganizationMember ADMIN explícito, e a criação de workspace vira a
-- permissão canCreateWorkspace.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "isPlatformAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "canCreateWorkspace" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "loginUnlockedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "organizationId" DROP NOT NULL;

-- Superadmin antigo: preserva o que ele fazia, agora de forma explícita.
UPDATE "User" SET "canCreateWorkspace" = true WHERE "isSuperAdmin" = true;

INSERT INTO "OrganizationMember" ("id", "userId", "organizationId", "role", "createdAt")
SELECT 'mig' || md5(u."id" || ':' || o."id"), u."id", o."id", 'ADMIN', CURRENT_TIMESTAMP
FROM "User" u
CROSS JOIN "Organization" o
WHERE u."isSuperAdmin" = true
  AND o."id" IS DISTINCT FROM u."organizationId"
ON CONFLICT ("userId", "organizationId") DO UPDATE SET "role" = 'ADMIN';

-- AlterTable
ALTER TABLE "User" DROP COLUMN "isSuperAdmin";

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorEmail" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "summary" TEXT NOT NULL,
    "ip" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "email" TEXT NOT NULL,
    "ip" TEXT,
    "success" BOOLEAN NOT NULL,
    "reason" TEXT,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "maintenanceMessage" TEXT,
    "noticeText" TEXT,
    "noticeStartsAt" TIMESTAMP(3),
    "noticeEndsAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "LoginAttempt_email_createdAt_idx" ON "LoginAttempt"("email", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_ip_createdAt_idx" ON "LoginAttempt"("ip", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_createdAt_idx" ON "LoginAttempt"("createdAt");

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ------------------------------------------------------------------------
-- Garantias no banco (fora do schema do Prisma, que não modela CHECK nem
-- trigger — por isso não geram drift em `migrate dev`).
-- ------------------------------------------------------------------------

-- O administrador da plataforma nunca tem organização de origem.
ALTER TABLE "User" ADD CONSTRAINT "User_platform_admin_no_org"
  CHECK (NOT "isPlatformAdmin" OR "organizationId" IS NULL);

-- Existe no máximo UM administrador da plataforma.
CREATE OR REPLACE FUNCTION datapulse_single_platform_admin() RETURNS trigger AS $$
BEGIN
  IF NEW."isPlatformAdmin" AND EXISTS (
    SELECT 1 FROM "User" WHERE "isPlatformAdmin" = true AND "id" <> NEW."id"
  ) THEN
    RAISE EXCEPTION 'Já existe um administrador da plataforma.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "User_single_platform_admin"
  BEFORE INSERT OR UPDATE OF "isPlatformAdmin" ON "User"
  FOR EACH ROW EXECUTE FUNCTION datapulse_single_platform_admin();

-- O administrador da plataforma nunca é membro de workspace.
CREATE OR REPLACE FUNCTION datapulse_platform_admin_no_membership() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "isPlatformAdmin" = true) THEN
    RAISE EXCEPTION 'O administrador da plataforma não pode ser membro de workspace.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "OrganizationMember_no_platform_admin"
  BEFORE INSERT OR UPDATE ON "OrganizationMember"
  FOR EACH ROW EXECUTE FUNCTION datapulse_platform_admin_no_membership();
