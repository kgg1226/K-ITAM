-- 외화 계약의 월 환산을 만들려면 환율이 필요하다. 월 환산은 원화 칸이다.
-- 환율 고정 시점은 계약 종류마다 다르고 연간 계약은 갱신일 기준이다 — 02-data-model.

ALTER TABLE "contract" ADD COLUMN "fx_rate" DECIMAL(14,6);
ALTER TABLE "contract" ADD COLUMN "fx_source" TEXT;

-- 환율은 0 보다 커야 한다. 0 이면 월 환산이 전부 0 이 된다.
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_fx_rate_positive"
  CHECK ("fx_rate" IS NULL OR "fx_rate" > 0);

-- 원화 계약에 환율을 적을 이유가 없다. 적혀 있으면 어느 쪽이 맞는지 알 수 없다.
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_krw_no_fx"
  CHECK ("currency" = 'KRW' AND "fx_rate" IS NULL OR "currency" <> 'KRW');

-- 한국수출입은행 공시 매매기준율을 날마다 모아 둔다.
CREATE TABLE "fx_rate" (
  "id"           UUID         NOT NULL,
  "date"         DATE         NOT NULL,
  "currency"     TEXT         NOT NULL,
  "rate"         DECIMAL(14,6) NOT NULL,
  "source"       TEXT         NOT NULL,
  "collected_at" TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fx_rate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "fx_rate_date_currency_key" ON "fx_rate" ("date", "currency");
CREATE INDEX "fx_rate_currency_date_idx" ON "fx_rate" ("currency", "date");

ALTER TABLE "fx_rate" ADD CONSTRAINT "fx_rate_positive" CHECK ("rate" > 0);
ALTER TABLE "fx_rate" ADD CONSTRAINT "fx_rate_currency_iso" CHECK ("currency" ~ '^[A-Z]{3}$');
