# 설치처 설정값 점검 — `.env` 예시 · 배포 설정 · 문서 대조

> v0.1 · 2026-12-20 · 기획 후보 P-57 의 첫 걸음(`planning-backlog.md`). 13-281(범용 제품 — 회사마다 다른 값은 설정값) 뒤로 설치처가 적는 값이 늘어, 코드가 읽는 값 · 예시 파일 · 운영 배포 설정(`deploy/compose.yml`) · 05-operations 를 한 번 맞춰 봤다. 코드 · 화면은 변경하지 않는다. 판단은 13-292 · R-246 으로 개설.

## 1. 왜 보나

- 설치하는 조직은 `deploy/env.example` 을 복사해 `.env` 를 채운다(05-operations "환경과 비밀"). **예시 파일에 없는 값은 있는지 모르고, 배포 설정이 컨테이너에 넘기지 않는 값은 적어도 듣지 않는다.**
- 13-278 · 13-280 · 13-282 · 13-291 로 공급자 선택 값이 계속 늘고, 열린 지적(R-237 · R-244 · R-245)도 값을 더한다. 값마다 정본 표가 없어 지적마다 예시 파일 · 배포 설정 · 문서를 각자 수정하고 있다.

## 2. 대조 방법

1. 코드가 읽는 값: `app` · `core` · `lib` · `modules` · `scripts` 의 `process.env.X`, `deploy` 스크립트의 `${X}`.
2. 예시 파일: 루트 `.env.example`(개발) · `deploy/env.example`(운영).
3. 운영 컨테이너에 넘기는지: `deploy/compose.yml` 의 `environment`(앱 · 백업 · 인증서 서비스).
4. 05-operations 에 이름이 적혔는지.

스크립트 안에서만 쓰는 이름(이미지 이름 · 임시 경로 등)은 설정값이 아니라서 뺐다.

## 3. 나눈 결과

| 묶음 | 값 | 상태 |
|---|---|---|
| 필수 | `LEDGER_HOST` · `BETTER_AUTH_SECRET` · `POSTGRES_*` · `DB_APP_*` · `DB_BACKUP_*`(빈 값은 배포가 채움) | 맞음 |
| 인증서 | `ACME_DNS_PROVIDER` · `ACME_EMAIL` · 업체 키(`CF_DNS_API_TOKEN` · `AWS_HOSTED_ZONE_ID` 등) | 맞음 |
| 백업 | `BACKUP_TARGET` · `BACKUP_S3_*` · `BACKUP_LOCAL_PATH` | 맞음 |
| 공급자 선택 | `MESSENGER` · `MESSENGER_WEBHOOK_URL` · `OIDC_*` · `ENDPOINT_PROVIDER`(+ Intune · Jamf 값) · `CLOUD_PROVIDER`(+ `CLOUD_AWS_*`) | 맞음 |
| 외부 조회 키 | `KOREAEXIM_API_KEY` | 맞음 |
| 외부 조회 키 | `ECOS_API_KEY`(소비자물가, 13-189) | **빈 곳 ①** |
| 제품 동작 | `FEEDBACK_REPO`(제보 저장소, 13-129) | **빈 곳 ②** |
| 제품 동작 | `ACCESS_GEO_CSV`(접속 위치 판정 자료, 13-257) | 맞음 |
| 운영 경보 기준 | `CERT_WARN_DAYS`(30) · `DISK_WARN_PERCENT`(80) · `TIME_WARN_SECONDS`(1) · `DUMP_KEEP_DAYS`(30) | **빈 곳 ③** |
| 예전 이름 | `SLACK_WEBHOOK_URL`(R-234 뒤 `MESSENGER_WEBHOOK_URL` 의 예전 이름) | 맞음 — 예시 파일에 예전 이름이라고 적혀 있음 |
| 개발 · 검증 전용 | `DATABASE_URL`(운영은 배포가 만듦) · `DEMO_MODE` · `DEMO_ADMIN_*` · `E2E_*` · `SEED_ADMIN_PASSWORD` · `SCHEDULER`(운영은 배포 설정이 `on`) · `FILE_STORE`(`db` 만 구현) | 맞음 — 운영 예시에 넣지 않음 |

## 4. 빈 곳

### ① 운영에서 소비자물가 수집이 항상 건너뛴다

- 코드(`modules/cost/service.ts` `runCpiCollect`)는 `ECOS_API_KEY` 가 없으면 경고 로그만 남기고 수집을 건너뛴다.
- `deploy/compose.yml` 앱 서비스에 이 값이 없고, `deploy/env.example` 에도 없다. 그래서 운영 `.env` 에 키를 적어도 앱 컨테이너에 닿지 않는다. 환율 키(`KOREAEXIM_API_KEY`)는 같은 자리에 넘기고 있어 짝이 어긋났다.
- 결과: 소프트웨어 "내년 예상 인상률" 이 항상 직접 입력이 된다. 사람 손을 줄이는 원칙(2026-12-18)과도 어긋난다.

### ② 운영에서 제보 저장소를 변경하거나 끌 수 없다

- 13-129 · 05-operations 는 "설치본이 자기 저장소로 바꿀 수 있고, `off` 면 Git 작업을 잠근다" 고 적었다.
- `deploy/compose.yml` 이 `FEEDBACK_REPO` 를 넘기지 않아 운영 앱은 항상 기본값(제품 제보 저장소)을 쓴다. 설치처가 `off` 로 두려 해도 듣지 않는다.
- 범용 제품에서는 제보를 제품 저장소로 받지 않으려는 설치처가 있을 수 있어 이 값이 실제로 들어야 한다.

### ③ 운영 경보 기준값을 적을 자리가 없다

- 네 값은 스크립트 안 기본값으로만 있다. 백업 컨테이너 · 시각 점검 서비스가 `.env` 를 읽지 않아(`DUMP_KEEP_DAYS` 만 배포 스크립트 실행 환경에서 읽음) 지금은 변경할 길이 없다.
- 1인 운영 기본값으로 충분하고 변경할 일이 드물다. **설정으로 열지 않고 기본값을 05-operations 표에 적어 두는 것으로 닫는다**(기획 판단). 변경할 필요가 생기면 그때 지적을 연다.

### ④ 정본 표가 없다

- 값이 05-operations 의 여러 절(외부 연동 · 환경과 비밀 · 백업 · 배포)과 `deploy/README.md` 에 흩어져 있다.
- 05-operations "환경과 비밀" 아래에 **"설치처 설정값" 표 한 장**(이름 · 묶음 · 필수 여부 · 기본값 · 비우면 어떻게 되는지 · 비밀 여부 · 근거)을 정본으로 두고, 새 값을 더하는 지적은 이 표 · `deploy/env.example` · `deploy/compose.yml` 을 함께 수정하게 한다.
- 테스트: 앱 코드가 읽는 값이 `deploy/env.example`(또는 "개발 · 검증 전용" 목록)에 있고, 앱 컨테이너 `environment` 에도 있는지 대조하는 구조 테스트. 다음 지적이 값을 빠뜨리면 CI 가 잡는다.

## 5. 판단

- 화면에 늘거나 바뀌는 것이 없다. 이미 정한 결정(13-129 · 13-189)이 운영에서 실제로 동작하도록 배포 설정을 맞추는 일이라 **기획 판단**으로 지적을 연다 → 13-292 · R-246.
- 열린 지적(R-237 · R-244 · R-245)이 더할 값은 R-246 이 만든 표 · 테스트를 따른다. R-246 보다 먼저 닫히면 R-246 이 그 값을 표에 함께 넣는다.
