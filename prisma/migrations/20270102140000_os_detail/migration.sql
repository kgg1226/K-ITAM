-- OS 상세 버전과 기록일(03-decisions 13-444 · 리뷰 R-414). 기존 자산은 채우지 않는다 — 연동한 PC 는 다음 수집에서 기록된다.
ALTER TABLE "asset" ADD COLUMN "os_detail" VARCHAR(60);
ALTER TABLE "asset" ADD COLUMN "os_detail_at" DATE;

-- 두 값은 함께 있거나 함께 비어 있다(02-data-model `asset.osDetailAt`)
ALTER TABLE "asset" ADD CONSTRAINT "asset_os_detail_at_check" CHECK (("os_detail" IS NULL) = ("os_detail_at" IS NULL));
