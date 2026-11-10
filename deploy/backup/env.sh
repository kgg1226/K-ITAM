# backup 스크립트가 함께 읽는 값. 환경변수는 Compose 가 넘긴다(deploy/compose.yml 의 backup).
# BACKUP_S3_URI   예) s3://<버킷>/ledger   — 운영과 다른 리전의 버킷(08-cloud "S3")
# BACKUP_S3_REGION 그 버킷의 리전
: "${POSTGRES_USER:?}" "${POSTGRES_DB:?}" "${PGPASSWORD:?}" "${BACKUP_S3_URI:?}" "${BACKUP_S3_REGION:?}"
export PGHOST=${PGHOST:-postgres}
alert() { sh /backup/alert.sh "$1" || true; }
s3() { aws --region "$BACKUP_S3_REGION" s3 "$@"; }
