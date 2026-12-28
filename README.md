# K-ITAM

회사의 IT 자산(하드웨어 · 소프트웨어 · 클라우드 · 도메인)의 정보 · 수명 · 갱신 · 비용을 한곳에서 관리하는 웹 시스템입니다. ISMS-P 인증 대응을 전제로 만들었습니다.

> v1.0 · 2026-12-28

## 필요한 것

- Node.js 26
- Docker(개발용 PostgreSQL 18 을 실행합니다)

## 설치와 실행

**1. 저장소를 받고 패키지를 설치합니다.**

```bash
git clone https://github.com/kgg1226/k-itam.git
cd k-itam
npm ci
```

**2. 설정 파일을 만듭니다.** `.env.example` 을 `.env` 로 복사하고 `****` 자리를 채웁니다. `.env` 는 저장소에 올리지 않습니다.

```bash
cp .env.example .env
```

| 이름 | 넣을 값 |
|---|---|
| `POSTGRES_PASSWORD` · `DATABASE_URL` | 직접 정한 DB 비밀번호. 두 곳에 같은 값을 넣습니다 |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` 로 만든 값 |
| `SEED_ADMIN_PASSWORD` | 첫 관리자 비밀번호. 15자 이상으로 정합니다 |

나머지 값은 비워 두어도 실행됩니다. 화면 테스트를 실행할 때만 `E2E_PASSWORD` · `E2E_NEW_PASSWORD` 를 채웁니다.

**3. DB 를 실행하고 표와 첫 계정을 만듭니다.**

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

`http://localhost:3000` 에 접속해 `admin@asset-ledger.local` 과 `SEED_ADMIN_PASSWORD` 값으로 로그인합니다. 첫 로그인 때 비밀번호를 변경합니다. 주소를 `127.0.0.1` 로 입력하면 로그인이 거절되므로 `localhost` 로 접속합니다.

## 테스트

| 명령 | 확인하는 것 |
|---|---|
| `npm run test:arch` | 모듈 층 · 이름 · 문서 규칙 |
| `npm test` | 단위 테스트(위 구조 테스트 포함) |
| `npm run test:db` | DB 를 쓰는 테스트. 3번을 마친 뒤 실행합니다 |
| `npx next typegen && npx tsc --noEmit` | 타입 |
| `npm run test:e2e` | 화면 테스트. `npm run build && npm run start` 로 앱을 실행한 뒤 다른 창에서 실행합니다 |

자세한 확인 순서는 `docs/implementation/verify.md` 에 있습니다.

## 문서

작업에 따라 읽을 문서는 `CLAUDE.md` 의 "작업 전에 읽을 것" 표에 있습니다. 서버에 배포하는 방법은 `deploy/README.md` 에 있습니다.

## 라이선스

K-ITAM 은 MIT 라이선스입니다(`LICENSE`). 운영 이미지에 든 제3자 패키지의 고지는 이미지 안 `/app/THIRD_PARTY_LICENSES.txt`(라이선스 문구)와 `/app/THIRD_PARTY_NOTICES.spdx.json`(SPDX 목록)에 있습니다 — 만드는 법은 `docs/design/06-tech-choices.md` "제3자 라이선스".
