-- 리뷰 R-38 — 플랜 단가 기준 비용(03-decisions 13-121 ~ 13-126, 02-data-model "license_plan" isDefault · "plan_seat_month").
--
-- 1. license_plan.is_default — 기본 플랜. 소프트웨어마다 하나(부분 유니크, Prisma 로 적을 수 없어 여기에 둔다).
-- 2. plan_seat_month — 단가 플랜의 달별 좌석 · 단가(account 의 표, 원화 없음, 지우지 않음).
-- 3. 데이터 — 플랜 없는 소프트웨어마다 기본 플랜(상한 · 단가 없음)을 만들고, 그 소프트웨어의 플랜 없는 계정을 이어 좌석을 켠다(13-123).
--    상한 · 단가가 없어 비용은 바뀌지 않는다(DB 시험 "마이그레이션 전후 대시보드 월 환산 같음"). 플랜이 이미 있는 소프트웨어의
--    플랜 없는 계정(관리 전용)은 건드리지 않는다.

-- AlterTable
ALTER TABLE "license_plan" ADD COLUMN     "is_default" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "plan_seat_month" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "software_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "seat_cap" INTEGER,
    "seats_used" INTEGER NOT NULL,
    "unit_price" DECIMAL(14,2),
    "unit_price_months" INTEGER,
    "currency" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plan_seat_month_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plan_seat_month_software_id_period_idx" ON "plan_seat_month"("software_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "plan_seat_month_plan_id_period_key" ON "plan_seat_month"("plan_id", "period");

-- AddForeignKey
ALTER TABLE "plan_seat_month" ADD CONSTRAINT "plan_seat_month_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "license_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_seat_month" ADD CONSTRAINT "plan_seat_month_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 칸 검사 — 쓰는 좌석은 0 이상, 상한은 비거나 0 이상, 달은 YYYY-MM. 단가와 단가 기준은 license_plan 과 같은 규칙(짝 · 고를 수 있는 기준).
ALTER TABLE "plan_seat_month" ADD CONSTRAINT "plan_seat_month_seats_valid"
  CHECK ("seats_used" >= 0 AND ("seat_cap" IS NULL OR "seat_cap" >= 0));
ALTER TABLE "plan_seat_month" ADD CONSTRAINT "plan_seat_month_period_format"
  CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "plan_seat_month" ADD CONSTRAINT "plan_seat_month_unit_price_months_valid"
  CHECK ("unit_price_months" IS NULL OR "unit_price_months" IN (1, 3, 6, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120));
ALTER TABLE "plan_seat_month" ADD CONSTRAINT "plan_seat_month_unit_price_months_paired"
  CHECK (("unit_price" IS NULL) = ("unit_price_months" IS NULL));

-- 기본 플랜은 소프트웨어마다 하나.
CREATE UNIQUE INDEX "license_plan_one_default" ON "license_plan"("software_id") WHERE "is_default";

-- ── 데이터(13-123) ──────────────────────────────────────────────
-- R38-DATA-START
INSERT INTO "license_plan" ("id", "software_id", "name", "is_default", "order", "version", "created_at", "updated_at")
SELECT gen_random_uuid(), s."id", '기본 플랜', true, 0, 0, now(), now()
FROM "software" s
WHERE NOT EXISTS (SELECT 1 FROM "license_plan" p WHERE p."software_id" = s."id");

UPDATE "software_account" a
SET "plan_id" = p."id", "consumes_seat" = true
FROM "license_plan" p
WHERE p."software_id" = a."software_id" AND p."is_default" AND a."plan_id" IS NULL;
-- R38-DATA-END
