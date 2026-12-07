-- 리뷰 R-99 — 하드웨어 감가상각 · 교체 예상가(03-decisions 13-187, 02-data-model "asset" noReplace · "classification" usefulLifeYears).
-- 교체 안 함: 켜면 재무 "교체 예상가" 에서만 뺀다. 기존 자산은 모두 false(교체함).
-- 내용연수(년): 1 ~ 20 정수, 비우면 상위를 물려받는다. 기존 분류는 비어 있다 — 감가상각은 자산의 eol_until 을 먼저 본다.

-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "no_replace" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "classification" ADD COLUMN     "useful_life_years" INTEGER;

-- 범위는 service 가 먼저 보고, DB 도 막는다(문법으로 선언할 수 없는 제약 — 02-data "부분 인덱스" 와 같은 길)
ALTER TABLE "classification" ADD CONSTRAINT "classification_useful_life_years_check"
  CHECK ("useful_life_years" IS NULL OR ("useful_life_years" BETWEEN 1 AND 20));
