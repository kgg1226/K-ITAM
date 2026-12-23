-- 정기 점검 대상 판정 기록(02-data-model, 03-decisions 13-346 · 리뷰 R-278).
-- 매일 00:05(KST) 작업 check-targets 가 대상이 없는 업무만 last_absent_at 을 덮어쓴다 — 대상이 이번 기간 안에 생기면 다음 기간부터 줄이 보인다.
-- 처음에는 비어 있다 — 지금 대상이 있는 업무는 그대로 보인다(채워 넣지 않는다, 13-346 ④).

-- CreateTable
CREATE TABLE "periodic_check_target" (
    "task" "PeriodicCheckTask" NOT NULL,
    "last_absent_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "periodic_check_target_pkey" PRIMARY KEY ("task")
);
