-- CreateEnum
CREATE TYPE "SoftwareReviewResult" AS ENUM ('APPROVED', 'CONDITIONAL', 'ON_HOLD');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'SOFTWARE_REVIEW';

-- CreateTable
CREATE TABLE "software_review" (
    "id" UUID NOT NULL,
    "software_id" UUID NOT NULL,
    "reviewed_on" DATE NOT NULL,
    "result" "SoftwareReviewResult" NOT NULL,
    "file_key" TEXT,
    "filename" TEXT,
    "size" INTEGER,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "software_review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "software_review_software_id_reviewed_on_idx" ON "software_review"("software_id", "reviewed_on");

-- AddForeignKey
ALTER TABLE "software_review" ADD CONSTRAINT "software_review_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
