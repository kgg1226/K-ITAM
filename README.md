# K-ITAM

회사의 IT 자산(하드웨어 · 소프트웨어 · 클라우드 · 도메인)의 정보 · 수명 주기 · 갱신 · 비용을 통합 관리하는 웹 시스템입니다. ISMS-P 인증 대응을 전제로 설계했습니다.

> v1.1 · 2026-12-28

## 사전 요구 사항

- Node.js 26
- Docker(개발용 PostgreSQL 18 을 실행합니다)

## 설치와 실행

**1. 저장소를 복제하고 의존성을 설치합니다.**

```bash
git clone https://github.com/kgg1226/k-itam.git
cd k-itam
npm ci
```

**2. 환경 변수 파일을 생성합니다.** `.env.example` 을 `.env` 로 복사하고 `****` 로 표시된 값을 입력합니다. `.env` 는 저장소에 커밋하지 않습니다.

```bash
cp .env.example .env
```

| 환경 변수 | 입력할 값 |
|---|---|
| `POSTGRES_PASSWORD` · `DATABASE_URL` | 직접 지정한 DB 비밀번호. 두 변수에 같은 값을 입력합니다 |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` 로 생성한 값 |
| `SEED_ADMIN_PASSWORD` | 초기 관리자 비밀번호. 15자 이상으로 지정합니다 |

나머지 값은 비워 두어도 실행됩니다. 화면(E2E) 테스트를 실행할 때만 `E2E_PASSWORD` · `E2E_NEW_PASSWORD` 를 입력합니다.

**3. DB 컨테이너를 실행하고 마이그레이션과 초기 데이터(시드)를 적용합니다.**

```bash
docker compose up -d --wait
npx prisma generate
npm run db:deploy
npm run db:seed
```

**4. 앱을 실행합니다.**

```bash
npm run dev
```

`http://localhost:3000` 에 접속해 `admin@asset-ledger.local` 과 `SEED_ADMIN_PASSWORD` 값으로 로그인합니다. 최초 로그인 시 비밀번호를 변경해야 합니다. `127.0.0.1` 로 접속하면 출처(Origin) 검증에서 로그인이 거부되므로 `localhost` 로 접속합니다.

## 테스트

| 명령 | 확인하는 것 |
|---|---|
| `npm run test:arch` | 모듈 층 · 이름 · 문서 규칙 |
| `npm test` | 단위 테스트(위 구조 테스트 포함) |
| `npm run test:db` | DB 통합 테스트. 3번을 완료한 뒤 실행합니다 |
| `npx next typegen && npx tsc --noEmit` | 타입 |
| `npm run test:e2e` | 화면 테스트. `npm run build && npm run start` 로 앱을 실행한 뒤 다른 창에서 실행합니다 |

자세한 확인 순서는 `docs/implementation/verify.md` 에 있습니다.

## 문서

작업에 따라 읽을 문서는 `CLAUDE.md` 의 "작업 전에 읽을 것" 표에 있습니다. 서버에 배포하는 방법은 `deploy/README.md` 에 있습니다.

## 라이선스

K-ITAM 은 MIT 라이선스입니다(`LICENSE`). 운영 이미지에 든 제3자 패키지의 고지는 이미지 안 `/app/THIRD_PARTY_LICENSES.txt`(라이선스 문구)와 `/app/THIRD_PARTY_NOTICES.spdx.json`(SPDX 목록)에 있습니다 — 만드는 법은 `docs/design/06-tech-choices.md` "제3자 라이선스".
