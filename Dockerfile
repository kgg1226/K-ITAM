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
# (ISMS-P 2.10.8·2.11.2) 쓰지 않는 테스트 도구를 지운다(review R-15). tests/arch/deploy.test.ts 가 본다.
RUN rm -rf node_modules/vitest node_modules/@vitest \
           node_modules/@playwright node_modules/playwright node_modules/playwright-core
# 위 다섯 아래에만 있던 하위(vite·rolldown·chai 등)는 이제 어느 운영 의존성에도 매이지 않는다.
# npm ls 가 그런 것에 EXTRANEOUS(주인 없음)를 붙인다. 그것만 골라 지운다 — 지울 이름을 사람이 들고 있지
# 않아 목록이 낡지 않는다(review R-15 결정 다). --omit=optional 은 쓰지 않는다 — Next 의 네이티브
# 바이너리가 optional 이라 함께 지워지고, 운영에서만 앱이 뜨지 않는다(07-pitfalls 65).
RUN npm ls --omit=dev --all --parseable --long 2>/dev/null \
      | awk -F: '$3 == "EXTRANEOUS" { print $1 }' | xargs -r rm -rf
# 빌드를 멈추는 검사 둘. 위 줄이 판정하지 못하고 지나가도 여기서 걸린다(07-pitfalls 56).
# 1. 주인 없는 것이 남지 않았다 — 위와 다른 출력(JSON 의 problems)으로 다시 센다.
# 2. Next 가 실제로 읽는 네이티브 바이너리(alpine 이므로 musl)가 있다. gnu 만 있으면 Next 는 그것을
#    읽지 못하고 실행 중에 npm 레지스트리에서 내려받으려 한다 — 운영은 그 길이 막혀 있다(08-cloud).
RUN npm ls --omit=dev --all --json 2>/dev/null | node -e ' \
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { \
        const left = (JSON.parse(s).problems ?? []).filter((p) => p.startsWith("extraneous:")); \
        if (left.length) { console.error("주인 없는 패키지가 남았다:\n" + left.join("\n")); process.exit(1) } })' \
 && { set -- node_modules/@next/swc-linux-*-musl; [ -d "$1" ] \
      || { echo "Next 의 musl 네이티브 바이너리(@next/swc-linux-*-musl)가 없다" >&2; exit 1; }; }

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
