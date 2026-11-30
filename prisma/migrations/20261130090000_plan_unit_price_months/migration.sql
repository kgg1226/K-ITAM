-- 플랜 단가 기준(02-data-model license_plan.unitPriceMonths, 03-decisions 13-66, 리뷰 R-37).
-- 그 단가가 몇 달 치인가 — 월 1 · 분기 3 · 반기 6 · 연 12 · 2년 ~ 10년 24 ~ 120. 월 단가 = unit_price ÷ unit_price_months.
-- AlterTable
ALTER TABLE "license_plan" ADD COLUMN "unit_price_months" INTEGER;

-- 이미 있던 플랜의 단가는 기준 없는 참고값이었다(03-decisions 9-3). 월(1)로 채운다 — 틀린 줄은 플랜 수정에서 고친다.
UPDATE "license_plan" SET "unit_price_months" = 1 WHERE "unit_price" IS NOT NULL;

-- 고를 수 있는 개월 수만. 목록은 core/domain/plan-price.ts 의 PRICE_BASIS_MONTHS 와 같다 — 한쪽을 바꾸면 둘 다 바꾼다.
ALTER TABLE "license_plan" ADD CONSTRAINT "license_plan_unit_price_months_valid"
  CHECK ("unit_price_months" IS NULL OR "unit_price_months" IN (1, 3, 6, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120));

-- 단가와 짝이다 — 둘 다 있거나 둘 다 비어 있다.
ALTER TABLE "license_plan" ADD CONSTRAINT "license_plan_unit_price_months_paired"
  CHECK (("unit_price" IS NULL) = ("unit_price_months" IS NULL));
