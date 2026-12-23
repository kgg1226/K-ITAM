-- 업무 도구 시트 자동 반영(03-flows 41 · 03-decisions 13-349 · 리뷰 R-293) — 연결 정보 · 수집 실행 · SKU ↔ 플랜 · 이메일 연결 기억 · 확인 필요,
-- 할당의 출처 칸 넷. 연결 정보는 암호문만(core/infra/secret-box).

-- CreateEnum
CREATE TYPE "SeatProvider" AS ENUM ('GOOGLE', 'MICROSOFT');

-- CreateEnum
CREATE TYPE "SeatUnmatchedReason" AS ENUM ('NO_PERSON', 'DUPLICATE');

-- AlterTable
ALTER TABLE "software_account" ADD COLUMN     "auto_missing_at" TIMESTAMP(3),
ADD COLUMN     "auto_off" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "auto_provider" "SeatProvider",
ADD COLUMN     "auto_synced_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "seat_sync_connection" (
    "provider" "SeatProvider" NOT NULL,
    "sealed" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "saved_at" TIMESTAMP(3) NOT NULL,
    "saved_by" TEXT,
    "missing" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "seat_sync_connection_pkey" PRIMARY KEY ("provider")
);

-- CreateTable
CREATE TABLE "seat_sync_run" (
    "id" UUID NOT NULL,
    "provider" "SeatProvider" NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "users" INTEGER NOT NULL DEFAULT 0,
    "assigned" INTEGER NOT NULL DEFAULT 0,
    "released" INTEGER NOT NULL DEFAULT 0,
    "kept" INTEGER NOT NULL DEFAULT 0,
    "unmatched" INTEGER NOT NULL DEFAULT 0,
    "missing" INTEGER NOT NULL DEFAULT 0,
    "over" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" TEXT,

    CONSTRAINT "seat_sync_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_sync_sku" (
    "provider" "SeatProvider" NOT NULL,
    "sku_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "assigned" INTEGER NOT NULL DEFAULT 0,
    "purchased" INTEGER,
    "last_seen_at" TIMESTAMP(3) NOT NULL,
    "plan_id" UUID,

    CONSTRAINT "seat_sync_sku_pkey" PRIMARY KEY ("provider","sku_key")
);

-- CreateTable
CREATE TABLE "seat_sync_email_link" (
    "email" TEXT NOT NULL,
    "person_id" UUID NOT NULL,
    "linked_by" TEXT,
    "linked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seat_sync_email_link_pkey" PRIMARY KEY ("email")
);

-- CreateTable
CREATE TABLE "seat_sync_unmatched" (
    "provider" "SeatProvider" NOT NULL,
    "email" TEXT NOT NULL,
    "sku_key" TEXT NOT NULL,
    "reason" "SeatUnmatchedReason" NOT NULL,
    "first_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seat_sync_unmatched_pkey" PRIMARY KEY ("provider","email","sku_key")
);

-- CreateIndex
CREATE INDEX "seat_sync_run_provider_started_at_idx" ON "seat_sync_run"("provider", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "seat_sync_sku_plan_id_key" ON "seat_sync_sku"("plan_id");

-- CreateIndex
CREATE INDEX "seat_sync_email_link_person_id_idx" ON "seat_sync_email_link"("person_id");

-- AddForeignKey
ALTER TABLE "seat_sync_sku" ADD CONSTRAINT "seat_sync_sku_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "license_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_sync_email_link" ADD CONSTRAINT "seat_sync_email_link_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;
