-- 서버 · 네트워크 작업 기록 · 분기 보호구역 작업 기록 검토(03-flows 45 · 26 "보호구역 작업 기록 검토 줄", 03-decisions 13-324 · 리뷰 R-276).
-- 고치거나 지우지 않는다. 작업자는 임직원 또는 외부 업체 이름 중 정확히 하나(CHECK site_work_worker).
-- CreateEnum
CREATE TYPE "SiteWorkKind" AS ENUM ('INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'SITE_WORK_REVIEW';

-- CreateTable
CREATE TABLE "site_work" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "worked_on" DATE NOT NULL,
    "kind" "SiteWorkKind" NOT NULL,
    "worker_id" UUID,
    "vendor" TEXT,
    "approver_id" UUID NOT NULL,
    "content" TEXT,
    "batch_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_work_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_work_asset_id_worked_on_idx" ON "site_work"("asset_id", "worked_on");

-- CreateIndex
CREATE INDEX "site_work_worked_on_idx" ON "site_work"("worked_on");

-- AddForeignKey
ALTER TABLE "site_work" ADD CONSTRAINT "site_work_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_work" ADD CONSTRAINT "site_work_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_work" ADD CONSTRAINT "site_work_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- 작업자는 임직원 또는 외부 업체 이름 중 정확히 하나 — service 가 먼저 막고 DB 가 받친다
ALTER TABLE "site_work" ADD CONSTRAINT "site_work_worker" CHECK (("worker_id" IS NULL) <> ("vendor" IS NULL OR length(btrim("vendor")) = 0));
