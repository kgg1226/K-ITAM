-- 개인정보 접속기록(02-data-model "pi_access_log", 03-flows 36, 03-decisions 13-289 · 리뷰 R-243).
-- 기록 표다 — 앱 역할은 INSERT · SELECT 만(deploy/ops/db-roles.sh 가 붙인다, 13-268). 보관 1년이 지나면 core 의 정리 작업
-- pi-access-cleanup 이 정리 함수 ledger_purge_log 로 지운다 — 함수의 허용 목록에 이 표를 더한다(나머지 규칙은 20261222071500_deploy_record 그대로).

-- CreateEnum
CREATE TYPE "PiAccessKind" AS ENUM ('PEOPLE_LIST', 'PERSON_DETAIL', 'EXPORT');

-- CreateEnum
CREATE TYPE "PiExportReason" AS ENUM ('AUDIT', 'HR', 'ASSET_AUDIT', 'OTHER');

-- CreateTable
CREATE TABLE "pi_access_log" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" TEXT NOT NULL,
    "kind" "PiAccessKind" NOT NULL,
    "person_id" UUID,
    "scope" VARCHAR(200),
    "reason" "PiExportReason",
    "memo" VARCHAR(500),
    "change_log_id" UUID,

    CONSTRAINT "pi_access_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pi_access_log_at_idx" ON "pi_access_log"("at");

-- CreateIndex
CREATE INDEX "pi_access_log_user_id_kind_at_idx" ON "pi_access_log"("user_id", "kind", "at");


-- 내보내기만 사유가 있고, 기타는 메모가 비어 있지 않다(03-flows 36 — service 도 막지만 DB 가 한 번 더)
ALTER TABLE "pi_access_log" ADD CONSTRAINT "pi_access_log_reason_check"
  CHECK ((("kind" = 'EXPORT') = ("reason" IS NOT NULL)) AND ("reason" IS DISTINCT FROM 'OTHER' OR btrim(coalesce("memo", '')) <> ''));

-- 정리 함수 — 허용 목록에 pi_access_log(1년)를 더한다. 소유 · 권한(SECURITY DEFINER · REVOKE FROM PUBLIC · 앱 역할 EXECUTE)은 그대로 남는다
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
    WHEN 'pi_access_log' THEN INTERVAL '1 year'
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
  ELSIF "p_table" = 'pi_access_log' THEN
    DELETE FROM public."pi_access_log" WHERE "at" < "p_before";
  ELSE
    RAISE EXCEPTION 'ledger_purge_log: 정리할 수 없는 표(%)', "p_table" USING ERRCODE = '42501';
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$fn$;
