# 운영 이미지(step-9 9-A). 같은 이미지가 app-blue·app-green 두 서비스로 뜬다.
#
# - 복구 명령(`npm run ip-allowlist:disable` · `ip-block:release`)이 이 이미지 안에서 돌아야 한다.
#   회선이 바뀌어 잠겼을 때 SSH 로 들어가 칠 명령이다. 그래서 standalone 출력이 아니라
#   tsx·scripts·prisma CLI 를 함께 둔다.
# - 비밀은 이미지에 넣지 않는다. 빌드 단계의 연결 문자열은 가짜이고 실행 단계로 넘어가지 않는다.

FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# TLS 를 가로채는 프록시 뒤에서 빌드할 때만 그 CA 를 빌드 비밀로 넘긴다(--secret id=extra_ca,src=…).
# 넘기지 않으면 아무 일도 하지 않는다. 이미지 층에 남지 않는다.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; npm ci
COPY . .
# db.ts 는 import 할 때 DATABASE_URL 을 요구한다. 빌드는 질의를 하지 않으므로 가짜 값으로 충분하다.
# ENV 가 아니라 이 RUN 한 줄에만 준다 — 이미지 어디에도 남지 않는다.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    export DATABASE_URL=postgresql://build:build@127.0.0.1:1/build \
           BETTER_AUTH_SECRET=build-only-placeholder-000000000000 \
           BETTER_AUTH_URL=https://build.invalid \
           NEXT_TELEMETRY_DISABLED=1; \
    npx prisma generate && npm run build && npm prune --omit=dev
# prune 은 운영 의존성의 선택적 peer 를 지우지 못한다 — vitest(better-auth 의 peer)와
# @playwright/test(next 의 peer)가 남는다. 운영 이미지에 든 패키지는 모두 취약점 관리 대상이므로
# (ISMS-P 2.10.8·2.11.2) 쓰지 않는 테스트 도구를 지운다(review R-14). tests/arch/deploy.test.ts 가 본다.
RUN rm -rf node_modules/vitest node_modules/@vitest \
           node_modules/@playwright node_modules/playwright node_modules/playwright-core

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# 빌드 결과·소스·node_modules(운영 의존성만)를 그대로 옮긴다. 복구 명령이 tsx 로 소스를 읽고,
# 배포가 deploy/ 를 꺼내 쓴다(step-9 9-C). 비밀은 .dockerignore 가 막는다.
COPY --from=build --chown=node:node /app /app
# 05-operations 의 볼륨 셋. 지금은 파일을 DB(stored_file)에 두므로 임시 공간이다.
RUN mkdir -p /var/lib/ledger/uploads /var/lib/ledger/imports /var/lib/ledger/exports \
 && chown -R node:node /var/lib/ledger
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "next", "start"]
