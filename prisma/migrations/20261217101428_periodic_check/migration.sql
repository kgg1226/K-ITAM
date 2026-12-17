-- CreateEnum
CREATE TYPE "PeriodicCheckTask" AS ENUM ('MONTHLY_EXPORT', 'RESTORE_REHEARSAL', 'CLOUD_REVIEW', 'ASSET_AUDIT', 'PERMISSION_REVIEW', 'SECRET_ROTATION');

-- CreateTable
CREATE TABLE "periodic_check" (
    "id" UUID NOT NULL,
    "task" "PeriodicCheckTask" NOT NULL,
    "period" TEXT NOT NULL,
    "result" "LogReviewResult" NOT NULL,
    "memo" VARCHAR(500),
    "checked_by" TEXT NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "periodic_check_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "periodic_check_task_period_key" ON "periodic_check"("task", "period");
