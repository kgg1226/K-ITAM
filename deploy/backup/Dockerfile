# backup 컨테이너(step-9 9-D). 앱이 죽어도 백업은 돌아야 해서 따로 둔다(05-operations "서버 구성").
#
# - pg_dump 는 운영 DB 와 같은 메이저(18)여야 한다. 그래서 같은 postgres 이미지에서 시작한다.
# - 시각은 한국 시각으로 센다 — 05-operations 의 "매일 04:00" 은 KST 다.
# - 경보는 Slack 웹훅으로 운영 경보만 보낸다(step-9 Q5). 웹훅 주소는 이 컨테이너만 받는다.
FROM postgres:19.0-alpine
# TLS 를 가로채는 프록시 뒤에서 빌드할 때만 그 CA 를 빌드 비밀로 넘긴다(앱 Dockerfile 과 같다).
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export SSL_CERT_FILE=/run/secrets/extra_ca; fi; \
    apk add --no-cache aws-cli curl openssl tzdata
ENV TZ=Asia/Seoul
COPY backup/ /backup/
COPY ops/alert.sh /backup/alert.sh
# 감시 신호(13-287 · 리뷰 R-241) — 가동 5분마다(crontab) · 백업 성공 뒤(backup.sh)
COPY ops/heartbeat.sh /backup/heartbeat.sh
RUN chmod 755 /backup/*.sh && cp /backup/crontab /etc/crontabs/root
# 컨테이너 헬스체크 — crond 가 살아 있는가.
HEALTHCHECK --interval=30s --timeout=5s CMD pgrep crond > /dev/null || exit 1
CMD ["crond", "-f", "-l", "8"]
