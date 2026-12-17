-- CreateEnum
CREATE TYPE "MediaReviewCycle" AS ENUM ('QUARTER', 'HALF', 'YEAR');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'REMOVABLE_MEDIA_REVIEW';

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN     "media_review_cycle" "MediaReviewCycle" NOT NULL DEFAULT 'HALF';

-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "loan_approver_id" UUID,
ADD COLUMN     "loan_due_at" DATE,
ADD COLUMN     "loan_reason" TEXT;

-- AlterTable
ALTER TABLE "classification" ADD COLUMN     "removable_media" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "asset_loan_due_at_idx" ON "asset"("loan_due_at");

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_loan_approver_id_fkey" FOREIGN KEY ("loan_approver_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
