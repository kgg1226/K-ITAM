-- 자산의 개별 구매가 · 구매일(02-data-model asset, 03-decisions 7-3, 단계 U-7). 일회성 계약에 연동하지 않은 자산만 쓴다.
-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "purchase_price" BIGINT,
ADD COLUMN     "purchased_at" DATE;

-- 구매가는 0 이상이다 — 음수 구매가는 합계를 줄인다
ALTER TABLE "asset" ADD CONSTRAINT "asset_purchase_price_check" CHECK ("purchase_price" IS NULL OR "purchase_price" >= 0);
