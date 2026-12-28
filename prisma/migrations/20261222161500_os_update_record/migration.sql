-- 운영 서버 OS 업데이트 적용 기록 · 정기 점검 매월 줄(02-data-model "os_update_record", 03-decisions 13-312 · 리뷰 R-264).
-- 기록 표다 — 앱 역할은 INSERT · SELECT 만(deploy/ops/db-roles.sh 가 붙인다, 13-268). 한 해 열 몇 줄이라 정리 함수에 넣지 않는다.

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'SERVER_OS_UPDATE';

-- CreateEnum
CREATE TYPE "OsUpdateResult" AS ENUM ('OK', 'FAIL');

-- CreateTable
CREATE TABLE "os_update_record" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "from_version" VARCHAR(64) NOT NULL,
    "to_version" VARCHAR(64) NOT NULL,
    "result" "OsUpdateResult" NOT NULL,

    CONSTRAINT "os_update_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "os_update_record_at_idx" ON "os_update_record"("at");
