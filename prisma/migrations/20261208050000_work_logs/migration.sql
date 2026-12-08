CREATE TABLE "work_logs" (
  "id" TEXT NOT NULL,
  "workDate" DATE NOT NULL,
  "summary" TEXT NOT NULL,
  "hours" DECIMAL(4,2),
  "agencyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "taskId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "work_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "work_logs_agencyId_workDate_idx" ON "work_logs"("agencyId", "workDate");
CREATE INDEX "work_logs_userId_workDate_idx" ON "work_logs"("userId", "workDate");
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "staff_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
