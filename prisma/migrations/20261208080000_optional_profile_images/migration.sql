ALTER TABLE "users" ADD COLUMN "avatarUrl" TEXT, ADD COLUMN "avatarPublicId" TEXT;
ALTER TABLE "clients" ADD COLUMN "logoUrl" TEXT, ADD COLUMN "logoPublicId" TEXT;

CREATE TABLE "image_upload_quotas" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "image_upload_quotas_pkey" PRIMARY KEY ("key")
);
