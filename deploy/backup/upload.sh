#!/bin/sh
# 표준 입력으로 받은 덤프를 백업 위치(BACKUP_TARGET, env.sh)로 보낸다. deploy.sh 가 배포 전 덤프를 서버 밖에도 남길 때 쓴다.
#
#   docker compose exec -T backup sh /backup/upload.sh predeploy < 덤프
set -eu
. /backup/env.sh

kind=${1:?종류를 적는다}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
store_put - "$kind/ledger-$kind-$stamp.dump"
echo "올림 — $kind ledger-$kind-$stamp.dump → $BACKUP_TARGET"
