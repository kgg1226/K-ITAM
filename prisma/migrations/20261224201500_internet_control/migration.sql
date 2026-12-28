-- 인터넷 접속 통제 대상 PC 식별 · 분기 확인(03-flows 26 "인터넷 접속 통제 확인 줄", 03-decisions 13-322 · 리뷰 R-274).
-- 대상 기준 두 칸(기본 꺼짐)과 분기 업무 하나. 대상 단말은 저장하지 않는다 — 직무 · 권한 · 사용자에서 그때 계산한다.

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'INTERNET_CONTROL_REVIEW';

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN "internet_control_key_roles" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "internet_control_exporters" BOOLEAN NOT NULL DEFAULT false;
