ALTER TABLE "Agency" ADD COLUMN "leadFormToken" TEXT;
CREATE UNIQUE INDEX "Agency_leadFormToken_key" ON "Agency"("leadFormToken");

CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "projectType" TEXT NOT NULL,
    "projectBudget" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Lead_agencyId_createdAt_id_idx" ON "Lead"("agencyId", "createdAt", "id");
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY;
