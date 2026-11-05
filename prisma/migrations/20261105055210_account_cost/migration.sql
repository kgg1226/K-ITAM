-- CreateEnum
CREATE TYPE "SoftwareType" AS ENUM ('saas', 'internal', 'package');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ContractCycle" AS ENUM ('annual', 'monthly', 'onetime');

-- CreateTable
CREATE TABLE "software" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "vendor" TEXT,
    "type" "SoftwareType" NOT NULL,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "software_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_tier" (
    "id" UUID NOT NULL,
    "software_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "seat_total" INTEGER,
    "unit_price" DECIMAL(14,2),
    "currency" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "license_tier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "software_account" (
    "id" UUID NOT NULL,
    "software_id" UUID NOT NULL,
    "tier_id" UUID,
    "person_id" UUID,
    "is_admin" BOOLEAN NOT NULL DEFAULT false,
    "consumes_seat" BOOLEAN NOT NULL DEFAULT true,
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "owner_id" UUID,
    "login_id" TEXT,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "software_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_account_access" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" TEXT,

    CONSTRAINT "shared_account_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "vendor" TEXT,
    "cycle" "ContractCycle" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "renew_date" DATE,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_target" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "asset_id" UUID,
    "software_id" UUID,

    CONSTRAINT "contract_target_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "paid_at" DATE NOT NULL,
    "amount_foreign" DECIMAL(14,2),
    "currency" TEXT,
    "fx_rate" DECIMAL(14,6),
    "fx_source" TEXT,
    "amount_krw" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_accrual" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "payment_id" UUID,
    "period" TEXT NOT NULL,
    "amount_krw" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_accrual_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "software_name_key" ON "software"("name");

-- CreateIndex
CREATE INDEX "software_type_idx" ON "software"("type");

-- CreateIndex
CREATE INDEX "license_tier_software_id_idx" ON "license_tier"("software_id");

-- CreateIndex
CREATE UNIQUE INDEX "license_tier_software_id_name_key" ON "license_tier"("software_id", "name");

-- CreateIndex
CREATE INDEX "software_account_software_id_tier_id_idx" ON "software_account"("software_id", "tier_id");

-- CreateIndex
CREATE INDEX "software_account_person_id_idx" ON "software_account"("person_id");

-- CreateIndex
CREATE INDEX "software_account_owner_id_idx" ON "software_account"("owner_id");

-- CreateIndex
CREATE INDEX "shared_account_access_account_id_recorded_at_idx" ON "shared_account_access"("account_id", "recorded_at");

-- CreateIndex
CREATE INDEX "shared_account_access_person_id_idx" ON "shared_account_access"("person_id");

-- CreateIndex
CREATE INDEX "contract_end_date_idx" ON "contract"("end_date");

-- CreateIndex
CREATE INDEX "contract_renew_date_idx" ON "contract"("renew_date");

-- CreateIndex
CREATE INDEX "contract_target_asset_id_idx" ON "contract_target"("asset_id");

-- CreateIndex
CREATE INDEX "contract_target_software_id_idx" ON "contract_target"("software_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_target_contract_id_asset_id_key" ON "contract_target"("contract_id", "asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_target_contract_id_software_id_key" ON "contract_target"("contract_id", "software_id");

-- CreateIndex
CREATE INDEX "payment_contract_id_paid_at_idx" ON "payment"("contract_id", "paid_at");

-- CreateIndex
CREATE INDEX "payment_paid_at_idx" ON "payment"("paid_at");

-- CreateIndex
CREATE INDEX "cost_accrual_period_idx" ON "cost_accrual"("period");

-- CreateIndex
CREATE UNIQUE INDEX "cost_accrual_contract_id_period_key" ON "cost_accrual"("contract_id", "period");

-- AddForeignKey
ALTER TABLE "license_tier" ADD CONSTRAINT "license_tier_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_tier_id_fkey" FOREIGN KEY ("tier_id") REFERENCES "license_tier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_account_access" ADD CONSTRAINT "shared_account_access_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "software_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_account_access" ADD CONSTRAINT "shared_account_access_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_target" ADD CONSTRAINT "contract_target_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_target" ADD CONSTRAINT "contract_target_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_target" ADD CONSTRAINT "contract_target_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_accrual" ADD CONSTRAINT "cost_accrual_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_accrual" ADD CONSTRAINT "cost_accrual_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ────────────────────────────────────────────────────────────────
-- Prisma 스키마 문법으로 선언할 수 없는 제약. 여기서 직접 건다.
-- docs/implementation/step-4.md 4-A, docs/rulebook/02-data.md.
-- ────────────────────────────────────────────────────────────────

-- 계약 대상은 자산이거나 소프트웨어다. 둘 다이거나 둘 다 아닌 행을 만들지 않는다.
ALTER TABLE "contract_target"
  ADD CONSTRAINT "contract_target_one_kind"
  CHECK (("asset_id" IS NULL) <> ("software_id" IS NULL));

-- 공용계정은 보유자가 없고, 개인 계정은 보유자가 있다.
ALTER TABLE "software_account"
  ADD CONSTRAINT "software_account_shared_person"
  CHECK (("is_shared" AND "person_id" IS NULL) OR (NOT "is_shared" AND "person_id" IS NOT NULL));

-- 좌석 수는 음수가 될 수 없다. NULL 은 "좌석 개념이 없음" 이므로 허용한다.
ALTER TABLE "license_tier"
  ADD CONSTRAINT "license_tier_seat_total_nonneg"
  CHECK ("seat_total" IS NULL OR "seat_total" >= 0);

-- 계약 기간이 거꾸로 된 행을 만들지 않는다.
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_period_order"
  CHECK ("end_date" >= "start_date");

-- 월 환산의 period 는 YYYY-MM 이다. 13월이나 2026-1 을 넣지 못하게 막는다.
ALTER TABLE "cost_accrual"
  ADD CONSTRAINT "cost_accrual_period_format"
  CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

-- 통화는 ISO 4217 세 자리 대문자다.
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_currency_iso" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "payment"
  ADD CONSTRAINT "payment_currency_iso" CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$');
ALTER TABLE "license_tier"
  ADD CONSTRAINT "license_tier_currency_iso" CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$');

-- 금액은 음수가 될 수 없다. 환불은 별도 결제 행이 아니라 note 로 적는다.
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_amount_nonneg" CHECK ("amount" >= 0);
ALTER TABLE "license_tier"
  ADD CONSTRAINT "license_tier_unit_price_nonneg"
  CHECK ("unit_price" IS NULL OR "unit_price" >= 0);

-- 회수 대기 조회용. 퇴사자가 들고 있는 활성 계정만 본다.
CREATE INDEX "software_account_active_person"
  ON "software_account" ("person_id") WHERE "status" = 'ACTIVE';
