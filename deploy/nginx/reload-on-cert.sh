#!/bin/sh
# 인증서가 바뀌면 nginx 를 다시 읽힌다(리뷰 R-178). 공식 이미지가 nginx 를 띄우기 전에 /docker-entrypoint.d/ 의
# 이 파일을 실행한다. 뒤에서 5분마다 server.crt 의 바뀐 시각을 보고, 바뀌었을 때만 `nginx -s reload` 한다.
# acme 컨테이너가 같은 폴더 안에서 이름 바꾸기로 놓으므로 반쯤 쓴 파일을 읽지 않는다.
cert=/etc/nginx/certs/server.crt
(
  last=$(stat -c %Y "$cert" 2>/dev/null || echo 0)
  while sleep 300; do
    now=$(stat -c %Y "$cert" 2>/dev/null || echo 0)
    if [ "$now" != "$last" ]; then
      nginx -t -q && nginx -s reload && echo "[reload-on-cert] 인증서가 바뀌어 다시 읽었다"
      last=$now
    fi
  done
) &
