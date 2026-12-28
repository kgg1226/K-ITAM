-- 리뷰 R-267 · 03-decisions 13-315 — 배포 기록의 버전 칸 · 공개 버전 목록 확인 상태(줄 하나)

-- AlterTable
ALTER TABLE "deploy_record" ADD COLUMN     "version" VARCHAR(32);

-- CreateTable
CREATE TABLE "release_check" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "checked_at" TIMESTAMP(3) NOT NULL,
    "ok_at" TIMESTAMP(3),
    "fail_since" TIMESTAMP(3),
    "releases" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "release_check_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "release_check_single" CHECK ("id" = 1)
);
