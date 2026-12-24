-- 정기 점검 반기 "비인가 무선 점검"(03-flows 26 "무선 AP · 비인가 무선 점검 줄", 03-decisions 13-320 · 리뷰 R-272).
-- 건수는 periodic_check.counts 에 남는다. 표 · 칸은 더하지 않는다.

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'WIRELESS_REVIEW';
