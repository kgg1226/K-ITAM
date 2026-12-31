#!/bin/sh
# 운영 첫날 확인 — step-9-ec2 6단계 가운데 명령 출력만으로 판정할 수 있는 여덟 줄(6-3 · 6-4 · 6-5 · 6-7 · 6-13 · 6-15 · 6-16 · 6-17)을
# 차례로 돌려 표 하나를 찍는다(03-decisions 13-270, review R-220). 서버를 다시 세운 뒤(05-operations "장애별 복구")에도 같은 것을 돌린다.
# 명령과 판정 기준은 step-9-ec2 각 줄 · "크기를 재는 법" · 명령 절을 옮긴 것이다 — 기준을 바꾸려면 그 문서를 먼저 고친다.
#
#   sudo sh /srv/ledger/ops/first-day-check.sh
#
#   줄 | 판정 | 근거       판정은 통과 · 실패 · 확인 불가 셋. 한 줄이 실패해도 나머지 줄은 돈다.
#   종료 코드             실패가 하나라도 있으면 1, 아니면 0(확인 불가는 실패로 세지 않는다 — 표에 남는다).
#
# **찍지 않는 것** — 비밀번호 · 토큰 · 접속 문자열 · 웹훅 주소 · 내부 IP · 호스트 이름 원문. 명령의 표준 오류는 버린다(오류 글에 주소 ·
# 접속 문자열이 섞일 수 있다). 운영 이름은 .env 의 LEDGER_HOST 에서 읽어 명령에만 쓰고, 표에는 "운영 이름" 으로만 적는다.
# 6-3 은 응답 코드 · 발급자 · 만료일만, 6-5 는 응답 코드만, 6-16 은 권한 판정만 찍는다.
#
# LEDGER_DIR — 배포 폴더(기본: 이 파일의 위 폴더). 테스트는 흉내 낸 폴더와 PATH 의 가짜 명령으로 돌린다(tests/arch/deploy.test.ts).
set -u

DIR=${LEDGER_DIR:-$(cd "$(dirname "$0")/.." && pwd)}
cd "$DIR" || { echo "배포 폴더에 들어가지 못했다" >&2; exit 2; }
[ -f .env ] || { echo ".env 가 없다 — 배포 폴더에서 돌린다" >&2; exit 2; }
STATE=run/images.env
[ -f "$STATE" ] || STATE=/dev/null

envval() { sed -n "s/^$1=//p" "$2" | tail -1; }
has() { command -v "$1" > /dev/null 2>&1; }
compose() { docker compose --env-file .env --env-file "$STATE" -f compose.yml "$@"; }

HOST=$(envval LEDGER_HOST .env)
fails=0
row() { # 줄 판정 근거 — 근거에는 숫자와 짧은 말만
  printf '%s | %s | %s\n' "$1" "$2" "$3"
  [ "$2" = 실패 ] && fails=$((fails + 1))
  return 0
}

echo "줄 | 판정 | 근거"

# 6-3 그 이름으로만 열리는가 — 이름으로는 응답, IP 로는 손잡기부터 거절, 인증서 발급자 · 만료일
check_63() {
  if ! has curl || ! has openssl; then row 6-3 '확인 불가' 'curl · openssl 없음'; return; fi
  if [ -z "$HOST" ]; then row 6-3 '확인 불가' '.env 에 LEDGER_HOST 없음'; return; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 --noproxy '*' --resolve "$HOST:443:127.0.0.1" "https://$HOST/api/health" 2>/dev/null)
  if curl -s -k -o /dev/null --max-time 5 --noproxy '*' https://127.0.0.1/ 2>/dev/null; then byip=열림; else byip=거절됨; fi
  cert=$(openssl s_client -connect 127.0.0.1:443 -servername "$HOST" < /dev/null 2>/dev/null | openssl x509 -noout -issuer -enddate 2>/dev/null)
  # 발급자는 O(기관)와 CN 만 — 그 밖의 칸은 찍지 않는다
  issuer=$(printf '%s\n' "$cert" | sed -n 's/^issuer=//p' | tr ',' '\n' | sed -n 's/^ *\(O\|CN\) *= *//p' | paste -sd '/' -)
  until=$(printf '%s\n' "$cert" | sed -n 's/^notAfter=//p')
  why="운영 이름 응답 ${code:-000} · IP 로는 $byip · 발급자 ${issuer:-없음} · 만료 ${until:-없음}"
  if [ "$code" = 200 ] && [ "$byip" = 거절됨 ] && [ -n "$until" ]; then row 6-3 통과 "$why"; else row 6-3 실패 "$why"; fi
}

# 6-4 backup 컨테이너가 인스턴스 역할로 다른 리전 버킷에 쓰는가 — 일일 덤프와 검증을 한 번씩. 덤프 크기만 남긴다(버킷 주소는 찍지 않는다)
check_64() {
  if ! has docker; then row 6-4 '확인 불가' 'docker 없음'; return; fi
  if out=$(compose exec -T backup sh /backup/backup.sh daily 2>/dev/null); then dump=성공; else dump=실패; fi
  size=$(printf '%s\n' "$out" | sed -n 's/.* \([0-9][0-9]*\) bytes .*/\1/p' | tail -1)
  if compose exec -T backup sh /backup/verify.sh > /dev/null 2>&1; then verify=성공; else verify=실패; fi
  why="덤프 $dump · 검증 $verify · 덤프 크기 ${size:-?} bytes"
  if [ "$dump" = 성공 ] && [ "$verify" = 성공 ]; then row 6-4 통과 "$why"; else row 6-4 실패 "$why"; fi
}

# 6-5 app 컨테이너도 인스턴스 역할을 얻는가 — 응답 코드만. 200 이든 "닿지 않음" 이든 결정 1-1 로 이미 정한 것이라 실측만 남긴다
check_65() {
  if ! has docker; then row 6-5 '확인 불가' 'docker 없음'; return; fi
  active=$(envval ACTIVE "$STATE")
  case "$active" in blue|green) ;; *) row 6-5 '확인 불가' '요청을 받는 벌이 없음(run/images.env ACTIVE)'; return ;; esac
  got=$(compose exec -T "app-$active" node -e "fetch('http://169.254.169.254/latest/api/token',{method:'PUT',headers:{'X-aws-ec2-metadata-token-ttl-seconds':'60'},signal:AbortSignal.timeout(3000)}).then(r=>console.log(r.status)).catch(()=>console.log('닿지 않음'))" 2>/dev/null | tail -1)
  case "$got" in
    [0-9][0-9][0-9]) row 6-5 통과 "응답 코드 $got" ;;
    '닿지 않음') row 6-5 통과 '닿지 않음' ;;
    *) row 6-5 '확인 불가' 'app 컨테이너에서 명령이 돌지 않음' ;;
  esac
}

# 6-7 인스턴스 크기 — 평소 메모리 · 스왑 · 커널이 죽인 기록 · 디스크. 스왑을 썼거나 죽인 기록이 있으면 한 단계 올린다("크기를 재는 법" 판정).
# "배포 중" 두 벌의 합과 healthy 까지 걸린 초는 시점이 맞아야 해서 이 표에 없다 — deploy.sh 출력에서 본다
check_67() {
  if ! has free || ! has dmesg || ! has df; then row 6-7 '확인 불가' 'free · dmesg · df 없음'; return; fi
  mem=$(free -m 2>/dev/null | awk '/^Mem:/ { print $2 " " $7 }')
  swap=$(free -m 2>/dev/null | awk '/^Swap:/ { print $3 }')
  oom=$(dmesg 2>/dev/null | grep -c -i -E 'out of memory|oom' || true)
  disk=$(df -h / 2>/dev/null | awk 'NR == 2 { print $5 }')
  used=?
  if has docker; then
    # MemUsage "123.4MiB / 1.9GiB" 의 앞 값을 MiB 로 더한다
    used=$(docker stats --no-stream --format '{{.MemUsage}}' 2>/dev/null | awk '{
      v = $1; u = v; sub(/[0-9.]+/, "", u); sub(/[A-Za-z]+$/, "", v)
      m = (u == "GiB") ? v * 1024 : (u == "KiB" || u == "kB") ? v / 1024 : (u == "B") ? v / 1048576 : v
      s += m } END { printf "%d", s }')
  fi
  if [ -z "$mem" ] || [ -z "$swap" ]; then row 6-7 '확인 불가' '메모리를 읽지 못함'; return; fi
  why="컨테이너 메모리 합 ${used:-?}MiB · 전체 ${mem% *}MiB · 남은 ${mem#* }MiB · 스왑 사용 ${swap}MiB · 죽인 기록 ${oom}건 · 디스크 ${disk:-?}"
  if [ "$swap" -gt 0 ] || [ "$oom" -gt 0 ]; then row 6-7 실패 "$why — 한 단계 올린다"; else row 6-7 통과 "$why"; fi
}

# 6-13 배포 뒤 서버에 app 이미지가 둘만 남는가 — 두 벌의 저장소 이름으로만 센다(backup · nginx · postgres 는 닿지 않는다)
check_613() {
  if ! has docker; then row 6-13 '확인 불가' 'docker 없음'; return; fi
  img=$(envval BLUE_IMAGE "$STATE"); [ -n "$img" ] || img=$(envval GREEN_IMAGE "$STATE")
  if [ -z "$img" ]; then row 6-13 '확인 불가' '배포 기록 없음(run/images.env)'; return; fi
  n=$(docker image ls --format '{{.Repository}}:{{.Tag}}' "${img%:*}" 2>/dev/null | grep -v ':<none>$' | grep -c . || true)
  if [ "$n" -le 2 ]; then row 6-13 통과 "app 이미지 ${n}개"; else row 6-13 실패 "app 이미지 ${n}개 — 둘을 넘는다"; fi
}

# 6-15 서버 시계 — 기준이 Amazon Time Sync 인지 · Leap status · 오차, 매일 점검 타이머와 점검 한 줄. 기준 주소는 찍지 않는다
check_615() {
  if ! has chronyc || ! has systemctl || ! has journalctl; then row 6-15 '확인 불가' 'chronyc · systemctl · journalctl 없음'; return; fi
  t=$(chronyc -n tracking 2>/dev/null)
  case "$(printf '%s\n' "$t" | sed -n 's/^Reference ID[[:space:]]*:.*(\(.*\)).*/\1/p' | head -1)" in
    169.254.169.123) ref=예 ;; *) ref=아니오 ;;
  esac
  leap=$(printf '%s\n' "$t" | sed -n 's/^Leap status[[:space:]]*:[[:space:]]*//p' | head -1)
  off=$(printf '%s\n' "$t" | sed -n 's/^System time[[:space:]]*:[[:space:]]*\([0-9.]*\) seconds.*/\1/p' | head -1)
  if [ -n "$(systemctl list-timers time-check.timer --no-legend 2>/dev/null)" ]; then timer=있음; else timer=없음; fi
  if systemctl start time-check.service > /dev/null 2>&1 &&
     journalctl -u time-check.service -n 1 -o cat 2>/dev/null | grep -q '점검 — 서버 시계 동기화 정상'; then line=나옴; else line='안 나옴'; fi
  why="기준 Amazon Time Sync $ref · Leap ${leap:-없음} · 오차 ${off:-?}초 · 매일 점검 타이머 $timer · 점검 한 줄 $line"
  if [ "$ref" = 예 ] && [ "$leap" = Normal ] && [ -n "$off" ] && [ "$timer" = 있음 ] && [ "$line" = 나옴 ]; then
    row 6-15 통과 "$why"
  else
    row 6-15 실패 "$why"
  fi
}

# 6-16 DB 역할 셋 — restore.sh 의 역할 권한 확인과 같은 판정(앱 역할: 기록 표 INSERT 만 · 일반 표 쓰기 · 정리 함수 실행)에
# 백업 역할이 기록 표를 읽을 수 있는지를 더한다. 역할 이름 · 비밀번호 · 접속 문자열은 찍지 않는다. "다음 날 정기 덤프 성공" 은 날이 지나야 본다
check_616() {
  if ! has docker; then row 6-16 '확인 불가' 'docker 없음'; return; fi
  pgu=$(envval POSTGRES_USER .env); pgd=$(envval POSTGRES_DB .env); appu=$(envval DB_APP_USER .env); baku=$(envval DB_BACKUP_USER .env)
  if [ -z "$pgu" ] || [ -z "$pgd" ] || [ -z "$appu" ] || [ -z "$baku" ]; then row 6-16 '확인 불가' '.env 에 DB 역할 이름이 비었음'; return; fi
  sql="SELECT CASE WHEN
  NOT bool_or(has_table_privilege('$appu', 'public.' || t, 'UPDATE') OR has_table_privilege('$appu', 'public.' || t, 'DELETE'))
  AND bool_and(has_table_privilege('$appu', 'public.' || t, 'INSERT'))
  AND has_table_privilege('$appu', 'public.app_setting', 'UPDATE')
  AND has_function_privilege('$appu', 'public.ledger_purge_log(text, timestamp)', 'EXECUTE')
  THEN 'ok' ELSE 'bad' END || ' ' ||
  CASE WHEN bool_and(has_table_privilege('$baku', 'public.' || t, 'SELECT')) THEN 'ok' ELSE 'bad' END
  FROM unnest(ARRAY['asset_event', 'change_log', 'login_log', 'deploy_record', 'os_update_record', 'pi_access_log']) AS t
  WHERE to_regclass('public.' || t) IS NOT NULL"
  got=$(compose exec -T postgres psql -X -U "$pgu" -d "$pgd" -v ON_ERROR_STOP=1 -At -c "$sql" 2>/dev/null | tail -1)
  case "$got" in
    'ok ok') row 6-16 통과 '앱 역할 권한 ok · 백업 역할 읽기 ok — 다음 날 정기 덤프 성공은 따로 본다' ;;
    ok\ *|bad\ *) row 6-16 실패 "앱 역할 권한 ${got% *} · 백업 역할 읽기 ${got#* }" ;;
    *) row 6-16 '확인 불가' 'postgres 에 닿지 못함' ;;
  esac
}

# 6-17 운영 nginx 가 HSTS 를 붙이는가 — 응답 머리 한 줄만 본다
check_617() {
  if ! has curl; then row 6-17 '확인 불가' 'curl 없음'; return; fi
  if [ -z "$HOST" ]; then row 6-17 '확인 불가' '.env 에 LEDGER_HOST 없음'; return; fi
  head=$(curl -s -I --max-time 5 --noproxy '*' --resolve "$HOST:443:127.0.0.1" "https://$HOST/" 2>/dev/null | tr -d '\r')
  if [ -z "$head" ]; then row 6-17 '확인 불가' '운영 이름에 닿지 못함'; return; fi
  if printf '%s\n' "$head" | grep -q -i -x 'strict-transport-security: max-age=31536000'; then
    row 6-17 통과 'Strict-Transport-Security: max-age=31536000'
  else
    row 6-17 실패 'Strict-Transport-Security 머리 없음'
  fi
}

check_63; check_64; check_65; check_67; check_613; check_615; check_616; check_617

if [ "$fails" -gt 0 ]; then
  echo "실패 ${fails}줄 — step-9-ec2 6단계의 그 줄을 본다"
  exit 1
fi
exit 0
