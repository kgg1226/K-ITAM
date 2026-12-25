-- 임직원 자동 반영(03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300). 연결 정보 표 seat_sync_connection 은 주인만 core 로 바뀌고 표는 그대로다 — 옮길 자료가 없다
-- CreateEnum
CREATE TYPE "PeopleSyncCheckReason" AS ENUM ('SUSPENDED', 'LEFT_ACTIVE');

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN     "people_sync_confirmed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "person" ADD COLUMN     "sync_created_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "people_sync_seen" (
    "provider" "SeatProvider" NOT NULL,
    "email" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL,
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "people_sync_seen_pkey" PRIMARY KEY ("provider","email")
);

-- CreateTable
CREATE TABLE "people_sync_excluded" (
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "excluded_at" TIMESTAMP(3) NOT NULL,
    "excluded_by" TEXT,

    CONSTRAINT "people_sync_excluded_pkey" PRIMARY KEY ("email")
);

-- CreateTable
CREATE TABLE "people_sync_check" (
    "person_id" UUID NOT NULL,
    "reason" "PeopleSyncCheckReason" NOT NULL,
    "provider" "SeatProvider",
    "since" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "people_sync_check_pkey" PRIMARY KEY ("person_id")
);

-- CreateTable
CREATE TABLE "people_sync_run" (
    "id" UUID NOT NULL,
    "provider" "SeatProvider" NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),
    "ok" BOOLEAN NOT NULL,
    "users" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "flagged" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" TEXT,

    CONSTRAINT "people_sync_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "people_sync_run_provider_started_at_idx" ON "people_sync_run"("provider", "started_at");

-- AddForeignKey
ALTER TABLE "people_sync_check" ADD CONSTRAINT "people_sync_check_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

