-- 리뷰 R-62 — 관리자 설정 › 알림 · Slack 의 "Slack 주소"(03-decisions 13-147, 02-data-model "app_setting" slackWebhookUrl).
-- 빈 값 허용. 서버 설정 SLACK_WEBHOOK_URL 이 있으면 그것이 먼저다. 기존 설치본은 비어 있어 지금처럼 서버 설정만 쓴다.

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN     "slack_webhook_url" TEXT;
