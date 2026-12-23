-- 정기 점검 연 1회 "주요 직무자 재검토"(03-flows 26 "주요 직무자 재검토 줄", 03-decisions 13-301 · 리뷰 R-255).
-- 주요 직무자는 저장하지 않는다 — 직무 점수에서 계산한다(7-2). 완료 때 건수는 periodic_check.counts 에 남는다.

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'KEY_ROLE_REVIEW';
