-- 알림함과 받는 계정(묶음 E, 03-flows 17 · 03-decisions 5-2 · E-1~E-7, 02-data-model).
-- 표와 칸을 **더하기만** 한다 — 이름을 바꾸거나 지우는 문장이 없다(05-operations "배포", R-19). 구 이미지도 이 스키마에서 돈다.
-- user 표에는 손대지 않는다. user_id 는 외래 키 없이 user.id 를 적는다 — user 는 Better Auth 가 다시 만드는 표다.

-- 1 · Slack 으로도 보낼 종류의 목록. 설정 값 한 곳에 두고 코드는 이것을 읽는다(5-2 의 기본 5종).
ALTER TABLE "app_setting" ALTER COLUMN "notify_channels" SET DEFAULT '{"slack":["LOST_REPORTED","WIPE_REQUIRED","AUDIT_ESCALATED","IP_BLOCKED","NEW_DEVICE"]}';

--     이미 있는 설정 줄은 비어 있던 값({})만 기본 5종으로 채운다. 누가 고친 값은 건드리지 않는다.
UPDATE "app_setting"
   SET "notify_channels" = '{"slack":["LOST_REPORTED","WIPE_REQUIRED","AUDIT_ESCALATED","IP_BLOCKED","NEW_DEVICE"]}'
 WHERE "notify_channels" = '{}'::jsonb;

-- 2 · 받는 계정. 알림 종류마다 시스템 운영자가 정한다. 한 줄도 없으면 시스템 운영자 전원이 받는다(E-4).
CREATE TABLE "notification_receiver" (
    "kind" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "assigned_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_receiver_pkey" PRIMARY KEY ("kind","user_id")
);

CREATE INDEX "notification_receiver_user_id_idx" ON "notification_receiver"("user_id");

-- 3 · 알림함. 받는 계정마다 한 줄, 읽은 시각(read_at)을 둔다(E-2).
CREATE TABLE "notification_inbox" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_inbox_pkey" PRIMARY KEY ("id")
);

--     목록은 늘 user_id 로 좁혀 읽는다(절대 규칙 7). 안 읽은 것 · 최신 순으로 읽는 길.
CREATE INDEX "notification_inbox_user_id_read_at_created_at_idx" ON "notification_inbox"("user_id", "read_at", "created_at");

--     한 알림이 한 계정의 알림함에 두 번 들어가지 않는다.
CREATE UNIQUE INDEX "notification_inbox_notification_id_user_id_key" ON "notification_inbox"("notification_id", "user_id");

--     알림이 1년 뒤 지워지면 알림함 줄도 함께 지워진다(05-operations "보관 기간 정리 작업").
ALTER TABLE "notification_inbox" ADD CONSTRAINT "notification_inbox_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification_log"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4 · 이미 쌓인 알림을 알림함에 넣는다. 지금까지 받는 계정을 정한 종류가 없으므로 시스템 운영자 전원이 받는다(E-4).
--     넣지 않으면 이 마이그레이션 전에 만든 알림은 아무의 알림함에도 보이지 않는다. 읽지 않은 것으로 둔다.
INSERT INTO "notification_inbox" ("id", "notification_id", "user_id", "read_at", "created_at")
SELECT gen_random_uuid(), n."id", u."id", NULL, n."created_at"
  FROM "notification_log" n
 CROSS JOIN "user" u
 WHERE u."role" = 'SUPERADMIN';
