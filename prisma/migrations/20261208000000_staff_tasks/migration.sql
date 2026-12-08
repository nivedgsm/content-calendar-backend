CREATE TYPE "TaskDepartment" AS ENUM ('EDITING', 'DESIGNING', 'TECH', 'CINEMATOGRAPHY', 'STUDIOS');
CREATE TYPE "TaskPriority" AS ENUM ('URGENT', 'HIGH', 'MEDIUM', 'LOW');
CREATE TYPE "TaskStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'REVIEW', 'REVISION', 'COMPLETED');
CREATE TYPE "TaskType" AS ENUM ('EDITOR', 'DESIGNER', 'TECH', 'SHOOTS', 'BOOKING');
CREATE TYPE "TaskAttachmentKind" AS ENUM ('REFERENCE', 'FINAL');

CREATE TABLE "staff_tasks" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "department" "TaskDepartment" NOT NULL,
    "priority" "TaskPriority" NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "type" "TaskType" NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "agencyId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "staff_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_tasks_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Agency"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "staff_tasks_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "staff_task_comments" (
    "id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_task_comments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_task_comments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "staff_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "staff_task_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "staff_task_attachments" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "kind" "TaskAttachmentKind" NOT NULL,
    "bytes" BYTEA NOT NULL,
    "taskId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "staff_task_attachments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_task_attachments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "staff_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "staff_tasks_agencyId_deadline_idx" ON "staff_tasks"("agencyId", "deadline");
CREATE INDEX "staff_tasks_agencyId_assigneeId_deadline_idx" ON "staff_tasks"("agencyId", "assigneeId", "deadline");
CREATE INDEX "staff_tasks_assigneeId_idx" ON "staff_tasks"("assigneeId");
CREATE INDEX "staff_task_comments_taskId_createdAt_idx" ON "staff_task_comments"("taskId", "createdAt");
CREATE INDEX "staff_task_comments_authorId_idx" ON "staff_task_comments"("authorId");
CREATE INDEX "staff_task_attachments_taskId_createdAt_idx" ON "staff_task_attachments"("taskId", "createdAt");

ALTER TABLE "staff_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_task_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_task_attachments" ENABLE ROW LEVEL SECURITY;
