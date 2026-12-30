# 06 기술 선택 — 스택을 선택한 이유

> v1.0 · 2026-12-30 · `06-tech-choices.md` 에서 분리했다(03-decisions 13-382). 스택 표와 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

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
