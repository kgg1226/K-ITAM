-- CreateEnum
CREATE TYPE "LogReviewResult" AS ENUM ('OK', 'ISSUE');

-- CreateTable
CREATE TABLE "log_review" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "result" "LogReviewResult" NOT NULL,
    "memo" VARCHAR(500),
    "reviewed_by" TEXT NOT NULL,
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "log_review_month_key" ON "log_review"("month");
