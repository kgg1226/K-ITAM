# backup 스크립트가 함께 읽는 값과 **백업 위치 창구 넷**. 환경변수는 Compose 가 넘긴다(deploy/compose.yml 의 backup).
#
# 백업 위치는 바꿔 끼운다(03-decisions ⑫, 05-operations "백업", 01-structure R-31):
#   BACKUP_TARGET=s3     (기본) S3 또는 S3 호환 저장소
#     BACKUP_S3_URI        예) s3://<버킷>/ledger — 운영과 다른 리전의 버킷(08-cloud "S3")
#     BACKUP_S3_REGION     그 버킷의 리전
#     BACKUP_S3_ENDPOINT   (S3 호환 저장소일 때만) 예) https://<저장소 주소>
#     자격 증명은 바깥에서 받는다 — AWS 는 인스턴스 역할, 그 밖은 .env 의 AWS_ACCESS_KEY_ID · AWS_SECRET_ACCESS_KEY
#     (compose.yml 이 넘긴다). 비었으면 아래에서 지운다. 저장소 · 이미지에 넣지 않는다.
#     보관 기간은 버킷의 수명 주기 규칙이 맡는다(08-cloud) — 여기서 지우지 않는다.
#   BACKUP_TARGET=local  컨테이너에 붙인 볼륨(다른 디스크 · NAS 폴더)
#     BACKUP_LOCAL_DIR     예) /backups — 30일 지난 파일은 store_prune 이 지운다
#
# 스크립트는 아래 함수 넷만 부른다. `aws s3` 를 이 파일 밖에서 부르지 않는다(tests/arch/deploy.test.ts).
#   store_put  <파일|->  <종류/이름>   보내기
#   store_get  <종류/이름|s3://…>  <파일|->   받기
#   store_list <종류>                   "<크기> <이름>" 한 줄씩, 이름 순(이름에 UTC 시각이 들어 있어 곧 시간 순)
#   store_prune <종류> <날 수>          그 날 수보다 오래된 것을 지운다(local 만 — s3 는 수명 주기 규칙)
: "${POSTGRES_USER:?}" "${POSTGRES_DB:?}" "${PGPASSWORD:?}"
export PGHOST=${PGHOST:-postgres}
# 덤프는 DB 전체다 — 만드는 파일 · 폴더를 주인만 읽게 한다. `docker exec`(배포 전 덤프 올리기 · 손으로 돌린 백업)는 umask 0000 으로
# 돌아 BACKUP_TARGET=local 의 덤프가 누구나 읽고 쓰는 파일(666 · 폴더 777)로 남았다(2026-12-22 배포 리허설, 리뷰 R-284)
umask 077
alert() { sh /backup/alert.sh "$1" || true; }

BACKUP_TARGET=${BACKUP_TARGET:-s3}
case "$BACKUP_TARGET" in
  s3)
    # Compose 는 .env 에 없는 자격 증명을 빈 글자로 넘긴다. 빈 글자를 남겨 두면 AWS CLI 가 그것을 자격 증명으로 볼 수 있다 —
    # 비었으면 지워서 인스턴스 역할로 넘어가게 한다(AWS). 값이 있으면 그대로 쓴다(S3 호환 저장소, 03-decisions ⑫ 12-2)
    [ -n "${AWS_ACCESS_KEY_ID:-}" ] || unset AWS_ACCESS_KEY_ID
    [ -n "${AWS_SECRET_ACCESS_KEY:-}" ] || unset AWS_SECRET_ACCESS_KEY
    # 한쪽만 적으면 AWS CLI 가 "Partial credentials" 로 첫 백업에서야 실패한다 — 시작할 때 멈추고 이유를 알린다
    if { [ -n "${AWS_ACCESS_KEY_ID:-}" ] && [ -z "${AWS_SECRET_ACCESS_KEY:-}" ]; } || { [ -z "${AWS_ACCESS_KEY_ID:-}" ] && [ -n "${AWS_SECRET_ACCESS_KEY:-}" ]; }; then
      echo "AWS_ACCESS_KEY_ID · AWS_SECRET_ACCESS_KEY 는 둘 다 적거나 둘 다 비운다(AWS 는 비움 — 인스턴스 역할)" >&2
      alert "백업 설정 오류 — S3 자격 증명이 한쪽만 있다. 둘 다 적거나 둘 다 비운다. 백업이 돌지 않는다"
      exit 1
    fi
    : "${BACKUP_S3_URI:?BACKUP_TARGET=s3 이면 BACKUP_S3_URI 가 있어야 한다}" "${BACKUP_S3_REGION:?BACKUP_TARGET=s3 이면 BACKUP_S3_REGION 이 있어야 한다}"
    _s3() { aws --region "$BACKUP_S3_REGION" ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} s3 "$@"; }
    store_put() { _s3 cp --only-show-errors "$1" "$BACKUP_S3_URI/$2"; }
    store_get() { case "$1" in s3://*) _s3 cp --only-show-errors "$1" "$2" ;; *) _s3 cp --only-show-errors "$BACKUP_S3_URI/$1" "$2" ;; esac; }
    store_list() { _s3 ls "$BACKUP_S3_URI/$1/" | awk 'NF >= 4 { print $3, $4 }' | sort -k2; }
    store_prune() { :; }
    ;;
  local)
    : "${BACKUP_LOCAL_DIR:?BACKUP_TARGET=local 이면 BACKUP_LOCAL_DIR 이 있어야 한다}"
    store_put() {
      mkdir -p "$BACKUP_LOCAL_DIR/$(dirname "$2")"
      # 다 쓴 뒤에 이름을 바꾼다 — 쓰다 멈춘 반쪽 파일이 목록에 "최근 덤프" 로 보이지 않게
      if [ "$1" = - ]; then cat > "$BACKUP_LOCAL_DIR/$2.part"; else cp "$1" "$BACKUP_LOCAL_DIR/$2.part"; fi
      mv "$BACKUP_LOCAL_DIR/$2.part" "$BACKUP_LOCAL_DIR/$2"
    }
    store_get() {
      case "$1" in s3://*) echo "BACKUP_TARGET=local 인데 S3 주소를 받았다: $1" >&2; return 1 ;; esac
      if [ "$2" = - ]; then cat "$BACKUP_LOCAL_DIR/$1"; else cp "$BACKUP_LOCAL_DIR/$1" "$2"; fi
    }
    store_list() {
      [ -d "$BACKUP_LOCAL_DIR/$1" ] || return 0
      for f in "$BACKUP_LOCAL_DIR/$1"/*.dump; do [ -f "$f" ] && echo "$(wc -c < "$f") $(basename "$f")"; done | sort -k2
    }
    store_prune() { [ -d "$BACKUP_LOCAL_DIR/$1" ] && find "$BACKUP_LOCAL_DIR/$1" -type f -name '*.dump' -mtime +"$2" -delete; return 0; }
    ;;
  *)
    # 조용히 백업을 건너뛰지 않는다 — 모르는 값이면 시작할 때 멈추고 이유를 알린다
    echo "BACKUP_TARGET 은 s3 또는 local 이어야 한다(지금: $BACKUP_TARGET)" >&2
    alert "백업 설정 오류 — BACKUP_TARGET=$BACKUP_TARGET 은 모르는 값이다(s3 · local). 백업이 돌지 않는다"
    exit 1
    ;;
esac
