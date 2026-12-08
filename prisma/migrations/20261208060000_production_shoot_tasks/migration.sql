ALTER TYPE "TaskDepartment" ADD VALUE IF NOT EXISTS 'PRODUCTION';
ALTER TYPE "TaskDepartment" ADD VALUE IF NOT EXISTS 'EDITORIAL';
ALTER TABLE "staff_tasks" ADD COLUMN "shootId" TEXT;
CREATE UNIQUE INDEX "staff_tasks_shootId_assigneeId_key" ON "staff_tasks"("shootId", "assigneeId");
ALTER TABLE "staff_tasks" ADD CONSTRAINT "staff_tasks_shootId_fkey" FOREIGN KEY ("shootId") REFERENCES "Shoot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
