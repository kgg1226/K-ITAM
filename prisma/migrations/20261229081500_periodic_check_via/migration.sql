-- 정기 점검 자동 완료의 출처(03-decisions 13-385 · 리뷰 R-317)
CREATE TYPE "PeriodicCheckVia" AS ENUM ('AUDIT', 'NETWORK_MAP', 'TRAINING_IMPORT');

ALTER TABLE "periodic_check" ADD COLUMN "via" "PeriodicCheckVia";

-- 기존 교육 이수 자동 기록 — 변경 이력 `PERIODIC_CHECK` 의 `after.via = "import"` 로 식별한다(02-data-model `periodic_check.via`)
UPDATE "periodic_check" AS pc
SET "via" = 'TRAINING_IMPORT'
FROM "change_log" AS cl
WHERE cl."entity" = 'periodic_check'
  AND cl."entity_id" = pc."id"::text
  AND cl."after"->>'via' = 'import';
