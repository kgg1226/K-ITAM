-- 알림 메신저 선택(03-decisions 13-281, 리뷰 R-234). 기존 설치는 Slack 으로 이어 가고, 넣어 둔 Slack 주소(slack_webhook_url)도 그대로 쓴다.
-- 주소 열은 이름을 바꾸지 않는다 — 코드에서 messengerWebhookUrl 로 부른다(05-operations "배포" — 이름 바꾸기는 운영 뒤 두 번에 나눈다).
CREATE TYPE "Messenger" AS ENUM ('NONE', 'SLACK', 'TEAMS', 'GOOGLE_CHAT');

ALTER TABLE "app_setting" ADD COLUMN "messenger" "Messenger" NOT NULL DEFAULT 'SLACK';
