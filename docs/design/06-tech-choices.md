# 06 기술 선택

버전과 라이선스는 2026-11-04 에 npm 레지스트리와 endoflife.date 에서 직접 확인한 값이다.

## 스택

| 기술 | 버전 | 라이선스 | 교체 비용 |
|---|---|---|---|
| Node.js | 26 LTS (2029-04 까지) | MIT 계열 | 낮음 |
| TypeScript | 5.x | Apache-2.0 | 매우 높음 |
| Next.js | 16.4.5 | MIT | 매우 높음 |
| React | 19.3.1 | MIT | 매우 높음 |
| PostgreSQL | 18.6 (2030-11 까지) | PostgreSQL | 높음 |
| Prisma | **7.10.1 고정** | Apache-2.0 | 중간 |
| @prisma/adapter-pg | 7.10.1 | Apache-2.0 | 낮음 |
| Better Auth | 1.7.16 | MIT | 중간 |
| Zod | 4.6.7 | MIT | 낮음 |
| Vitest | 5.1.0 | MIT | 낮음 |
| Playwright | 최신 | Apache-2.0 | 낮음 |
| i18n | **라이브러리 없음** | — | 낮음 |
| pretendard (글꼴) | **1.3.9 고정** | OFL-1.1 | 낮음 |
| @fontsource/nanum-gothic-coding (글꼴) | **6.0.0 고정** | OFL-1.1 | 낮음 |
| lego (공인 인증서 발급 · 갱신, 운영 컨테이너 `goacme/lego`) | **5.10.3 고정** | MIT | 낮음 |

> `npm i prisma` 는 8.x 를 설치한다. 반드시 `prisma@7.10.1` 로 고정한다(7 지원 2028-06-22 까지, 13-392).

## 왜 이것인가

### Next.js 16

15 는 2027-01-31 지원 종료라 착수 시점에 3개월 남았다. 미들웨어가 IP 검사에 맞고 참고 자료가 가장 많다는 점이 실질 근거다. 1인 개발에서 모르는 것을 찾아보는 시간이 전체 공수에서 큰 비중을 차지한다.

**탈락**: React Router 7(전환기), SvelteKit(자료 부족), Express 직접(공수 과다).

### Better Auth

세 가지가 한 패키지에 들어 있어 조립할 것이 적다 — SSO 플러그인이 OIDC 와 SAML 2.0 을 모두 지원하고, 속도 제한이 내장이고, Prisma 공식 어댑터가 있다.

**탈락**: Auth.js v5(npm 정식 태그가 아직 `4.24.15`, v5 는 `beta.32`, 코어는 `0.41.3`), Clerk·Auth0(외부 의존 + 수탁자 증가), 직접 구현(세션 실수가 바로 침해).

**회사 계정 로그인 연결 기능**(2026-12-20, 03-decisions 13-282 · 리뷰 R-236): 같은 패키지의 `genericOAuth` 플러그인(`better-auth/plugins`)을 쓴다. 설치처 하나가 공급자 하나를 `.env` 로 정하는 모양이라, 공급자를 DB 에 등록하고 이메일 도메인으로 선택하는 SSO 플러그인(`@better-auth/sso`, 별도 패키지)은 필요하지 않다 — 패키지를 하나 더 들이지 않는다. 발견 문서 · ID 토큰 서명 검증(`requireIdTokenVerification`) · PKCE 를 쓰고, 계정 생성 판정은 `user.validateUserInfo` 에서 임직원 명단으로 한다. SAML 만 쓰는 설치처가 생기면 SSO 플러그인을 다시 본다.

**패스키 플러그인**(2026-12-23, 03-decisions 13-348 · 리뷰 R-292): 같은 버전의 공식 플러그인 `@better-auth/passkey` 를 쓴다. 세션 없는 등록(`registration.requireSession: false` + `resolveUser`)과 두 검증 훅(`registration.afterVerification` · `authentication.afterVerification`)으로 비밀번호 단계 · 기기 등록 키 · 등록 코드를 세션을 만들기 **전에** 본다(03-flows 1 "동시 로그인 · 멀티 디바이스"). 기기 등록 키는 라이브러리 없이 브라우저 WebCrypto(ECDSA P-256, 추출 불가) · 서버 `node:crypto` 로 검증한다.

**CLI 패키지 이름**: 스키마 생성기는 `@better-auth/cli` 에서 `auth` 로 옮겨갔음. `@better-auth/cli` 는 `latest` 가 1.4.21 에서 멈춰 1.7.x 와 짝이 맞지 않으므로 `npx auth@1.7.17 generate` 를 씀.

### Prisma 7

Drizzle 과 차이가 크지 않았고 **마이그레이션 도구 성숙도 하나로 갈렸다.** `drizzle-kit` 이 아직 `0.31.11` 이다. K-ITAM 은 분류 속성이 늘며 스키마가 자주 변경된다.

**재검토 조건**: `drizzle-kit` 1.0 정식 출시.

**7 에서 6 과 달라진 것** (7.10.1 에서 직접 확인함)

| 항목 | 내용 | 영향 |
|---|---|---|
| `datasource.url` | 스키마에서 지원 중단 (P1012) | 연결 문자열을 `prisma.config.ts` 로 옮김 |
| 스키마 폴더 | 자동 인식 안 함 | `prisma.config.ts` 의 `schema` 로 지정 |
| `.env` | CLI 가 자동 로드하지 않음 | `prisma.config.ts` 에서 `process.loadEnvFile` 로 읽음 |
| `PrismaClient` | `adapter` 또는 `accelerateUrl` 필수 | `@prisma/adapter-pg` 를 의존성에 추가 |
| `migrate diff` | `--to-schema-datamodel` 제거 | `--to-schema` 를 씀 |

드라이버 어댑터가 필수가 된 것은 의존성이 하나 늘어난 것이므로 수탁자 기준에서 짚어둘 것 — 다만 Prisma 가 직접 내는 패키지이고 내부는 `pg` 드라이버라 외부 업체가 느는 것은 아님.

### PostgreSQL 18

`asset_event` 의 jsonb 질의가 핵심 기능이라 SQLite 가 탈락했다. SQLite 도 합리적 선택이었다 — 백업이 파일 복사 하나로 끝나 회복성에 유리하다.

### Docker Compose + 단일 서버 (환경 중립 — 2026-11-26)

**어느 서버에서든 같은 이미지 · 같은 Compose 로 실행된다**(03-decisions ⑫). 특정 클라우드 SDK 를 앱 코드에 넣지 않는다. 백업 · 자동 배포처럼 외부와 닿는 곳은 설정 값으로 변경해 끼운다(05-operations "서버 구성"). 첫 설치처의 운영처는 AWS EC2 다.

**기준이 성능이 아니라 수탁자 수다.** Vercel + Neon 을 쓰면 업체가 둘로 늘고 ISMS-P 에서 계약·점검·증적이 그만큼 는다. 1인 운영에서 그게 실제 비용이다.

**탈락**: Kubernetes(과함), Vercel+Neon(수탁자 증가), RDS(비용 — 담당자 추가 시 재검토).

### 인증서 발급 도구 — lego (2026-12-16, 03-decisions 13-243 · 13-244 · 리뷰 R-178)

운영 접속의 공인 인증서를 DNS 기록으로 확인해(DNS-01) 받고 스스로 갱신한다. 앱에 들지 않는 **운영 컨테이너 하나**(`acme`, 이미지 `goacme/lego`)이고 npm 의존성이 아니다. 버전은 고정하고(위 "스택"), 변경할 때 이 절을 먼저 수정한다.

**왜 lego 인가.** 바이너리 하나로 DNS 업체 연동을 내장해 업체마다 도구를 더하지 않는다. 업체 키를 그 업체 문서의 변수 이름 그대로 받는다(13-244 ②). 이미지가 alpine 이라 갱신 스크립트(`deploy/acme/renew.sh`)를 셸로 실행한다. Docker 소켓 없이 인증서 파일만 놓고, nginx 가 파일이 변경된 것을 보고 다시 읽는다. **탈락**: certbot(업체마다 플러그인 이미지가 따로), acme.sh(업체 연동이 셸 스크립트 묶음이라 점검 범위가 넓음), Caddy(nginx 를 변경해야 하고 05-operations 의 nginx 세 줄이 정본).

**지원 업체** — `.env` 의 `ACME_DNS_PROVIDER` 는 이 표의 값만 받는다. 목록 밖이거나 비면 acme 컨테이너가 시작 전에 이유를 말하고 멈춘다. `deploy/acme/renew.sh` 의 `PROVIDERS` 와 이 표가 같아야 한다(`tests/arch/deploy.test.ts`). 업체를 더하려면 이 표에 줄을 먼저 더한다 — 라이브러리 추가와 같다(아래 "쓰지 않는 것" 끝 줄).

| 값 | 업체 | `.env` 에 넣는 키(업체 문서의 이름 그대로) | 키 발급 위치 · 권한 범위 |
|---|---|---|---|
| `route53` | AWS Route 53 | `AWS_HOSTED_ZONE_ID`(필수), `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY`(비우면 인스턴스 역할) | IAM 정책 — `route53:ListHostedZonesByName` · `route53:GetChange`, 그 영역의 `ListResourceRecordSets`, `ChangeResourceRecordSets` 는 이름 `_acme-challenge.<이름>` 의 TXT 로만 |
| `cloudflare` | Cloudflare DNS | `CF_DNS_API_TOKEN` | My Profile › API Tokens — 권한 Zone · DNS · Edit 와 Zone · Zone · Read, 범위는 그 도메인 한 영역 |

근거: lego 문서 "DNS Providers" 의 route53 · cloudflare 쪽(https://go-acme.github.io/lego/dns/), 명령 · 플래그(`lego run --dns · --domains · --path · --accept-tos · --key-type · --deploy-hook`)는 "Commands & Flags"(2026-12-16 확인). 실제 발급은 EC2 확인(step-9-ec2 6-3)에서 본다.

### IP 위치 DB — DB-IP Lite (2026-12-17, 03-decisions 13-257 ⑥ · 리뷰 R-195)

접속 위치 기록의 출발지 IP → 국가 · 도시 변환에 쓰는 **오프라인 파일**이다. npm 의존성이 아니고 서버가 외부를 호출하지 않는다 — 운영자가 받아 서버에 두고, 앱은 그 파일을 가져오기 때 한 번 훑어 찾는다(`core/infra/ip-geo.ts`).

| 항목 | 값 |
|---|---|
| 파일 | DB-IP "IP to City Lite"(CSV, 열 `ip_start,ip_end,continent,country,stateprov,city,lat,lon`). 도시 판정을 쓰지 않으면 "IP to Country Lite"(`ip_start,ip_end,country`)도 된다. `.gz` 그대로 둬도 읽는다 |
| 라이선스 | CC BY 4.0 — 상업 이용 가능, **출처 표시 의무**. 기록 › "접속 위치" 탭 아래에 "IP Geolocation by DB-IP" 링크(https://db-ip.com)를 둔다 |
| 갱신 | 매월 새 버전. 운영 정기 업무로 받아 변경한다(앱 재시작 불필요 — 가져올 때마다 파일을 다시 읽는다) |
| 위치 | 저장소에 넣지 않는다(도시판 약 600MB). 서버 설정 `ACCESS_GEO_CSV` 에 경로를 기재한다. 비거나 파일이 없으면 모든 줄이 "알 수 없음" 으로 들어가고 미리보기에 띠 한 줄 |

**왜 DB-IP Lite 인가.** 받는 데 계정 · 키가 필요 없고 CSV 라 읽는 코드가 짧다(의존성 0). **탈락**: MaxMind GeoLite2(계정 · 라이선스 키 · 사용 약관 동의가 필요하고 MMDB 읽기 라이브러리를 더해야 함), 온라인 조회 API(사람의 IP 를 외부에 보냄 — 개인정보를 밖으로 내지 않는다).

근거: https://db-ip.com/db/download/ip-to-city-lite · https://db-ip.com/db/download/ip-to-country · 형식 https://db-ip.com/db/format/ip-to-city-lite/csv.html (2026-12-17 확인). 정확도는 국가 수준이 높고 도시는 낮다 — 도시 판정을 기본 꺼짐으로 둔 이유이다(13-257 ④).

### 흔한 · 유출된 비밀번호 목록 (2026-12-22, 03-decisions 13-305 · 13-338 · 리뷰 R-259 · R-285)

비밀번호 변경을 저장할 때 맞대는 **앱에 들어간 목록**이다. npm 의존성이 아니고 서버가 외부를 호출하지 않는다 — 새 버전에 실려 갱신되며 설치처가 할 일은 없다(13-305 ②).

| 항목 | 값 |
|---|---|
| 원본 | 영국 국가사이버보안센터(NCSC)가 2019년 공개한 유출 비밀번호 상위 10만 개(Have I Been Pwned 의 Pwned Passwords 에서 뽑음). SecLists 저장소가 옮겨 둔 `Passwords/Common-Credentials/100k-most-used-passwords-NCSC.txt` 를 받았다(99,839줄, SHA-256 은 목록 파일 머리 주석) |
| 라이선스 | SecLists 저장소는 MIT. 원본 목록 자체의 사용 조건은 공개 자료에서 따로 확인하지 못했다 [불확실] — NCSC · Have I Been Pwned 가 무료 공개 · 다운로드로 배포한 자료다. 라이선스 해석은 법률 검토가 아니다(13-295 와 같다) |
| 담은 것 | 소문자로 변경해 **8자 이상만**(최소 길이 설정 하한 8자 — 더 짧은 것은 하한이 먼저 거절한다, 13-338 ⑤. 15자 이상만 담았던 R-259 버전은 324건), 겹침 제거, 이메일 형식 줄과 원본 도구의 16진 표기 줄(`$hex[…]`)은 제외 → **46,441건**. 심사 때 "내장 목록의 판과 건수" 는 이 줄과 목록 파일 머리 주석이다 |
| 위치 | `core/domain/access/common-passwords.json`(값, 약 670 KB) · `common-passwords.ts`(출처 · 건수 주석, 읽기) · `password-list.ts`(판정 — 서버만 읽는다. 비밀번호 변경 화면이 읽는 `password.ts` 는 목록을 import 하지 않아 브라우저로 가지 않는다). 값은 JSON 이다 — 원본 글자가 소스의 날짜 · 숫자 형식 구조 테스트에 걸리지 않게 소스 밖에 둔다 |
| 맞대는 법 | 새 비밀번호를 소문자로 변경해 목록에 **통째로** 있는지만 본다. 앞뒤에 글자를 붙인 변형은 잡지 않는다(최소 길이가 그 몫을 한다) |
| 고지 | 배포물 고지 파일(13-295)은 npm 패키지만 담는다 — 이 목록의 출처는 이 절과 목록 파일 머리 주석에 기재한다 |

**왜 내장 목록인가.** 외부 조회(해시 앞 다섯 글자를 보내는 방식)는 외부 통신 · 방화벽 허용 주소 · 조회 실패 때 거절이 멈추는 상태가 생긴다 — 보드 1안(13-305)이 내장 목록이다. **탈락**: 1,000만 개 목록 계열(xato-net 등 — 원본 배포 조건을 확인하지 못함), 상위 10만 개 전체를 넣는 것(15자 미만은 길이 규칙이 먼저 거절해 쓰이지 않는다).

근거: https://github.com/danielmiessler/SecLists (MIT, 2026-12-22 확인) · https://www.ncsc.gov.uk/news/most-hacked-passwords-revealed-as-uk-cyber-survey-exposes-gaps-in-online-security · https://haveibeenpwned.com/Passwords · NIST SP 800-63B Rev.4(목록 대조 권고).

## 쓰지 않는 것

| 범주 | 이유 |
|---|---|
| 인증 SaaS | 로그인이 외부 가용성에 묶임 |
| 서버리스 | DB 연결 수와 콜드 스타트 |
| 마이크로서비스 | 혼자 운영하는데 통신 장애를 더함. 모듈 분리로 같은 목적 달성 |
| GraphQL | 클라이언트가 하나뿐 |
| 전역 상태 관리 | 서버 컴포넌트와 URL 질의로 충분 |
| UI 컴포넌트 라이브러리 | 덮어쓰는 비용이 직접 만드는 비용보다 큼 |
| Tailwind | 화면 수가 적고 토큰이 이미 정해짐. 화면이 두 배로 늘면 재검토 |
| 작업 큐 전용 도구 | 스케줄이 대부분 일·월 단위이고 IP 유예만 요청 경로에서 처리됨. `node-cron` 으로 충분하며 Redis 를 하나 더 실행할 부하가 아님 |
| 모니터링 SaaS | 비용과 데이터 반출 |
| 외부 글꼴 서버(Google Fonts 등) | 2026-11-23 부터. 화면마다 외부로 요청이 나가고, 사내망에서 차단되면 글꼴이 변경된다. 글꼴 두 컨테이너는 npm 으로 받아 함께 싣는다(design-system "타이포") |
| 차트 라이브러리 | 원형 그래프는 CSS `conic-gradient` 한 줄로 그린다(rulebook 04-ui "원형 그래프"). 선·축이 있는 차트가 필요해지면 그때 선택한다 |
| 엑셀·zip 라이브러리 | 월간 내보내기는 CSV 를 zip 하나로 묶는다(2026-11-08). CSV 는 직접 쓰고(`core/domain/csv/write.ts`), zip 은 **압축하지 않는 저장 방식**이라 CRC-32 와 머리 두 종류만 쓰면 된다 — 파일이 KB 단위라 압축 이득이 작다. XLSX 가 필요해지면 그때 라이선스·유지 상태를 보고 선택한다 |

**라이브러리를 추가하려면 먼저 묻는다.** 위 목록에 없는 것도 마찬가지다.

## 공급망 가드 — 의존성 · 바깥 주소 · 금지 구문 (2026-12-01, 03-decisions 13-130 ④ · 리뷰 R-55)

제보가 열리면 정상 요청처럼 보이는 백도어 요청이 들어올 수 있다. 글자 검사로 다 차단할 수 없으므로 마지막 관문은 코드다. `npm run test:arch` 의 `tests/arch/supply-chain.test.ts` 가 **아래 세 표를 읽어** 코드와 맞댄다 — 표에 없는 것이 코드에 생기면 CI 가 실패한다. 표에 줄을 더하는 것은 라이브러리를 더하는 것과 같다. **먼저 묻는다**(위 "쓰지 않는 것").

### 의존성 허용 목록

`package.json` 의 `dependencies` · `devDependencies` 는 이 표에 있는 이름만 둔다.

| 패키지 | 사용처 |
|---|---|
| `next` | 앱 틀(위 "스택") |
| `react` | 화면(위 "스택") |
| `react-dom` | 화면 — react 와 짝 |
| `prisma` | 스키마 · 마이그레이션(위 "스택", 7.10.1 고정) |
| `@prisma/client` | DB 접근 — prisma 와 짝 |
| `@prisma/adapter-pg` | PostgreSQL 연결(위 "스택") |
| `better-auth` | 로그인 · 세션(위 "스택") |
| `@better-auth/passkey` | 멀티 디바이스의 패스키 등록 · 서명 검증(2026-12-23, 03-decisions 13-348 · 리뷰 R-292 — `better-auth` 와 같은 버전 1.7.32 고정, MIT. 서버 검증은 이 패키지가 쓰는 `@simplewebauthn/server` 13.3.3). **공개 권고 GHSA-2g3p-m8c9-hhwh 완화(13-386 · 리뷰 R-320)**: 등록 검증 전에 증명 객체를 해석해, 인증서(`x5c`)가 있거나 `none` · 인증서 없는 `packed` 가 아니면 증명문을 삭제한 `none`(`authData` 그대로)으로 치환해 등록한다("none" 요청에도 증명을 반환하는 인증기 — Mozilla 버그 1665466). 해석할 수 없는 값만 거절한다(`core/domain/access/attestation.ts`, CBOR 는 라이브러리 없이). **14 전환 조건**: 플러그인이 server 14 를 요구하는 안정 버전(1.8)에서 `@simplewebauthn/browser` 와 함께 올린다. `overrides` 로 server 14 만 강제하지 않는다(1.7.32 가 쓰는 `supportedCOSEAlgorithmIdentifiers` 가 14.0.2 이후 없음). 전환 때 `registration.supportedAlgorithmIDs` 로 지금 알고리즘 목록을 유지할지 확인한다 |
| `@simplewebauthn/browser` | 멀티 디바이스 화면의 패스키 창(브라우저 WebAuthn 호출) — 위 플러그인이 요구하는 버전(13.3.0 고정, MIT. 14 는 위 플러그인 1.8 안정 버전과 함께 올린다 — 13-386 ⑤). 플러그인의 화면 도구(`passkeyClient`)는 쓰지 않는다 — 같은 일회용 값을 기기 등록 키로도 서명해 함께 보내야 해서 호출 사이에 끼어들 자리가 필요하다 |
| `zod` | api 입력 검사(위 "스택") |
| `node-cron` | 스케줄 작업(위 "쓰지 않는 것" 작업 큐 줄 · 05-operations "스케줄 작업") |
| `pino` | 애플리케이션 로그(절대 규칙 9) |
| `pino-pretty` | 개발 중 로그 보기 |
| `tsx` | 시드 · 서버 명령(`scripts/`) 실행, 제보 작업 스크립트 만들기(`npm run build:intake`) |
| `pretendard` | 글꼴(위 "스택", 1.3.9 고정) |
| `@fontsource/nanum-gothic-coding` | 고정폭 글꼴(위 "스택", 6.0.0 고정) |
| `typescript` | 타입 검사(위 "스택") |
| `vitest` | 단위 · 구조 · DB 테스트(위 "스택") |
| `@playwright/test` | e2e 테스트(위 "스택") |
| `eslint` | 정적 검사 |
| `eslint-config-next` | Next.js 정적 검사 규칙 |
| `@types/node` | Node 타입 |
| `@types/node-cron` | node-cron 타입 |
| `@types/react` | React 타입 |
| `@types/react-dom` | react-dom 타입 |

### 바깥 주소 허용 목록

서버가 외부로 호출하는 곳과, 코드에 기재된 외부 주소는 이 표만이다. **서버 코드(`'use client'` 가 없는 파일)에서 `fetch(` 의 첫 인자가 `/` 로 시작하는 앱 안 주소가 아니면 그 파일이 이 표의 "파일" 칸에 있어야 한다.** 코드의 `http(s)://호스트` 글자도 이 표의 호스트만 쓴다(테스트 파일은 제외하고).

| 호스트 | 파일 | 항목 | 근거 |
|---|---|---|---|
| `endoflife.date` | `core/app/eol/index.ts` | OS 종료일 수집 | 05-operations "OS 종료일 수집" |
| `169.254.169.254` | `core/app/cloud/aws.ts` | 클라우드 목록 대조 — EC2 인스턴스 메타데이터(IMDSv2)에서 인스턴스 역할의 임시 자격. 링크 로컬이라 서버 밖으로 나가지 않는다. `CLOUD_PROVIDER=aws` 일 때만 | 05-operations "클라우드 목록 대조" · 03-decisions 13-280 · 08-cloud |
| `sts.amazonaws.com` | `core/app/cloud/aws.ts` | 클라우드 목록 대조 — 다른 계정의 읽기 전용 역할 맡기(`AssumeRole`, 15분). `CLOUD_AWS_ROLE_ARN` 이 있을 때만 | 05-operations "클라우드 목록 대조" · 03-decisions 13-280 |
| `ce.us-east-1.amazonaws.com` | `core/app/cloud/aws.ts` | 클라우드 사용료 수집 — Cost Explorer `GetCostAndUsage`(읽기 전용, MONTHLY · 계정별, 최근 13개월). 끝점은 us-east-1 하나. 요청당 0.01달러 — 하루 한 번 · 쪽 넘김 몇 번 | 03-flows 38 · 03-decisions 13-342 · 리뷰 R-288 |
| `organizations.us-east-1.amazonaws.com` | `core/app/cloud/aws.ts` | 클라우드 사용료 수집 — 계정 별칭 `ListAccounts`(읽기 전용). 관리 계정 자격일 때만 결과가 있고, 권한이 없으면 별칭 없이 "AWS …끝 4자리" 로 보인다 | 03-flows 38 · 리뷰 R-288 |
| (리전별 Resource Explorer `resource-explorer-2.<리전>.amazonaws.com`) | `core/app/cloud/aws.ts` | 클라우드 목록 대조 — `ListResources`(읽기 전용). 리전은 설치처 설정 `CLOUD_AWS_REGION` 이라 코드에 글자가 없다. 리전 이름 형식만 받는다. SDK 를 넣지 않고 Node 내장 `crypto` 로 서명(Signature Version 4) | 05-operations "클라우드 목록 대조" · 03-decisions 13-280 |
| `oapi.koreaexim.go.kr` | `core/app/fx/koreaexim.ts` | 환율 수집 | 05-operations "환율 수집" |
| `ecos.bok.or.kr` | `modules/cost/ecos.ts` | 소비자물가 수집(인증키는 주소의 한 칸 — 로그 · 오류에 주소를 남기지 않는다) | 05-operations "소비자물가 수집" · 03-decisions 13-189 |
| `login.microsoftonline.com` | `core/app/endpoint/index.ts` · `core/app/workspace/http.ts` | PC 보안 상태 수집 — Microsoft Intune 앱 자격 토큰(읽기 전용 `DeviceManagementManagedDevices.Read.All`). `ENDPOINT_PROVIDER=intune` 일 때만. 자격은 `.env`(비었으면 화면의 Microsoft 연결 — 13-383 ③ · 리뷰 R-316), 로그 · 오류에 남기지 않는다 · 업무 도구 시트 자동 반영 — 클라이언트 자격 토큰(`/oauth2/v2.0/token`, 리뷰 R-293). | 05-operations "PC 보안 상태 수집" · 03-decisions 13-278 |
| `graph.microsoft.com` | `core/app/endpoint/index.ts` · `core/app/workspace/http.ts` | PC 보안 상태 수집 — Graph `deviceManagement/managedDevices` 조회. 다음 쪽 주소도 이 호스트만 따른다 · 업무 도구 시트 자동 반영 — `subscribedSkus` · `users`(GET 만, 리뷰 R-293) · 임직원 자동 반영 — `users`(GET 만, 리뷰 R-300). 요청 인터페이스는 두 기능이 함께 쓰는 `core/app/workspace/http.ts` 하나(13-357 ④). | 05-operations "PC 보안 상태 수집" · 03-decisions 13-278 |
| `oauth2.googleapis.com` | `core/app/workspace/http.ts` | 업무 도구 시트 자동 반영 — Google 서비스 계정 JWT 토큰(`/token`, RS256 · 도메인 전체 위임 `sub`). SDK 를 넣지 않고 Node 내장 `crypto` 로 서명 | 03-flows 41 · 03-decisions 13-349 · 리뷰 R-293 |
| `licensing.googleapis.com` | `core/app/workspace/http.ts` | 업무 도구 시트 자동 반영 — `licenseAssignments.listForProduct`(GET 만, 쪽 넘김 `pageToken`) | 03-flows 41 · 리뷰 R-293 |
| `www.googleapis.com` | `core/app/workspace/http.ts` | 호출하지 않는다 — Google 범위 이름 `https://www.googleapis.com/auth/apps.licensing` · `…/auth/admin.directory.user.readonly` 이 이 호스트 형식이라 코드에 글자가 있다(토큰 요청의 `scope` 값) | 03-flows 41 · 14-3 · 리뷰 R-293 · R-300 |
| `admin.googleapis.com` | `core/app/workspace/http.ts` | 임직원 자동 반영 — Directory API `users.list`(GET 만, 쪽 넘김 `pageToken`, 범위 `admin.directory.user.readonly`) | 03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300 |
| (설치처 Jamf Pro 주소 `JAMF_URL`) | `core/app/endpoint/index.ts` | PC 보안 상태 수집 — Jamf Pro API 토큰 · computers-inventory 조회. 호스트는 설치처 설정이라 코드에 글자가 없다. `https://` 만 받는다 | 05-operations "PC 보안 상태 수집" · 03-decisions 13-278 |
| `account.docusign.com` · `account-d.docusign.com` | `modules/directory/sync.ts` | 보안 서약 자동 수집 — Docusign JWT 토큰(`/oauth/token`) · 계정의 주소(`/oauth/userinfo`). 둘 중 설치처 설정 `DOCUSIGN_AUTH_HOST` 하나(기본 운영 `account.docusign.com`, 테스트 계정 `account-d`). SDK 를 넣지 않고 Node 내장 `crypto` 로 RS256 서명. `PLEDGE_PROVIDER=docusign` 이고 기능이 켜졌을 때만 | 03-flows 34 · 03-decisions 13-290 · 리뷰 R-244 |
| (Docusign 계정의 `base_uri` — `https://<이름>.docusign.net`) | `modules/directory/sync.ts` | 보안 서약 자동 수집 — 완료 봉투 목록 · 서명본(`documents/combined`). 호스트는 `userinfo` 가 주는 값이라 코드에 글자가 없다. `https://` 이고 `.docusign.net` 으로 끝날 때만 토큰을 보낸다 | 03-flows 34 · 리뷰 R-244 |
| `adlnet.gov` | — | 같은 자리, xAPI 동사 식별자(`http://adlnet.gov/expapi/verbs/completed` · `passed`)를 조회 조건 글자로 쓴다. 주소 형식의 이름이라 서버가 호출하지 않는다 | 리뷰 R-244 |
| (설치처 LRS 주소 `XAPI_LRS_URL`) | `modules/directory/sync.ts` | 보안 교육 이수 자동 수집 — xAPI statements 조회(1.0.3). 호스트는 설치처 설정이라 코드에 글자가 없다. `https://` 만 받고, 다음 쪽(`more`)은 같은 출처만 따른다 | 03-flows 34 · 리뷰 R-244 |
| `data.iana.org` | `core/app/domain-check/index.ts` | 도메인 · 인증서 만료 확인 — IANA RDAP 부트스트랩(`/rdap/dns.json`, 주소 글자는 `core/domain/domain-check.ts`). 실행마다 한 번, 10초 | 05-operations "도메인 · 인증서 만료 확인" · 03-flows 33 |
| (부트스트랩이 가리키는 등록 기관 RDAP 서버 · 자산 이름의 443) | `core/app/domain-check/index.ts` | 도메인 · 인증서 만료 확인 — RDAP `domain/{이름}`(https 만, 리디렉션 세 번까지) · 인증서 만료일(TLS 접속만, 본문 없음). 호스트는 자산 이름 · 부트스트랩 값이라 코드에 글자가 없다. 이름이 공인 IP 로만 풀릴 때만 접속 | 05-operations "외부 연동" · 03-flows 33 |
| (설치처 회사 계정 공급자 `OIDC_ISSUER`) | `core/app/access/company.ts` | 회사 계정 로그인 — 이 파일은 접속 보안 상태 줄의 발견 문서 확인(3초)만 호출하고, 로그인은 Better Auth `genericOAuth` 플러그인이 호출한다(설정은 lib/auth.ts). 발견 문서 · 서명 키(JWKS) · 토큰 교환 · 사용자 정보. 호스트는 설치처 설정이라 코드에 글자가 없다. `https://` 만 받는다(같은 서버 안 127.0.0.1 · localhost 만 http — 테스트용) | 03-flows 32 · 03-decisions 13-282 |
| (설치처 감시 서비스의 신호 주소 `HEARTBEAT_URL` · `BACKUP_HEARTBEAT_URL`) | `deploy/ops/heartbeat.sh` | 가동 신호 · 백업 신호(빈 요청, 5초). 앱이 아니라 backup 컨테이너가 호출한다. 호스트는 설치처 설정이라 코드에 글자가 없다. `https://` 만 받는다 | 05-operations "감시 신호가 끊겼을 때" · 03-decisions 13-287 |
| `api.github.com` | `modules/feedback/github.ts` | 의견함의 비슷한 묶음 · 묶음 현황(토큰 없음, 3초) | 03-decisions 13-131 |
| `api.github.com` | `core/app/release/index.ts` | 업데이트 확인 — 공개 릴리스 목록(`repos/{UPDATE_CHECK}/releases`, 토큰 없음, 5초, 하루 한 번). 저장소 이름 말고 보내는 값이 없다. `UPDATE_CHECK=off` 면 호출하지 않는다 | 05-operations "버전 내기와 업데이트 확인" · 03-decisions 13-315 |
| `github.com` | — | 새 이슈 · 비공개 신고 화면 링크. 서버가 호출하지 않는다 — 브라우저가 새 창으로 연다 | 13-71 · 13-129 |
| `hooks.slack.com` | `core/app/notify/index.ts` | 중요 알림 · 테스트 발송(메신저 Slack). 코드에는 받는 형식의 앞부분(`https://hooks.slack.com/services/`)만 있다. 주소의 우선순위는 03-flows 17. 선택한 메신저의 형식이 아닌 주소는 저장하지 않는다 | 05-operations "외부 연동" · 13-147 · 리뷰 R-234 |
| `slack.com` | `core/app/notify/slack.ts` | Slack 발송 채널 — `/api/` 의 `auth.test` · `users.conversations` · `chat.postMessage`(봇 토큰, 10초, 리디렉션 없음) | 03-flows 17 · 13-389 · 리뷰 R-326 |
| `chat.googleapis.com` | `core/app/notify/index.ts` | 메신저 Google Chat 의 수신 웹훅(`https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…`). 받는 형식 · 주소 규칙은 위 줄과 같다 | 05-operations "외부 연동" · 리뷰 R-234 |
| (Teams 워크플로 웹훅 `<이름>.logic.azure.com` · `<이름>.environment.api.powerplatform.com`) | `core/app/notify/index.ts` | 메신저 Microsoft Teams. 주소는 Teams 워크플로가 만들어 앞부분이 설치처마다 달라 코드에는 끝 도메인 형식만 있다. Office 365 커넥터는 2026년 5월에 없어져 워크플로 주소만 받는다. 규칙은 위 줄과 같다 | 05-operations "외부 연동" · 리뷰 R-234 |
| `docs.slack.dev` | — | 메신저 Slack 을 선택하면 "웹훅 주소" · "Slack 토큰" 칸 옆에 보이는 안내 문서 링크. 서버가 호출하지 않는다 — 브라우저가 새 창으로 연다 | 13-147 · 리뷰 R-234 |
| `support.microsoft.com` | — | 같은 자리, 메신저 Microsoft Teams 의 만드는 법 링크(워크플로로 웹훅 만들기). 서버가 호출하지 않는다 | 리뷰 R-234 |
| `developers.google.com` | — | 같은 자리, 메신저 Google Chat 의 만드는 법 링크(수신 웹훅 만들기). 서버가 호출하지 않는다 | 리뷰 R-234 |
| `db-ip.com` | — | 기록 › "접속 위치" 탭 아래 IP 위치 DB 출처 표시 링크(CC BY 4.0 의무). 서버가 호출하지 않는다 — DB 파일은 운영자가 받아 둔다 | 13-257 · 위 "IP 위치 DB" |

### 금지 구문

`child_process` · `eval(` · `new Function(` · `$queryRawUnsafe` · `$executeRawUnsafe` 는 저장소의 코드 파일(`.ts` · `.tsx` · `.js` · `.mjs` · `.cjs`, `node_modules` · `.next` 밖) 어디에도 쓰지 않는다. 예외는 아래 파일뿐이다 — 모두 테스트 · 개발 도구이고 앱에 들지 않는다.

| 파일 | 이유 |
|---|---|
| `tests/arch/deploy.test.ts` | 배포 스크립트가 `.env` 를 읽는 줄을 셸로 실제로 실행해 본다 |
| `tests/app/release-gate.test.ts` | 릴리스 관문 스크립트를 임시 git 저장소에서 실행한다 |
| `tests/app/demo.db.test.ts` | 시드를 따로 실행해 `DEMO_MODE` 가드가 멈추는지 확인한다 |
| `tests/schema/constraints.db.test.ts` | Prisma 를 거치지 않는 SQL 로 DB 제약(CHECK)을 테스트한다 |
| `modules/cost/tests/plan-cost.db.test.ts` | 마이그레이션의 데이터 SQL 을 그대로 다시 실행한다 |
| `tests/app/protective-equipment.db.test.ts` | 마이그레이션의 데이터 SQL(점검 주기 빈 값 채우기, 13-354 · 리뷰 R-298)을 그대로 다시 실행한다 |
| `tests/app/db-roles.db.test.ts` | 배포의 DB 역할 스크립트(`deploy/ops/db-roles.sh`)를 셸로 실행해 그 SQL 을 그대로 실행하고, 앱 · 백업 역할의 권한을 테스트한다(13-268) |
| `tests/arch/supply-chain.test.ts` | 이 가드 자신 — 찾을 글자를 기재해 두고, 가짜 파일로 잡히는지 테스트한다 |
| `.claude/skills/security-audit/validate-findings.test.cjs` | 개발 도구 security-audit(아래)의 자체 테스트 |
| `.claude/skills/security-audit/validate-coverage-ledger.test.cjs` | 개발 도구 security-audit(아래)의 자체 테스트 |

## 제3자 라이선스 (2026-12-26, 03-decisions 13-295 · 리뷰 R-249)

K-ITAM 은 MIT 라이선스로 설치처에 운영 이미지를 넘긴다(13-281). 이미지에 든 제3자 패키지의 고지는 빌드가 자동으로 만들고, 허용 목록 밖 라이선스가 운영 의존성에 들어오면 구조 테스트가 멈춘다. 라이선스 해석은 법률 검토가 아니다 [불확실].

**고지 파일.** Dockerfile 빌드 단계가 `npm prune` 앞에서 `npm sbom --omit=dev --sbom-format spdx`(npm 내장, 새 라이브러리 없음)로 목록을 만들고(npm sbom 은 폴더가 없는 패키지가 있으면 멈춘다), 운영 의존성 정리(R-15 줄들 · elkjs) 뒤에 `scripts/third-party-notices.ts` 가 폴더가 없는 패키지를 제외하고 두 파일을 쓴다.

| 파일(이미지 안) | 내용 |
|---|---|
| `/app/THIRD_PARTY_NOTICES.spdx.json` | SPDX 2.3 목록 — 패키지 · 버전 · 라이선스 · 원본 주소 · 체크섬. 이미지에서 삭제한 패키지는 제외한다 |
| `/app/THIRD_PARTY_LICENSES.txt` | 패키지마다 라이선스 문구(폴더의 LICENSE · COPYING · NOTICE). 폴더에 라이선스 파일이 없으면 라이선스 이름 · 원본 주소만 기재한다 |

로컬에서 같은 파일을 보려면 `npm sbom --omit=dev --sbom-format spdx > sbom.json && node --import tsx scripts/third-party-notices.ts sbom.json <폴더>`.

**허용 목록.** `package-lock.json` 의 운영 의존성(dev 제외, Dockerfile 이 삭제하는 패키지 제외) 라이선스는 아래 표 안이어야 한다. `tests/arch/licenses.test.ts` 가 이 표를 읽어 잠금 파일과 맞댄다. `A AND B` 는 둘 다, `A OR B` 는 하나가 표 안이면 된다. 표 밖 라이선스(GPL · AGPL · EPL · SSPL 등)가 꼭 필요하면 13-295 줄을 먼저 수정하고 이 표에 더한다.

| 라이선스 | 비고 |
|---|---|
| MIT | |
| ISC | |
| BSD-2-Clause | |
| BSD-3-Clause | |
| 0BSD | |
| Apache-2.0 | NOTICE 파일은 고지 묶음에 함께 든다 |
| Unlicense | |
| MPL-2.0 | 파일 단위 공개 — 수정하지 않고 쓴다 |
| OFL-1.1 | 글꼴(pretendard · nanum-gothic-coding) |
| CC-BY-4.0 | 출처 표시(caniuse-lite) |
| LGPL-3.0-or-later | 동적 연결만 — sharp 의 libvips |

**운영 이미지에서 삭제하는 것.** `elkjs`(EPL-2.0)는 Prisma Studio 만 쓰고 운영에서는 Studio 를 실행하지 않아 빌드 단계에서 삭제한다. `@prisma/studio-core` 는 Prisma CLI 가 시작할 때 불러와 남긴다.

## 개발 도구 — 앱에 들어가지 않는 것 (2026-11-28)

개발 에이전트가 읽는 안내서다. `package.json` 에 들지 않고, 앱을 쓰는 사람에게는 변경되는 것이 없다. 비용 ₩0.

| 도구 | 쓰는 때 | 지킬 것 | 결정 |
|---|---|---|---|
| Modern Web Guidance (Google Chrome, Apache-2.0) | 화면 코드(HTML · CSS · 브라우저 쪽 JS)를 쓸 때, 설계 문서 · 시안 · 룰북을 읽은 **다음** | 버전 고정 · 사용 통계 항상 끔(`DISABLE_TELEMETRY=1`) · 설계와 달라지면 코드보다 질문이 먼저 | 03-decisions 13-14 |
| security-audit (Cloudflare, MIT) | 로그인 · 권한 · IP 제한 · 첨부 · 내보내기 · 세션을 변경하는 변경의 리뷰. 전체 감사는 운영 배포 전 1회 · 이후 매년 1회(13-308 — 그 밖에는 운영자가 시킬 때만) | 커밋 고정 · 결과물은 저장소 밖 · 확정된 것만 리뷰 지적으로 · 보고서 요지와 조치 기록은 `docs/implementation/security-check.md` · 운영 · 검증 서버에 실행하지 않음 | 03-decisions 13-15 · 13-308 |
| ZAP 기본 점검 (ZAP 프로젝트, Apache-2.0) — 도커 이미지 `zaproxy/zap-stable` 2.16.1 | CI 의 "자동 웹 점검" 단계 — 변경마다 러너 안의 테스트 서버를 수동 점검으로 훑는다. 예외 목록 밖의 높은 위험이면 실패 | 버전 + digest 고정(`.github/scripts/websec.sh` 한 곳) · 수동 점검만(공격 요청 없음) · 운영 · 검증 서버에 실행하지 않음 · 예외는 이유 필수(`.github/websec/exceptions.tsv`) · 새 액션 없이 `docker run` 으로 부름 | 03-decisions 13-308 |

**지원 브라우저**(2026-11-29, 03-decisions 13-40) — 크롬 · 네이버 웨일 · 엣지 등 크로미움 계열 최신 두 버전에서 모든 기능이 그대로 동작해야 한다. 사파리 · 파이어폭스는 깨지지 않을 만큼만. 이 밖의 브라우저를 위한 대체 코드 · 라이브러리는 넣지 않는다. Modern Web Guidance 가 묻는 "어느 브라우저까지" 의 답이 이것이다.

버전을 올리려면 PR 로 하고 변경된 안내를 PR 에 기재한다. 다른 개발 도구를 들이려면 라이브러리와 같이 먼저 묻는다.

## 재검토 시점

| 항목 | 조건 |
|---|---|
| Next.js | 연 1회. 메이저 출시 후 3개월 |
| Prisma | Better Auth 의 Prisma 8 지원 · 2027-06 · `drizzle-kit` 1.0 정식 출시 |
| Better Auth | 6개월마다 · 보안 공지 발생 시 |
| PostgreSQL | 지원 종료 1년 전 (18 기준 2029-11) |
| Node.js | LTS 종료 1년 전 (26 기준 2028-04) |
| 관리형 DB | 담당자 추가 또는 서버 증설 |
| Tailwind | 화면 수가 두 배 |

위 표는 **변경할지(다른 것으로 갈아탈지)** 를 다시 보는 시점이다. 같은 라이브러리의 버전 올림 · 보안 패치는 시점을 기다리지 않고 주 1회 버전 올림 PR 로 받는다(05-operations "라이브러리 · 이미지 판 올림", 13-288). 메이저 버전 올림 PR 은 이 문서의 "재검토" 조건과 함께 본다.

## 다국어 처리

라이브러리를 쓰지 않는다. 지원 언어는 한국어 한 가지이고, 필요한 것이 "이름으로 문구 꺼내기" 뿐이다.

**지금 코드(2026-12-21 바로잡음, 기획 후보 P-76 · 03-decisions 13-294).** 처음 설계는 `core/i18n.ts` 의 `t(locale, key)` 로 `locales/ko.json` 에서 꺼내는 방식이었으나, 구현은 **TS 객체**로 갔다 — 함수 값(`(day, who) => …`)을 함께 둘 수 있고 키 오타를 타입 검사가 잡기 때문이다. 이 방식을 정본으로 둔다.

```ts
// modules/<이름>/locales/ko.ts — rulebook 04-ui "라벨"
import { common } from '@/core/locales/ko'

export const ko = {
  ...common,
  listTitle: '자산',
}

// 화면 — 객체를 직접 부른다
import { ko } from '../locales/ko'
<h1>{ko.listTitle}</h1>
```

| 항목 | 값 |
|---|---|
| 지원 언어 | `ko` 만. 영어 화면은 제품 범위 결정 대기(P-76 — 수요가 확인되면 결정 보드) |
| 주소 | 모든 화면이 `app/[locale]/…` 아래, 링크 함수(`core/ui/links.ts`)의 첫 인자가 언어 — 둘째 언어를 넣을 때 주소 구조는 그대로 쓴다 |
| 문구가 있는 곳 | 여러 모듈이 쓰는 것은 `core/locales/ko.ts` 의 `common`, 그 모듈만 쓰는 것은 `modules/<이름>/locales/ko.ts`(rulebook 04-ui "라벨"). **화면 파일(.tsx)에 한국어 문구를 직접 쓰지 않는다** — aria-label · title · placeholder 도 문구다. 개발자에게만 보이는 로그 · 내부 오류 문장은 예외 |
| 서버가 만드는 문구 | 오류 문장 · CSV 머리글 · 내보내기 파일 이름 · 알림 글은 한국어로 서버에서 만든다. 둘째 언어를 넣으려면 언어 값을 service 까지 넘겨야 한다(P-76 조사 3절) |

사용자 정의 데이터(분류명 · 속성 라벨 · 직무명 · 조직명)의 다국어는 지금 넣지 않는다(P-76 안 C — 범위 결정 대기). 설치처가 입력하는 값이라 번역도 설치처가 하고, 언어별 이름 칸은 입력을 늘린다(2026-12-18 사람 손 줄이기 원칙).

`next-intl` 을 쓰지 않은 이유는 단일 언어에 의존성을 더할 이유가 없기 때문이다. 언어가 둘 이상 되고 복수형 · 날짜 형식이 필요해지면 그때 교체한다 — 화면이 문구를 locales 객체로만 호출하면 교체 비용은 그 import 자리뿐이다.

## TypeScript 타깃 — ES2022

Next.js 가 만들어 주는 기본값은 `ES2017` 이다. **`ES2022` 로 올렸다.**

이유는 금액 계산이다. 계약 금액을 달로 나눌 때 **부동소수점으로 나누면 12행 합계가 계약 금액과 1원씩 불일치한다.** 원에 소수점이 없으므로 그 오차를 둘 자리가 없다. `BigInt` 로 집계하면 정확하지만 리터럴(`0n`)은 `ES2020` 이상이어야 쓸 수 있다.

외화 환산은 더 위험하다. 금액 상한(12자리)에 환율(1만 단위)을 곱하면 `10^16` 이 되어 `Number` 의 안전 범위(`2^53 ≈ 9×10^15`)를 넘는다. 넘는 순간 조용히 틀린 값이 된다.

실행 환경은 Node 26 이므로 `ES2022` 로 내려갈 일이 없다. 브라우저 쪽은 Next 가 따로 트랜스파일한다.
