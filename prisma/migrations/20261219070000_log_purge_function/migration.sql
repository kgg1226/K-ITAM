-- 기록 표 보관 기간 정리 함수. 인자 이름에 p_ 를 붙인다 — change_log 에 "before" 칸이 있어 이름이 겹친다.
-- (03-decisions 13-268, 리뷰 R-218). 스키마(표 · 칸)는 바뀌지 않는다.
--
-- 앱 역할은 기록 표 셋(asset_event · change_log · login_log)에 INSERT · SELECT 만 가진다(deploy/ops/db-roles.sh).
-- 보관 기간 정리는 이 함수 하나로만 지운다 — 마이그레이션을 돌리는 소유 역할이 만들고, SECURITY DEFINER 로 그 권한에서 돈다.
--   - 표 이름은 허용 목록 셋만. 그 밖은 거절(42501).
--   - 기준 시각(UTC, timestamp)보다 이른 줄만 지운다. change_log 의 정리 기록(type 이 `_PURGE` 로 끝남)은 지우지 않는다.
--   - search_path 를 고정한다 — 호출한 쪽이 같은 이름의 표 · 연산자를 앞에 끼워 넣지 못하게.
-- 앱 역할에 EXECUTE 를 주는 일은 db-roles.sh 가 한다(역할 이름이 설치마다 다르므로 마이그레이션에 적지 않는다).
CREATE FUNCTION "ledger_purge_log"("p_table" TEXT, "p_before" TIMESTAMP(3))
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  n BIGINT;
BEGIN
  IF "p_before" IS NULL THEN
    RAISE EXCEPTION 'ledger_purge_log: 기준 시각이 없다' USING ERRCODE = '22004';
  END IF;
  IF "p_table" = 'asset_event' THEN
    DELETE FROM public."asset_event" WHERE "occurred_at" < "p_before";
  ELSIF "p_table" = 'change_log' THEN
    DELETE FROM public."change_log" WHERE "at" < "p_before" AND right("type", 6) <> '_PURGE';
  ELSIF "p_table" = 'login_log' THEN
    DELETE FROM public."login_log" WHERE "at" < "p_before";
  ELSE
    RAISE EXCEPTION 'ledger_purge_log: 정리할 수 없는 표(%)', "p_table" USING ERRCODE = '42501';
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$fn$;

REVOKE ALL ON FUNCTION "ledger_purge_log"(TEXT, TIMESTAMP(3)) FROM PUBLIC;
