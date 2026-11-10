#!/bin/sh
# 사내 CA 를 만든다(step-9 Q1·9-E). **서버가 아니라 운영자의 오프라인 자리에서 한 번 돌린다.**
#
#   sh deploy/ca/new-ca.sh <출력 폴더>
#
# 루트 키(root.key)는 서버에 올리지 않는다. 서버 인증서를 발급할 때만 꺼내 쓰고 다시 보관한다.
# 루트 인증서(root.crt)는 접속 기기에 설치한다. 설치한 기기 목록을 남긴다(step-9 "인증서").
set -eu

out=${1:?출력 폴더를 적는다}
days=${CA_DAYS:-3650}
umask 077
mkdir -p "$out"
[ -e "$out/root.key" ] && { echo "이미 $out/root.key 가 있다. 덮어쓰지 않는다." >&2; exit 1; }

openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$out/root.key"
openssl req -x509 -new -key "$out/root.key" -sha256 -days "$days" \
  -subj "/O=asset-ledger/CN=asset-ledger internal root CA" \
  -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
  -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -out "$out/root.crt"
chmod 644 "$out/root.crt"

echo "만들었다: $out/root.crt (기기에 설치) · $out/root.key (오프라인 보관, 서버에 올리지 않음)"
openssl x509 -in "$out/root.crt" -noout -subject -enddate -fingerprint -sha256
