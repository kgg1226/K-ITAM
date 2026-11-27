-- 계약 개월 수(02-data-model contract.months, 03-decisions 13-1, 리뷰 R-34). 월 환산은 계약 금액을 이 수로 나눈다.
-- AlterTable
ALTER TABLE "contract" ADD COLUMN "months" INTEGER;

-- 이미 있는 계약은 자동값으로 채운다 — modules/cost/rules.ts autoContractMonths 와 같은 규칙:
-- 시작일부터 종료일 다음 날까지 꽉 찬 달 수(내림), 적어도 1. 달 끝은 그 달 마지막 날로 맞춘다 —
-- PostgreSQL 의 date + interval 'n months' 가 그렇게 센다(1월 31일 + 1달 = 2월 28 · 29일).
-- 월 환산(cost_accrual)은 여기서 건드리지 않는다. 결제가 붙은 달을 남기는 규칙이 service 에 있으므로
-- scripts/contract-months-rebuild.ts 가 service 함수로 다시 만든다.
UPDATE "contract" AS c
SET "months" = GREATEST(
  1,
  s.n - CASE WHEN (c."start_date" + make_interval(months => s.n))::date > c."end_date" + 1 THEN 1 ELSE 0 END
)
FROM (
  SELECT "id",
    ((EXTRACT(YEAR FROM "end_date" + 1) * 12 + EXTRACT(MONTH FROM "end_date" + 1))
      - (EXTRACT(YEAR FROM "start_date") * 12 + EXTRACT(MONTH FROM "start_date")))::int AS n
  FROM "contract"
) AS s
WHERE c."id" = s."id";

ALTER TABLE "contract" ALTER COLUMN "months" SET NOT NULL;

-- 1 이상이다. 상한(날짜가 걸친 달 수)은 날짜에 달려 service 가 본다.
ALTER TABLE "contract" ADD CONSTRAINT "contract_months_positive" CHECK ("months" >= 1);
