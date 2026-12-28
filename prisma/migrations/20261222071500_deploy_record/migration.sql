-- 운영 배포 기록(02-data-model "deploy_record", 03-decisions 13-304 · 리뷰 R-258).
-- 기록 표다 — 앱 역할은 INSERT · SELECT 만(deploy/ops/db-roles.sh 가 붙인다, 13-268). 보관 3년이 지나면 변경 이력 정리 작업이
-- 정리 함수 ledger_purge_log 로 함께 지운다 — 함수의 허용 목록에 이 표를 더한다(나머지 규칙은 20261219070000_log_purge_function 그대로).

-- CreateEnum
CREATE TYPE "DeployResult" AS ENUM ('OK', 'FAIL');

-- CreateEnum
CREATE TYPE "DeployStage" AS ENUM ('ROLES', 'MIGRATE', 'HEALTH', 'NGINX');

-- CreateTable
CREATE TABLE "deploy_record" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "commit" TEXT NOT NULL,
    "pr" INTEGER,
    "result" "DeployResult" NOT NULL,
    "restored" BOOLEAN NOT NULL DEFAULT false,
    "stage" "DeployStage",

    CONSTRAINT "deploy_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "deploy_record_at_idx" ON "deploy_record"("at");

-- 정리 함수 — 허용 목록에 deploy_record(3년)를 더한다. 소유 · 권한(SECURITY DEFINER · REVOKE FROM PUBLIC · 앱 역할 EXECUTE)은 그대로 남는다
CREATE OR REPLACE FUNCTION "ledger_purge_log"("p_table" TEXT, "p_before" TIMESTAMP(3))
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  n BIGINT;
  keep INTERVAL;
BEGIN
  IF "p_before" IS NULL THEN
    RAISE EXCEPTION 'ledger_purge_log: 기준 시각이 없다' USING ERRCODE = '22004';
  END IF;
  keep := CASE "p_table"
    WHEN 'asset_event' THEN INTERVAL '3 years'
    WHEN 'change_log' THEN INTERVAL '3 years'
    WHEN 'login_log' THEN INTERVAL '1 year'
    WHEN 'deploy_record' THEN INTERVAL '3 years'
  END;
  IF keep IS NOT NULL AND "p_before" > (now() AT TIME ZONE 'UTC') - keep + INTERVAL '1 day' THEN
    RAISE EXCEPTION 'ledger_purge_log: 보관 기간(%) 안의 기록은 지우지 않는다(%)', keep, "p_table" USING ERRCODE = '22023';
  END IF;
  IF "p_table" = 'asset_event' THEN
    DELETE FROM public."asset_event" WHERE "occurred_at" < "p_before";
  ELSIF "p_table" = 'change_log' THEN
    DELETE FROM public."change_log" WHERE "at" < "p_before" AND right("type", 6) <> '_PURGE';
  ELSIF "p_table" = 'login_log' THEN
    DELETE FROM public."login_log" WHERE "at" < "p_before";
  ELSIF "p_table" = 'deploy_record' THEN
    DELETE FROM public."deploy_record" WHERE "at" < "p_before";
  ELSE
    RAISE EXCEPTION 'ledger_purge_log: 정리할 수 없는 표(%)', "p_table" USING ERRCODE = '42501';
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$fn$;
