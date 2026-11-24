-- 설정 재편(단계 U-6) — 끈 알림 · 개인 설정 표와 "대신 받음" 칸(02-data-model notification_log · notification_mute · user_pref,
-- 03-flows 17, 05-questions U6-1).

-- AlterTable
ALTER TABLE "notification_log" ADD COLUMN     "fallback" TEXT NOT NULL DEFAULT 'NONE';

-- 대신 받은 이유는 셋뿐이다 — NONE(정해진 길로 받음) · NO_RECEIVER(받을 사람이 없음) · ALL_MUTED(모두 껐음)
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_fallback_check"
  CHECK ("fallback" IN ('NONE', 'NO_RECEIVER', 'ALL_MUTED'));

-- CreateTable
CREATE TABLE "notification_mute" (
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_mute_pkey" PRIMARY KEY ("user_id","kind")
);

-- CreateTable
CREATE TABLE "user_pref" (
    "user_id" TEXT NOT NULL,
    "dismissed_guides" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pref_pkey" PRIMARY KEY ("user_id")
);
