-- CreateEnum
CREATE TYPE "CarryOutReason" AS ENUM ('REPAIR', 'INSTALL', 'TRIP', 'OTHER');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'CARRY_REVIEW';

-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "carry_in_due_at" DATE,
ADD COLUMN     "carry_out_approver_id" UUID,
ADD COLUMN     "carry_out_at" DATE,
ADD COLUMN     "carry_out_memo" TEXT,
ADD COLUMN     "carry_out_reason" "CarryOutReason";

-- CreateIndex
CREATE INDEX "asset_carry_in_due_at_idx" ON "asset"("carry_in_due_at");

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_carry_out_approver_id_fkey" FOREIGN KEY ("carry_out_approver_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
