ALTER TABLE "users" ADD COLUMN "deletedAt" TIMESTAMP(3);
CREATE INDEX "users_agencyId_role_deletedAt_idx" ON "users"("agencyId", "role", "deletedAt");
