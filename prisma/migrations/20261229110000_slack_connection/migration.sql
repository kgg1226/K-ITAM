-- Slack 발송 채널 연결(02-data-model `slack_connection`, 03-decisions 13-389 · 리뷰 R-326)
-- sealed 는 봇 토큰의 암호문(AES-256-GCM, 키는 DATA_ENCRYPTION_KEY) — 평문을 두지 않는다
CREATE TABLE "slack_connection" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "sealed" TEXT NOT NULL,
    "token_tail" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "channel_name" TEXT NOT NULL,
    "saved_at" TIMESTAMP(3) NOT NULL,
    "saved_by" TEXT,

    CONSTRAINT "slack_connection_pkey" PRIMARY KEY ("id")
);
