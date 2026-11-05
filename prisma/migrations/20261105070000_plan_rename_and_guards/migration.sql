-- 단계 4-A 리뷰 반영과 용어 변경. 테이블이 전부 0행인 시점에 돌린다.
-- 왜 이렇게 하는지는 docs/implementation/step-4.md 와 docs/design/02-data-model.md 에 적었다.

-- ── 1. license_tier → license_plan ────────────────────────────────
-- "등급" 은 CIA 등급과 섞인다. 화면·문서·테이블을 모두 "플랜" 으로 통일한다.
ALTER TABLE "license_tier" RENAME TO "license_plan";
ALTER TABLE "license_plan" RENAME CONSTRAINT "license_tier_pkey" TO "license_plan_pkey";
ALTER TABLE "license_plan" RENAME CONSTRAINT "license_tier_software_id_fkey" TO "license_plan_software_id_fkey";
ALTER TABLE "license_plan" RENAME CONSTRAINT "license_tier_seat_total_nonneg" TO "license_plan_seat_total_nonneg";
ALTER TABLE "license_plan" RENAME CONSTRAINT "license_tier_currency_iso" TO "license_plan_currency_iso";
ALTER TABLE "license_plan" RENAME CONSTRAINT "license_tier_unit_price_nonneg" TO "license_plan_unit_price_nonneg";
ALTER INDEX "license_tier_software_id_name_key" RENAME TO "license_plan_software_id_name_key";
-- 유니크의 선두 칼럼과 겹쳐 쓰이지 않는 인덱스였다.
DROP INDEX "license_tier_software_id_idx";

ALTER TABLE "software_account" RENAME COLUMN "tier_id" TO "plan_id";
ALTER INDEX "software_account_software_id_tier_id_idx" RENAME TO "software_account_software_id_plan_id_idx";

-- ── 2. 계정이 "같은 소프트웨어의" 플랜만 가리키게 한다 ─────────────
-- 단일 외래키로는 다른 소프트웨어의 플랜을 가리킬 수 있다. 그러면 좌석 집계가
-- 엉뚱한 소프트웨어에 붙어 어느 쪽 화면에서도 숫자가 맞지 않는다.
ALTER TABLE "license_plan" ADD CONSTRAINT "license_plan_id_software_id_key" UNIQUE ("id", "software_id");
ALTER TABLE "software_account" DROP CONSTRAINT "software_account_tier_id_fkey";
ALTER TABLE "software_account"
  ADD CONSTRAINT "software_account_plan_id_software_id_fkey"
  FOREIGN KEY ("plan_id", "software_id") REFERENCES "license_plan"("id", "software_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── 3. 공용계정 책임자는 상시 1명 ──────────────────────────────────
-- 03-flows 11. 개인 계정에는 책임자 칸을 쓰지 않는다.
ALTER TABLE "software_account"
  ADD CONSTRAINT "software_account_shared_owner"
  CHECK (("is_shared" AND "owner_id" IS NOT NULL) OR (NOT "is_shared" AND "owner_id" IS NULL));

-- ── 4. 좌석을 쓴다고 적으려면 플랜을 밝힌다 ────────────────────────
-- 플랜 없이 consumes_seat 가 켜지면 묶을 플랜이 없어 어느 좌석 바에도 나타나지 않는다.
-- 10석을 다 썼다고 보이는데 실제로는 11명이 쓰는 상태가 된다.
ALTER TABLE "software_account"
  ADD CONSTRAINT "software_account_seat_needs_plan"
  CHECK (NOT "consumes_seat" OR "plan_id" IS NOT NULL);

-- ── 5. 같은 사람이 같은 플랜을 두 번 갖지 않는다 ───────────────────
-- 라이선스 수량을 한 사람이 둘 차지하는 일을 막는다. 다른 플랜 둘(풀 + 뷰어)은 허용한다.
-- person_id 가 NULL 인 공용계정은 유니크에 걸리지 않는다.
CREATE UNIQUE INDEX "software_account_one_per_plan"
  ON "software_account" ("software_id", "person_id", "plan_id")
  WHERE "status" <> 'CLOSED';

-- ── 6. 공용계정 접근자 기록에 기록자를 비울 수 없다 ────────────────
-- 이 표의 존재 이유가 ISMS-P 2.5.2 책임추적성이다.
ALTER TABLE "shared_account_access" ALTER COLUMN "recorded_by" SET NOT NULL;

-- ── 7. 소프트웨어 종류 인덱스 제거 ─────────────────────────────────
-- 수십 행 테이블이고 목록은 전건 조회다. 쓰이지 않는다.
DROP INDEX "software_type_idx";

-- ── 8. enum 값을 SCREAMING_SNAKE 로 ───────────────────────────────
-- 룰북 02·06 의 이름 규칙. 데이터가 쌓이기 전에 바꾼다.
ALTER TYPE "SoftwareType" RENAME VALUE 'saas' TO 'SAAS';
ALTER TYPE "SoftwareType" RENAME VALUE 'internal' TO 'INTERNAL';
ALTER TYPE "SoftwareType" RENAME VALUE 'package' TO 'PACKAGE';
ALTER TYPE "ContractCycle" RENAME VALUE 'annual' TO 'ANNUAL';
ALTER TYPE "ContractCycle" RENAME VALUE 'monthly' TO 'MONTHLY';
ALTER TYPE "ContractCycle" RENAME VALUE 'onetime' TO 'ONETIME';

-- ── 9. 중도 해지 ───────────────────────────────────────────────────
-- 계약을 지우는 대신 해지일을 적는다. 결제 기록과 해지 전 월 환산이 그대로 남고,
-- 다음 달부터 월 환산이 0 이 된다.
ALTER TABLE "contract" ADD COLUMN "terminated_at" DATE;
CREATE INDEX "contract_terminated_at_idx" ON "contract" ("terminated_at");

-- ── 10. 원화에는 소수점을 두지 않는다 ──────────────────────────────
-- 2자리를 두면 83,333.33 같은 값이 저장되어 월 환산 12행 합계가 계약 금액과 어긋난다.
ALTER TABLE "payment" ALTER COLUMN "amount_krw" TYPE DECIMAL(14,0);
ALTER TABLE "cost_accrual" ALTER COLUMN "amount_krw" TYPE DECIMAL(14,0);

-- ── 11. 월 환산이 "같은 계약의" 결제만 가리키게 한다 ───────────────
-- 그리고 RESTRICT 로 둬 월 환산이 물고 있는 결제가 지워지지 않게 한다.
-- SetNull 이면 "이 행은 남긴다" 는 표시가 조용히 풀려, 그 뒤 계약 삭제로 함께 사라졌다.
ALTER TABLE "payment" ADD CONSTRAINT "payment_id_contract_id_key" UNIQUE ("id", "contract_id");
ALTER TABLE "cost_accrual" DROP CONSTRAINT "cost_accrual_payment_id_fkey";
ALTER TABLE "cost_accrual"
  ADD CONSTRAINT "cost_accrual_payment_id_contract_id_fkey"
  FOREIGN KEY ("payment_id", "contract_id") REFERENCES "payment"("id", "contract_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "cost_accrual_payment_id_idx" ON "cost_accrual" ("payment_id");

-- ── 12. 외화를 적었으면 통화와 환율도 적는다 ───────────────────────
-- 환율 API 를 붙이지 않는 대신 사람이 적기로 했으므로, 비면 근거를 소명할 길이 없다.
ALTER TABLE "payment"
  ADD CONSTRAINT "payment_foreign_needs_rate"
  CHECK ("amount_foreign" IS NULL OR ("currency" IS NOT NULL AND "fx_rate" IS NOT NULL));

-- ── 13. 첨부의 외래키 ──────────────────────────────────────────────
-- 자산 첨부는 SetNull 이었다. 자산을 지우면 주인 없는 행이 남는다.
ALTER TABLE "attachment" DROP CONSTRAINT "attachment_asset_id_fkey";
ALTER TABLE "attachment"
  ADD CONSTRAINT "attachment_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
-- 계약 첨부는 contract 테이블이 없어 맨 uuid 칸으로 있었다. 이제 걸 수 있다.
ALTER TABLE "attachment"
  ADD CONSTRAINT "attachment_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "attachment_contract_id_idx" ON "attachment" ("contract_id");
