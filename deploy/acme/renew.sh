#!/bin/sh
# 공인 인증서 발급 · 갱신(03-decisions 13-243 · 13-244, 리뷰 R-178). acme 컨테이너(goacme/lego)가 돌린다.
#
# - DNS 기록으로 이름의 소유를 확인한다(DNS-01). 80번은 열지 않는다.
# - 이름은 LEDGER_HOST, DNS 업체는 ACME_DNS_PROVIDER, 업체 키는 그 업체가 요구하는 변수 이름 그대로 .env 에서 받는다.
#   지원 업체는 아래 PROVIDERS 와 06-tech-choices "인증서 발급 도구" 의 표가 같다(tests/arch/deploy.test.ts).
# - 받은 인증서는 /certs/server.crt · server.key 로 놓는다. nginx 는 파일이 바뀌면 스스로 다시 읽는다
#   (nginx/reload-on-cert.sh). 이 컨테이너는 Docker 소켓을 쓰지 않는다.
# - 키 · 토큰 값을 출력하지 않는다. 이름이 빈 칸인지만 말한다.
#
# 쓰는 법: renew.sh check(값 검사만) · renew.sh once(한 번 발급 · 갱신) · renew.sh(계속 — 12시간마다)
set -eu

PROVIDERS="route53 cloudflare"
CERT_DIR=${CERT_DIR:-/certs}
LEGO_DATA=${LEGO_DATA:-/acme}
LEGO_BIN=${LEGO_BIN:-/lego}

say() { echo "[acme] $*"; }
stop() { say "멈춤 — $*"; exit 2; }

need() { # 업체가 요구하는 값이 비었으면 이름만 말하고 멈춘다
  for v in "$@"; do
    eval "val=\${$v:-}"
    [ -n "$val" ] || stop "ACME_DNS_PROVIDER=$ACME_DNS_PROVIDER 에는 $v 가 있어야 한다(.env)"
  done
}

check() {
  host=${LEDGER_HOST:-}
  [ -n "$host" ] || stop "LEDGER_HOST 가 비어 있다(.env) — 회사 도메인 아래 이름(예 asset.example.com)"
  case "$host" in
    *[!a-z0-9.-]* | .* | *. | *..*) stop "LEDGER_HOST 가 이름 꼴이 아니다 — 소문자 · 숫자 · 점 · 하이픈만" ;;
    *.*) ;;
    *) stop "LEDGER_HOST 에 도메인이 없다 — 회사 도메인 아래 이름이어야 공인 인증서를 받는다" ;;
  esac
  case "$host" in
    *.internal | *.local | *.localhost | *.test | *.invalid) stop "LEDGER_HOST 가 공인 도메인이 아니다($host) — 공인 인증서를 받을 수 없다" ;;
  esac
  p=${ACME_DNS_PROVIDER:-}
  [ -n "$p" ] || stop "ACME_DNS_PROVIDER 가 비어 있다(.env) — 지원 업체: $PROVIDERS"
  ok=""
  for x in $PROVIDERS; do [ "$x" = "$p" ] && ok=1; done
  [ -n "$ok" ] || stop "지원하지 않는 DNS 업체다(ACME_DNS_PROVIDER=$p) — 지원 업체: $PROVIDERS. 다른 업체는 06-tech-choices 에 먼저 더한다"
  case "$p" in
    # AWS — 키를 비우면 인스턴스 역할로 받는다(08-cloud). 한쪽만 있으면 멈춘다
    route53)
      need AWS_HOSTED_ZONE_ID
      if [ -n "${AWS_ACCESS_KEY_ID:-}" ] || [ -n "${AWS_SECRET_ACCESS_KEY:-}" ]; then need AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; fi ;;
    cloudflare)
      need CF_DNS_API_TOKEN ;;
  esac
  say "값 검사 통과 — 이름 $host · 업체 $p"
}

# lego 가 인증서를 만들거나 갱신했을 때 부른다(--deploy-hook). 경로만 적어 둔다 — 놓기는 place 가 한다
if [ "${1:-}" = "hook" ]; then
  printf 'CERT=%s\nKEY=%s\n' "$LEGO_HOOK_CERT_PATH" "$LEGO_HOOK_CERT_KEY_PATH" > "$LEGO_DATA/current.paths"
  exit 0
fi

place() { # 새 인증서가 지금 것과 다를 때만 바꿔 놓는다 — 같은 폴더 안 이름 바꾸기라 nginx 가 반쯤 쓴 파일을 읽지 않는다
  [ -f "$LEGO_DATA/current.paths" ] || return 0
  CERT=$(sed -n 's/^CERT=//p' "$LEGO_DATA/current.paths"); KEY=$(sed -n 's/^KEY=//p' "$LEGO_DATA/current.paths")
  [ -s "$CERT" ] && [ -s "$KEY" ] || { say "인증서 파일이 없다 — 다음 회차에 다시 받는다"; return 0; }
  if [ -f "$CERT_DIR/server.crt" ] && cmp -s "$CERT" "$CERT_DIR/server.crt"; then return 0; fi
  umask 077
  cp "$KEY" "$CERT_DIR/.server.key.new" && cp "$CERT" "$CERT_DIR/.server.crt.new"
  chmod 600 "$CERT_DIR/.server.key.new"; chmod 644 "$CERT_DIR/.server.crt.new"
  mv "$CERT_DIR/.server.key.new" "$CERT_DIR/server.key" && mv "$CERT_DIR/.server.crt.new" "$CERT_DIR/server.crt"
  say "새 인증서를 놓았다 — nginx 가 몇 분 안에 다시 읽는다"
}

once() {
  set -- run --accept-tos --path "$LEGO_DATA" --dns "$ACME_DNS_PROVIDER" --domains "$LEDGER_HOST" \
    --key-type EC256 --deploy-hook "sh $0 hook"
  [ -n "${ACME_EMAIL:-}" ] && set -- "$@" --email "$ACME_EMAIL"
  if "$LEGO_BIN" "$@"; then place; else say "발급 · 갱신 실패 — 1시간 뒤 다시 한다. 만료 30일 전부터 Slack 경보가 온다(check.sh)"; return 1; fi
}

check
case "${1:-loop}" in
  check) exit 0 ;;
  once) once ;;
  loop)
    while :; do
      if once; then sleep 43200; else sleep 3600; fi
    done ;;
  *) stop "모르는 명령($1) — check · once · (없음)" ;;
esac
