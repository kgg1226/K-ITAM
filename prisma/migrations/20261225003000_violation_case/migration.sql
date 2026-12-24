-- 보안 위반 조치 · 반기 보안 위반 조치 검토(03-flows 46 · 26 "보안 위반 조치 검토 줄", 03-decisions 13-325 · 리뷰 R-277).
-- 수집 작업 violation-sync 가 줄을 만들고 닫는다. 대상은 자산 또는 임직원 중 정확히 하나(CHECK violation_case_subject).
-- CreateEnum
CREATE TYPE "ViolationKind" AS ENUM ('ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING');

-- CreateEnum
CREATE TYPE "ViolationAction" AS ENUM ('NOTICE', 'EXPLAINED', 'HR_NOTIFIED', 'NOT_APPLICABLE');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'VIOLATION_REVIEW';

-- CreateTable
CREATE TABLE "violation_case" (
    "id" UUID NOT NULL,
    "kind" "ViolationKind" NOT NULL,
    "asset_id" UUID,
    "person_id" UUID,
    "open_key" TEXT,
    "detected_on" DATE NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "action" "ViolationAction",
    "action_on" DATE,
    "memo" TEXT,
    "acted_by" TEXT,
    "acted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "violation_case_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "violation_case_open_key_key" ON "violation_case"("open_key");

-- CreateIndex
CREATE INDEX "violation_case_detected_on_idx" ON "violation_case"("detected_on");

-- CreateIndex
CREATE INDEX "violation_case_resolved_at_idx" ON "violation_case"("resolved_at");

-- AddForeignKey
ALTER TABLE "violation_case" ADD CONSTRAINT "violation_case_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "violation_case" ADD CONSTRAINT "violation_case_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- 대상은 자산 또는 임직원 중 정확히 하나 — 수집 작업이 먼저 지키고 DB 가 받친다
ALTER TABLE "violation_case" ADD CONSTRAINT "violation_case_subject" CHECK (("asset_id" IS NULL) <> ("person_id" IS NULL));
