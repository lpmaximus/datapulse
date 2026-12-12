-- Aceite dos Termos de Uso e da Política de Privacidade (aditiva).
ALTER TABLE "User" ADD COLUMN "legalAcceptedVersion" TEXT;
ALTER TABLE "User" ADD COLUMN "legalAcceptedAt" TIMESTAMP(3);

CREATE TABLE "LegalAcceptance" (
    "id" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "userEmail" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "LegalAcceptance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LegalAcceptance_userId_idx" ON "LegalAcceptance"("userId");
CREATE INDEX "LegalAcceptance_version_idx" ON "LegalAcceptance"("version");

ALTER TABLE "LegalAcceptance" ADD CONSTRAINT "LegalAcceptance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
