-- 핵심 자산 복구 계획 · 복구 시험 기록(03-flows 40, 03-decisions 13-302 · 리뷰 R-256)과 정기 점검 연 1회 "재해 복구 시험"(DR_TEST).
-- 핵심 자산(가용성 3 · 폐기 아님)은 저장하지 않는다 — 자산 점수에서 계산한다. 시험 기록은 고치거나 지우지 않는다.

-- CreateEnum
CREATE TYPE "RecoveryTime" AS ENUM ('H4', 'D1', 'D3', 'W1');

-- CreateEnum
CREATE TYPE "RecoveryPoint" AS ENUM ('H1', 'D1', 'W1', 'NONE');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'DR_TEST';

-- CreateTable
CREATE TABLE "recovery_plan" (
    "asset_id" UUID NOT NULL,
    "rto" "RecoveryTime" NOT NULL,
    "rpo" "RecoveryPoint",
    "alternative" TEXT,
    "owner_id" UUID,
    "attachment_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recovery_plan_pkey" PRIMARY KEY ("asset_id")
);

-- CreateTable
CREATE TABLE "recovery_test" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "tested_on" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recovery_test_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recovery_plan_owner_id_idx" ON "recovery_plan"("owner_id");

-- CreateIndex
CREATE INDEX "recovery_test_asset_id_tested_on_idx" ON "recovery_test"("asset_id", "tested_on");

-- AddForeignKey
ALTER TABLE "recovery_plan" ADD CONSTRAINT "recovery_plan_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_plan" ADD CONSTRAINT "recovery_plan_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_plan" ADD CONSTRAINT "recovery_plan_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_test" ADD CONSTRAINT "recovery_test_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
