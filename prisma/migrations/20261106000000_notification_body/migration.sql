-- 알림 본문과 재시도 시각. kind·targetId 만으로는 알린 그때의 내용이 남지 않는다 —
-- 계약이 해지되거나 자산이 폐기되면 화면에서 다시 조립할 거리가 사라진다.
ALTER TABLE "notification_log"
  ADD COLUMN "title" text NOT NULL DEFAULT '',
  ADD COLUMN "body" text NOT NULL DEFAULT '',
  ADD COLUMN "dedupe_key" text,
  ADD COLUMN "next_try_at" timestamp(3);  -- 룰북 02-data: 시각은 DateTime(timestamp) 으로 둔다

-- 기본값은 기존 행을 위한 것이다. 앞으로는 반드시 적는다.
ALTER TABLE "notification_log" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "notification_log" ALTER COLUMN "body" DROP DEFAULT;

-- 스케줄러가 두 번 돌거나 배포 중 두 컨테이너가 겹쳐도 알림은 한 번만 간다.
-- 잠금이 풀린 틈을 DB 가 막는다.
CREATE UNIQUE INDEX "notification_dedupe"
  ON "notification_log" ("dedupe_key") WHERE "dedupe_key" IS NOT NULL;

-- 보낼 것을 집는 질의가 쓰는 색인.
CREATE INDEX "notification_pending"
  ON "notification_log" ("result", "next_try_at");
