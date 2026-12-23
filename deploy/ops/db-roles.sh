#!/bin/sh
# DB 접속 역할 셋(03-decisions 13-268, 리뷰 R-218 · 05-operations "환경과 비밀").
#
#   소유 역할  POSTGRES_USER     postgres 이미지가 처음 만든 초기 관리자. 마이그레이션 · 배포 전 덤프 · 복구만 쓴다
#   앱 역할    DB_APP_USER       app 컨테이너. 일반 표 조회 · 쓰기, 기록 표(asset_event · change_log · login_log ·
#                                deploy_record · os_update_record · pi_access_log)는 INSERT · SELECT 만. 보관 기간 정리는 정리 함수 ledger_purge_log 로만 지운다
#   백업 역할  DB_BACKUP_USER    backup 컨테이너. 읽기만(pg_read_all_data — 뒤에 생기는 표도 따로 GRANT 없이 읽는다)
#
#   sh ops/db-roles.sh env  <.env 파일>   앱 · 백업 역할 이름 · 비밀번호가 비어 있으면 채운다(비밀번호는 영숫자 48자).
#                                         이미 있는 값은 건드리지 않는다. 새 값은 화면에 찍지 않는다
#   sh ops/db-roles.sh sql                역할을 만들고(있으면 그대로) 비밀번호 · 권한을 맞추는 SQL 을 표준 출력으로.
#                                         소유 역할로 psql 에 표준 입력으로 넘긴다 — 비밀번호가 명령줄 · ps 에 보이지 않게
#
# 몇 번 돌려도 같다(배포마다 마이그레이션 앞 · 뒤에 돈다 — 앞은 backup 이 접속할 역할을, 뒤는 새 표의 권한을 맞춘다). 역할 이름 · 비밀번호는 설치마다
# 달라서 마이그레이션에 적지 않는다 — 마이그레이션 파일에 비밀번호가 남지 않게.
set -eu

name_ok() { printf '%s' "$1" | grep -Eq '^[a-z_][a-z0-9_]{0,62}$'; }
pw_ok() { printf '%s' "$1" | grep -Eq '^[A-Za-z0-9]{24,}$'; }

case "${1:-}" in
env)
  f=${2:?.env 파일}
  [ -f "$f" ] || { echo "$f 가 없다" >&2; exit 2; }
  get() { sed -n "s/^$1=//p" "$f" | tail -1; }
  put() { # $1=이름 $2=값 — 같은 권한의 새 파일로 바꿔 끼운다
    tmp=$(mktemp "$f.XXXXXX"); chmod 600 "$tmp"
    awk -v k="$1" -v v="$2" 'index($0, k "=") == 1 { print k "=" v; done = 1; next } { print } END { if (!done) print k "=" v }' "$f" > "$tmp"
    mv "$tmp" "$f"
  }
  gen() { LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 48; }
  [ -n "$(get DB_APP_USER)" ] || put DB_APP_USER ledger_app
  [ -n "$(get DB_BACKUP_USER)" ] || put DB_BACKUP_USER ledger_backup
  for k in DB_APP_PASSWORD DB_BACKUP_PASSWORD; do
    if [ -z "$(get "$k")" ]; then put "$k" "$(gen)"; echo "$k 를 만들어 .env 에 넣었다 — .env 오프라인 사본을 새로 만든다(05-operations \"백업\")"; fi
  done
  # 저장 비밀 암호화 키(05-operations "설치처 설정값", 리뷰 R-288) — base64 32바이트. 이미 있으면 그대로(바꾸면 저장한 접근 키를 못 연다)
  if [ -z "$(get DATA_ENCRYPTION_KEY)" ]; then
    put DATA_ENCRYPTION_KEY "$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
    echo "DATA_ENCRYPTION_KEY 를 만들어 .env 에 넣었다 — .env 오프라인 사본을 새로 만든다(05-operations \"백업\")"
  fi
  ;;
sql)
  db=${POSTGRES_DB:?}; owner=${POSTGRES_USER:?}
  app=${DB_APP_USER:?}; app_pw=${DB_APP_PASSWORD:?}
  bak=${DB_BACKUP_USER:?}; bak_pw=${DB_BACKUP_PASSWORD:?}
  for n in "$db" "$owner" "$app" "$bak"; do name_ok "$n" || { echo "역할 · DB 이름은 소문자 · 숫자 · _ 만 쓴다" >&2; exit 2; }; done
  for p in "$app_pw" "$bak_pw"; do pw_ok "$p" || { echo "앱 · 백업 역할 비밀번호는 영숫자 24자 이상(env.example)" >&2; exit 2; }; done
  [ "$app" != "$owner" ] && [ "$bak" != "$owner" ] && [ "$app" != "$bak" ] || { echo "소유 · 앱 · 백업 역할 이름은 서로 달라야 한다" >&2; exit 2; }
  cat <<SQL
-- 실패한 문장(비밀번호가 든)이 서버 로그에 남지 않게 이 세션만 문장 기록을 끈다(rotate-secret.sh 와 같다)
SET log_min_error_statement = 'panic';
SET log_statement = 'none';
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$app') THEN CREATE ROLE "$app" LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$bak') THEN CREATE ROLE "$bak" LOGIN; END IF;
END \$\$;
ALTER ROLE "$app" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$app_pw';
ALTER ROLE "$bak" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '$bak_pw';
GRANT CONNECT ON DATABASE "$db" TO "$app", "$bak";
GRANT USAGE ON SCHEMA public TO "$app", "$bak";
-- 앱: 일반 표 조회 · 쓰기 · 지우기, 일련번호
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "$app";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "$app";
-- 기록 표(셋 + 운영 배포 기록 deploy_record — 13-304 · 리뷰 R-258, 서버 OS 적용 기록 os_update_record — 13-312 · 리뷰 R-264, 개인정보 접속기록 pi_access_log — 13-289 · 리뷰 R-243)는 INSERT · SELECT 만(02-data-model "수정 · 삭제하지 않는다" 를 DB 가 막는다), 마이그레이션 기록은 소유 역할만,
-- 보관 기간 정리는 정리 함수로만. 첫 설치(빈 DB — 마이그레이션 전)에는 표 · 함수가 아직 없어 건너뛰고,
-- 마이그레이션 뒤 다시 돌 때 붙는다(deploy.sh 0 · 2)
DO \$\$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['asset_event', 'change_log', 'login_log', 'deploy_record', 'os_update_record', 'pi_access_log'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON public.%I FROM %I', t, '$app');
    END IF;
  END LOOP;
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    EXECUTE format('REVOKE ALL ON public._prisma_migrations FROM %I', '$app');
  END IF;
  IF to_regprocedure('public.ledger_purge_log(text, timestamp)') IS NOT NULL THEN
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.ledger_purge_log(text, timestamp) TO %I', '$app');
  END IF;
END \$\$;
-- 백업: 읽기만
GRANT pg_read_all_data TO "$bak";
SQL
  ;;
*)
  echo "sh ops/db-roles.sh env <.env> | sql" >&2; exit 2 ;;
esac
