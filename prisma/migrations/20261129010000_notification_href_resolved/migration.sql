-- 알림을 누르면 갈 곳 · 일이 끝난 시각(02-data-model notification_log, 03-decisions 13-28 · 13-29, 단계 U-12h 둘째 PR).
-- 예전 알림은 둘 다 비어 있다 — 누르면 지금처럼 펼쳐 읽고, 할 일 알림은 읽었으면 처리 완료로 본다(03-flows 17).
-- AlterTable
ALTER TABLE "notification_log" ADD COLUMN     "href" TEXT,
ADD COLUMN     "resolved_at" TIMESTAMP(3);

-- 끝낸 일의 알림을 찾는다(resolveNotices — 종류 · 대상).
-- CreateIndex
CREATE INDEX "notification_target" ON "notification_log"("kind", "target_id");
