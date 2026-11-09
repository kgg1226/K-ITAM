#!/bin/sh
# 사내 CA 로 서버 인증서를 발급한다(step-9 Q1·9-E). 운영자의 오프라인 자리에서 돌린다.
#
#   sh deploy/ca/issue-server-cert.sh <CA 폴더> <내부 이름> <출력 폴더>
#
# 나온 server.crt·server.key 를 서버의 deploy/certs/ 에 올린다(server.key 는 권한 600).
# 이름은 .env 의 LEDGER_HOST 와 같아야 한다 — 다르면 브라우저가 경고하고 로그인은 403 이다.
# 유효기간 기본 365일. 만료가 가까우면 backup 컨테이너의 매일 검사가 Slack 으로 알린다(Q5).
set -eu

ca=${1:?CA 폴더를 적는다}
name=${2:?내부 이름을 적는다}
out=${3:?출력 폴더를 적는다}
days=${CERT_DAYS:-365}
umask 077
mkdir -p "$out"

openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$out/server.key"
openssl req -new -key "$out/server.key" -subj "/O=asset-ledger/CN=$name" -out "$out/server.csr"

ext=$(mktemp)
trap 'rm -f "$ext" "$out/server.csr"' EXIT
cat > "$ext" <<EXT
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=DNS:$name
EXT

openssl x509 -req -in "$out/server.csr" -CA "$ca/root.crt" -CAkey "$ca/root.key" -CAcreateserial \
  -sha256 -days "$days" -extfile "$ext" -out "$out/server.crt"
chmod 644 "$out/server.crt"

echo "발급했다: $out/server.crt · $out/server.key → 서버의 deploy/certs/"
openssl x509 -in "$out/server.crt" -noout -subject -ext subjectAltName -enddate
openssl verify -CAfile "$ca/root.crt" "$out/server.crt"
