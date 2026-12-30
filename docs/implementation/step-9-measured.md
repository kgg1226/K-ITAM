# 단계 9 — 실측 기록

> v1.2 · 2026-12-31 · 운영과 같은 DB 역할로 실행한 결과 추가(13-406). v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `step-9.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 확인한 것 — 실측 (2026-11-09)

추측으로 기재하지 않았다. 각 실험은 이 작업 환경의 PostgreSQL 18 과 실제 코드로 실행했다. 실험용 임시 스크립트는 삭제하고 커밋하지 않았다.

### 1. 작업 잠금이 배포 중 겹침을 막는가

05-operations "어디서 도나" 는 `pg_try_advisory_lock` 으로 기재했다. 하지만 코드(`withJobLock`)는 `prisma.$transaction` 안에서 **`pg_try_advisory_xact_lock`** 을 잡고, 그 트랜잭션 안에서 작업을 실행한다(상한 120초). 세션 잠금을 쓰지 않는 이유는 `lock.ts` 의 주석에 있다. Prisma 풀은 같은 커넥션을 보장하지 않아, 잠금을 해제하는 쪽이 다른 커넥션이 될 수 있다. 05-operations 의 문장을 코드와 일치하게 수정했다.

실험: 별개의 Node 프로세스 둘·셋이 실제 `withJobLock('probe', …)` 을 호출한다. 배포 중 구·신 컨테이너가 같은 DB 를 보는 상황과 같다.

| 경우 | 배치 | 결과 |
|---|---|---|
| A | 둘을 동시에 시작, 3초 잡음 | 하나만 돎(3190ms). 다른 하나는 192ms 만에 건너뜀 |
| B | 첫째(1초 잡음)가 끝난 뒤 2초 지나 둘째 시작 | **둘 다 돎** |
| C | 셋을 0.5초 간격, 2초 잡음 | 첫째만 돎. 둘째·셋째는 건너뜀 |
| D | 첫째가 135초 잡음. 60초에 둘째, 125초에 셋째 | 60초의 둘째는 건너뜀. **125초의 셋째는 잠금을 잡고 돎.** 첫째는 일을 135초에 마쳤지만 "만료된 트랜잭션은 커밋할 수 없다" 로 거부됨 |

결론은 셋이다.

- **겹쳐 실행되는 것은 차단한다.** 05-operations 의 전제는 이 범위에서 맞다.
- **앞 실행이 끝난 뒤의 다시 실행은 차단하지 않는다**(B). 그래서 작업은 두 번 실행되어도 결과가 같아야 한다. 아홉 개가 모두 그렇다(아래 표).
- **120초를 초과하면 잠금이 먼저 해제된다**(D). 작업은 끝까지 돌지만 스케줄러는 "작업 실패" 로 남긴다 → Q7.

Q2 가 (나) 블루-그린 배포로 정해져 **배포 중 두 컨테이너가 실제로 동시에 실행된다.** 잠금은 필수다. 두 컨테이너가 같은 분에 같은 작업을 호출하는 구간은 9-C 에서 실제 컨테이너로 측정한다.

### 2. `BETTER_AUTH_URL` 이 실제 도메인과 다르면

실험: `npm start` 로 실행한 서버에 틀린 비밀번호로 로그인을 보낸다. 요청마다 다른 `X-Real-IP` 를 써서 속도 제한에 도달하지 않게 했다. 401 은 출처 검사를 **통과**한 뒤 비밀번호에서 차단된 것이고, 403 은 출처 검사에서 차단된 것이다.

| 서버 `BETTER_AUTH_URL` | 요청 `Origin` | 결과 |
|---|---|---|
| `http://localhost:3000` | `http://localhost:3000` | 401 |
| `http://localhost:3000` | `http://127.0.0.1:3000` | **403** |
| `http://localhost:3000` | `https://ledger.example.test` | **403** |
| `http://localhost:3000` | (없음) | 401 |
| `https://ledger.example.test` | `https://ledger.example.test` | 401 |
| `https://ledger.example.test` | `http://ledger.example.test` | **403** |
| `https://ledger.example.test` | `https://other.example.test` | **403** |
| `https://ledger.example.test` | `http://localhost:3000` | **403** |

403 마다 서버 로그에 `[Better Auth]: Invalid origin: …` 이 남았다. `ledger.example.test` 는 실험용 이름이고 운영 도메인이 아니다.

- **스킴과 호스트가 정확히 같아야 한다.** `http` 와 `https` 가 다르기만 해도 403 이다. 운영 값은 `https://<회사 도메인 아래 이름>` 이다(Q1 — 2026-12-16 13-243 공인 인증서. 예전에는 사내 CA 와 내부 이름, 13-335 로 문구 수정).
- `Origin` 이 없는 요청은 검사하지 않는다. 브라우저는 POST 에 항상 `Origin` 을 포함하므로 실제 로그인은 항상 검사를 받는다.
- 기준 주소가 `https` 이면 세션 쿠키가 `__Secure-better-auth.session_token` 으로 변경되고 `Secure` 가 추가된다. 기기 쿠키 `ledger_device` 도 `Secure` 가 추가된다. 그 쿠키로 보호 경로를 열면 200 이었다. 앱은 `auth.api.getSession` 으로 읽으므로 이름이 변경되어도 맞게 읽는다. **같은 값을 접두어 없이 보내면 307 → `/ko/login`** 이었다. 그래서 SSH 터널로 `http://…:3000` 에 접속하면 로그인이 유지되지 않는다. 운영 확인은 운영 도메인으로 한다.
- 로그인 안 된 요청의 리다이렉트는 `Host` 를 `app:3000` · 운영 도메인 · `X-Forwarded-Host` 중 무엇으로 줘도 `location: /ko/login`(상대 경로)이었다.

**아직 확인하지 못한 것은 운영 값 자체다.** 내부 이름은 9-A 에서 정한다(Q1). EC2 에서 같은 표의 첫 줄과 셋째 줄(같은 이름 401, 다른 이름 403)을 다시 실행한다.

### 3. Compose 가 app 을 바꿀 때 구·신이 겹치는가

Q2 의 근거다. 이 작업 환경에 Docker 데몬을 실행했다. 시작·종료 시각을 파일에 기재하는 작은 이미지 두 벌(v1·v2)로 쟀다. 종료 신호를 받으면 2초 뒤 끝나게 했다.

| 방식 | 기록 | 겹침 |
|---|---|---|
| 기본 — 이미지 태그만 변경해 `compose up -d` | v1 시작 → (2초) v1 종료 신호 → (2초) v1 끝 → (1초) v2 시작 | **없음.** 종료 신호부터 v2 시작까지 약 3초 비어 있음 |
| 새 것 먼저 — `--scale app=2 --no-recreate` | v1 시작 → v2 시작 → (3초) v1 종료 신호 | **있음** |
| 이어서 구 것을 멈추고 `--scale app=1 --no-recreate` | v2 종료 → v2 끝 → **v1 다시 시작** | Compose 가 번호가 큰 쪽(새 것)을 삭제하고 중지한 1번(구 것)을 다시 기동했다 |

05-operations 가 말한 "60초쯤 함께 떠 있음" 은 기본 교체에서는 생기지 않는다. 새 것을 먼저 실행하려면 Compose 의 축소 동작을 거스르는 별도 절차가 필요하다. 실제 EC2 에서 Next 가 기동하는 데 걸리는 시간은 아직 측정하지 못했다 [불확실]. 그 시간만큼 서비스가 중단된다.

## 작업 아홉 개 — 두 번 돌아도 같은가

> **정정(2026-11-12, R-14).** 이 절을 쓸 때 실제로 등록돼 돌던 작업은 **여섯**이었다. 아래 표의 `export-*` 셋은 `modules/evidence/slot.ts` 에 선언만 돼 있고 `modules/index.ts` 의 `slots` 에 evidence 가 없어 `allJobs()` 에 포함되지 않았다 — 선언을 집계하고 모인 결과를 집계하지 않았다(07-pitfalls 67). 셋의 "두 번째 실행" 은 코드로 본 그대로 맞다. R-14 에서 evidence 를 등록하고 아래 "등록되지 않은 작업" 다섯을 만들어 지금은 **열넷**이다. 정본은 05-operations 의 표이고 `tests/arch/jobs.test.ts` 가 `allJobs()` 와 대조한다.

실측 1-B 처럼 이어서 두 번 실행되면 둘 다 실행된다. 그래서 작업마다 두 번째 실행이 무엇을 하는지 코드로 확인했다.

| 작업 | 시각 | 두 번째 실행이 같은 결과를 보장하는 장치 |
|---|---|---|
| `fx-collect` | 매일 11:00 | (날짜, 통화) 고유 + `skipDuplicates`. 이미 있는 날짜는 덮어쓰지 않음 |
| `os-eol-collect` | 매월 1일 03:00 | 고유 + `skipDuplicates`. 실패 알림은 `EOL_SCHEMA:<제품>:<한국 날짜>` |
| `notify-flush` | 1분마다 | `PENDING` 만 집고 `SENT` 로 변경한다. 앞 실행이 끝난 뒤에는 안전하다. 겹쳐도 보내기 전에 비교·교환으로 집으므로 한 행은 한 번만 보낸다(Q7 — 수정 전에는 갱신에 상태 조건이 없어 두 번 보낼 수 있었다) |
| `expiry-daily` | 매일 09:00 | `dedupeKey = EXPIRY_DAILY:<날짜>` 부분 유니크 |
| `audit-escalate` | 매일 03:00 | `status: 'MISSING'` 을 조건으로 건 `updateMany`. 알림은 `audit-escalate:<한국 날짜>` |
| `import-cleanup` | 매일 02:00 | `fileKey` 를 조건으로 건 `updateMany`, `deleteMany` 의 `count === 0` 이면 기록하지 않음 |
| `export-monthly` | 매월 1일 09:00·10·20·30 | 있으면 건너뜀 + `period` 고유. 충돌하면 `created: false` |
| `export-catch-up` | 매일 10:00 | 위와 같음 |
| `export-cleanup` | 매일 02:00 | `deleteMany` 의 `count === 0` 이면 기록하지 않음 |

### 05-operations 표에 있으나 등록되지 않은 작업

표와 `allJobs()` 를 대조하여 보니 아래가 비어 있다. 코드에서 `deleteMany`·작업 이름을 찾아 확인했다.

| 05-operations 의 작업 | 현재 | 비고 |
|---|---|---|
| DB 덤프(04:00) · 백업 검증(05:00) | 없음 | backup 컨테이너의 일이다. 9-D 에서 만든다 |
| 초기화 필요 알림(48시간마다) | **없음** | 03-flows 5 "초기화 필요 → 48시간마다 알림 반복" |
| 보관 정리 — `asset_event` 3년 | **없음** | |
| 보관 정리 — `login_log` 1년 | **없음** | 절대 규칙 9 의 "`attemptedId` 는 1년 뒤 삭제된다" 를 지키는 작업이다 |
| 보관 정리 — `notification_log` 1년 | **없음** | |
| 보관 정리 — `person.retainUntil` 경과 알림 | **없음** | 자동 삭제가 아니라 담당자 알림이다 |

1년·3년짜리는 운영을 시작해도 당장 삭제할 행이 없다. 단계 9 에 넣지 않고 리뷰 지적 **R-14** 로 열었다(Q8).

**R-14 에서 다섯을 만들었다(2026-11-12).** 각자 테이블을 소유한 모듈이 담당한다.

| 작업 | 주인 | 시각 | 두 번째 실행이 같은 결과를 보장하는 장치 |
|---|---|---|---|
| `wipe-required-remind` | lifecycle | 매일 09:00 에 깨어나 이틀에 한 번 | `dedupeKey = WIPE_REQUIRED:<한국 날짜>`. 날짜 일련번호가 홀수인 날은 아무것도 하지 않음 |
| `asset-event-cleanup` | lifecycle | 매일 02:00 | 기준이 시각이 아니라 한국 날짜(3년 전 같은 날 00:00). `deleteMany` 의 `count === 0` 이면 기록하지 않음 |
| `login-log-cleanup` | ip-guard | 매일 02:00 | 위와 같음(1년) |
| `notification-cleanup` | core(`core/app/notify`) | 매일 02:00 | 위와 같음(1년). `notification_log` 는 core 의 표라 모듈이 삭제할 수 없다 |
| `person-retention-remind` | directory | 매일 02:00 | `dedupeKey = PERSON_RETENTION:<한국 날짜>`. 사람은 변경하지 않음 |

코드로 읽은 것이 아니라 **실행해서 본 것이다** — `tests/app/jobs.db.test.ts` 가 다섯을 `allJobs()` 에서 이름으로 꺼내 시계를 고정하고 두 번씩 실행한다.

## 만든 것과 실측 (2026-11-09 · 6 ~ 8 은 2026-12-22 다시 · 10 은 2026-12-23)

**EC2 대신 이 작업 환경의 Docker 로 운영 구성을 그대로 실행했다.** 같은 이미지·같은 Compose·같은 nginx 설정·같은 스크립트다. 다른 것은 셋 — 클라이언트가 같은 호스트에 있어 nginx 가 보는 주소가 도커 게이트웨이(172.19.0.1)라는 것, S3 대신 S3 호환 대역(moto)을 쓴 것, Slack 대신 받은 본문을 파일로 기재하는 가짜 웹훅을 쓴 것. 대역 주소와 가짜 키는 `COMPOSE_OVERRIDE` 로 전달한 검증용 override 파일에만 있고 저장소에 없다.

| 파일 | 작업 |
|---|---|
| `Dockerfile` | 운영 이미지. 복구 명령 둘이 돌도록 `tsx`·소스·prisma CLI 를 함께 둔다(→ `tsx` 를 운영 의존성으로 옮겼다) |
| `deploy/compose.yml` | nginx·app-blue·app-green·postgres·backup, 볼륨 넷 |
| `deploy/nginx/templates/default.conf.template` | 세 줄 + `X-Forwarded-Host` 비우기 · 내부 이름 아닌 SNI 는 손잡기 거절 · upstream 은 `run/nginx/active-app.conf` 한 줄 |
| `deploy/deploy.sh` | 블루-그린 배포(위 절) |
| `deploy/restore.sh` | 리허설·실제 복구 한 스크립트 |
| `deploy/backup/` | 덤프·업로드·검증·점검(디스크·인증서)·crontab(KST) |
| `deploy/ops/alert.sh` | Slack 운영 경보. 주소를 출력하지 않는다 |
| `deploy/acme/` | 공인 인증서 발급 · 갱신(DNS-01, lego) — 2026-12-16 13-243 · R-178. 예전 `deploy/ca/`(사내 CA)는 삭제했다 |
| `.github/workflows/ci.yml` | `step-9.md` "GitHub Actions" |
| `deploy/README.md` | 운영 절차서 — 처음 설치·배포·복구·리허설·인증서 |

### 4. nginx 가 `X-Real-IP` 를 덮어쓰고, Better Auth 가 같은 값을 읽는가

nginx 를 거쳐 로그인했다. 요청마다 **위조한** `X-Real-IP`·`X-Forwarded-For` 를 붙였다.

| 시도 | 추가한 위조 헤더 | 결과 |
|---|---|---|
| 틀린 비밀번호 | `X-Real-IP: 203.0.113.11` · `XFF: 198.51.100.11` | 401 |
| 1.2초 뒤 틀린 비밀번호 | `X-Real-IP: 203.0.113.22` · `XFF: 198.51.100.22` | **429** — Better Auth 가 두 요청을 **같은 IP** 로 집계했다(로그인 10초 1회, R-9) |
| 11초 뒤 맞는 비밀번호 | `X-Real-IP: 203.0.113.33` | 200, `__Secure-better-auth.session_token`·`ledger_device` |

저장된 값 — `login_log.ip` 두 줄과 `session.ipAddress` 가 모두 **172.19.0.1**(nginx 가 본 `$remote_addr`)이다. 위조한 203.0.113.x·198.51.100.x 는 어디에도 없다. 앱의 `clientIp()` 와 Better Auth `advanced.ipAddress` 가 **같은 값**을 읽는다.

EC2 에서는 같은 위치에 **실제 사용자 IP** 가 설정되어야 한다(앞에 로드밸런서가 없으므로). 그 확인은 "EC2 에서만 볼 수 있는 것".

### 5. 배포 중 두 벌이 함께 뜬 동안 예약 작업이 겹치는가

blue 가 받는 중에 green 을 실행해 **8분** 동안 두 벌을 함께 두었다(둘 다 `SCHEDULER=on`). 1분마다 실행되는 `notify-flush` 의 "작업 완료" 로그를 집계했다(건너뜀은 운영에서 debug 라 출력되지 않는다).

| 분 | 돈 색 |
|---|---|
| 22:19 | **blue(.003~.024) 다음 green(~.138)** — 같은 분에 둘 다 |
| 22:20~22:23, 22:25, 22:26 | blue 만 |
| 22:24 | green 만 |

**동시에 실행된 것은 0번, 같은 분에 연속으로 실행된 것이 1번.** green 은 방금 기동한 컨테이너라 첫 DB 연결이 늦어 잠금을 잡으러 갔을 때 blue 가 이미 끝나 있었다. 실측 1-B(이어서 다시 실행은 차단하지 않는다)가 실제 컨테이너에서 그대로 나왔다. 그래서 **잠금은 동시 실행을 차단하고, 같은 분의 재실행은 작업의 멱등성이 받는다** — 알림 발송은 Q7 의 집기, 나머지 여덟은 "작업 아홉 개" 표의 장치. 질문 "pg_try_advisory_lock 이 겹침을 막는가" 의 답은 **"동시 실행은 막는다. 한 번만 돈다는 보장은 아니다"** 다.

### 6. 배포 — 정상 교대와 두 가지 실패 (2026-12-22 다시 실측, 리뷰 R-284 — 2026-11-09 결과는 git 이력)

main(`54c066df`)으로 운영 이미지를 새로 빌드해 같은 방식으로 실행했다. 2026-11-09 과 다른 점 — DB 접속 역할이 셋(소유 · 앱 · 백업, 13-268), 인증서는 acme 컨테이너가 저장하는 위치에 같은 이름(`asset.example.com`)의 자체 서명을 미리 두고 신뢰는 `CURL_CA_BUNDLE` 로 줬다(R-283 과 같은 방식, acme 는 덧붙임 파일에서 발급 없이 대기만). 백업 위치는 S3 호환 대역 대신 `BACKUP_TARGET=local`, 메신저 웹훅은 비워 경보를 `run/ops/alerts.log` 로 봤다. 이 환경은 데몬 소켓이 없어 `dockerd` 를 직접 실행했다.

| 경우 | 결과 |
|---|---|
| 운영 이미지 빌드 | 검사 둘(의존 관계가 없는 패키지 0 · musl 바이너리 있음) 통과. `npm ci` 82초 · 빌드 69초. 프록시 뒤라 `--network host` 와 프록시 · CA 빌드 인자를 줬다 |
| 네트워크를 차단하고 실행 | `Ready in 147ms`, `Downloading swc` 없음 |
| 첫 배포(요청을 받는 컨테이너 없음) | 역할 둘(`ledger_app` · `ledger_backup`, 둘 다 superuser 아님)을 만들고 `.env` 에 채움 → 마이그레이션 65건 → blue healthy(6초) → nginx 전환 → nginx 를 거친 확인 3번 → 끝(31초). 배포 기록 한 줄(결과 성공 · 커밋 · PR) |
| 첫 배포 뒤 권한 | 앱 컨테이너는 `ledger_app` 으로 접속. 앱 역할 `asset_event` 추가 가능 · 수정 불가, 백업 역할 읽기 가능 · 추가 불가 |
| `deploy/README` "처음 설치" 5 — 시스템 운영자 시드 | 앱 역할 그대로 성공 |
| 위조 `X-Real-IP` · `X-Forwarded-For` 로 틀린 비밀번호 두 번(1.2초 간격) → 11초 뒤 맞는 비밀번호 | 401 → **429** → 200. `login_log.ip` · `session.ipAddress` 가 모두 도커 게이트웨이(172.18.0.1) — 위조 값은 어디에도 없음 |
| 정상 교대 blue→green, 0.2초마다 요청 | **108건 모두 200**(19초) |
| (A) 컨테이너 헬스체크를 끝내 통과하지 못하는 이미지 | 60초 뒤 새 컨테이너를 내림, **요청 332건 모두 200**. 상태 파일 되돌림, 배포 기록 실패(단계 HEALTH), 경보. 이미지 목록 그대로 |
| (B) 컨테이너 안에서는 healthy, nginx 로는 닿지 않는 이미지(다른 포트) | healthy(6초) → nginx 전환 → 60초 동안 통과 못 함 → **nginx 를 이전 컨테이너로 되돌림**, 새 컨테이너 내림, 배포 기록 실패(단계 NGINX · 이전 버전으로 복귀), 경보. **이 60초 동안 502**(369건 중 286건) |
| 배포를 세 번 넘게 한 뒤 `docker image ls` | app 이미지 **둘**(두 컨테이너의 것). 실패한 두 이미지는 삭제됨. backup · nginx · postgres 이미지 그대로 |
| 상태 파일을 비우고 배포 | 삭제하지 않고 경보 한 통 — "상태 파일에 두 벌의 이미지가 다 적혀 있지 않다" |
| Actions 가 SSM 으로 보낼 명령 그대로(이미지에서 `deploy/` 꺼내기 → deploy.sh) | `.env` · 서버 인증서 키 해시 그대로(권한 600 그대로), **101건 모두 200** |
| `release-gate.sh` 를 실제 커밋 범위로 | 문서 2개만(#764) `deploy=false`, 코드 섞임(#759 · #763) `deploy=true` |

(B)의 502 는 nginx 를 변경한 **뒤에야** nginx 경로를 볼 수 있어서 생긴다. 2026-11-09 의 30초는 그때 `HEALTH_WAIT` 값이고, 지금 기본값(05-operations "헬스체크 60초")에서는 60초다. 컨테이너 헬스체크가 먼저 필터링해 주므로 남는 것은 nginx 경로만 깨진 드문 경우다.

### 7. 백업·검증·점검·경보 (2026-12-22 다시 실측)

| 확인 | 결과 |
|---|---|
| 일일 덤프 → 백업 위치(local) | 203KB. 배포마다 배포 전 덤프도 `predeploy/` 에 저장됨(배포 6번에 6개) |
| 검증(26시간 안 · `pg_restore --list` · 크기) | 통과 |
| 오래된 덤프만 있음 | 경보 — "26시간보다 오래됐거나" |
| 읽을 수 없는 덤프 | 경보 — `pg_restore --list` 실패 |
| 점검(디스크 · 용량 기록) | 디스크 47%, `capacity.log` 한 줄(날짜 · 사용률 · DB 크기 · 마지막 백업 크기) |
| 인증서 남은 날 | 364 — busybox `date` 가 `openssl` 의 만료일 형식을 읽음 |

**결함 하나를 실측이 찾아 이 PR 에서 수정했다.** `BACKUP_TARGET=local` 에서 배포 전 덤프(deploy.sh 가 `docker compose exec` 로 올림)와 수동으로 실행한 백업이 **누구나 읽고 쓰는 파일(666 · 폴더 777)** 로 남았다. `docker exec` 가 umask 0000 으로 돌기 때문이다(예약 백업은 crond 의 0022 라 644). 덤프는 DB 전체라 `backup/env.sh` 에 `umask 077` 을 두어 600 · 700 으로 맞췄다. 수정한 뒤 백업 · 검증 · 복구 리허설을 다시 실행해 통과했다.

이번에 실행하지 못한 것 — 이 환경은 alpine 패키지 저장소가 차단되어 backup 이미지의 `apk add` 줄(aws-cli · curl · openssl)을 제외한 리허설 전용 Dockerfile 로 실행했다. 그래서 S3 업로드 · 없는 버킷 경보 · 컨테이너 안 `openssl` 인증서 검사 · 메신저 전송은 보지 못했다(인증서 남은 날은 만료일 형식만 컨테이너의 `date` 로 확인). S3 쪽은 EC2 첫날(step-9-ec2)에서 본다.

### 8. 복구 — `restore.sh` 를 실제로 돌렸다 (2026-12-22 다시 실측)

| 확인 | 결과 |
|---|---|
| 리허설(`backup:daily/…` — 백업 위치에서 꺼냄) | 5초, 성공. **표 73개 모두 원본과 행 수가 같음**(원본 DB 에서 같은 질의로 집계해 맞댐), 마이그레이션 65 |
| 실제 복구 — 빈 DB 덤프(첫 배포 전 덤프, 1.3KB) | 확인 실패 → 직전 모습으로 되돌림 → 역할 권한 다시 붙임 → 요청을 받는 컨테이너가 다시 떠 200, 경보 한 통. 배포 기록 행 수 그대로 |
| 실제 복구 — 일일 덤프 | 2초, 성공. 역할 권한 확인 `ok`(기록 표 수정 · 삭제 불가, 추가 가능), 경보 한 통, 200 |
| 기록 | `run/rehearsals/restore-rehearsal-<시각>.md` — 행 수와 시각만, 개인정보 없음 |

**이 리허설은 2.9.3 증적이 아니다.** 검증 환경의 가짜 데이터다. 증적은 EC2 에서 운영 백업으로 실행한 첫 리허설이다.

### 9. TLS — 공인 인증서(DNS-01) (2026-12-16 리뷰 R-178 — 예전 "사내 CA" 실측은 git 이력)

이 환경에서 nginx 설정(운영 템플릿을 `LEDGER_HOST` 로 치환, 포트만 8443)을 실행해 봤다. 인증서는 같은 이름의 자체 서명으로 대신했다 — 실제 발급은 EC2 확인(step-9-ec2 6-3).

| 접속 | 결과 |
|---|---|
| `LEDGER_HOST` 이름(SNI) | 손잡기 통과, 앱이 없어 502 — nginx 까지 닿음 |
| 다른 이름(SNI) · IP 로 직접 | 손잡기 거절(`unrecognized name`, alert 112) |
| 80번 | 연결 안 됨 |
| 인증서 파일을 이름 변경으로 변경함 | 5분 감시(테스트에서는 2초)가 변경된 것을 보고 다시 읽음 — 새 일련번호로 응답 |
| `LEDGER_HOST` 를 변경해 치환 | `server_name` 이 함께 변경됨. `BETTER_AUTH_URL` 은 Compose 가 같은 값으로 만든다(`tests/arch/deploy.test.ts`) |
| `ACME_DNS_PROVIDER` 비움 · 목록 밖 · 업체 키 비움 | acme 가 시작 전에 이유(변수 이름만)를 말하고 멈춤 — 같은 테스트 |

nginx 버전은 이 환경이 1.24 라 `http2 on;` 한 줄을 제외하고 문법을 봤다(운영 이미지는 1.29).

2026-12-22 리허설(위 6)에서는 운영 Compose 의 nginx(1.29, 443)로 다시 봤다 — 다른 이름(SNI) · IP 로 직접은 손잡기 거절(alert 112), 80번은 연결 안 됨, 이름은 맞고 `Host` 만 다르면 421.

### 10. 저장 비밀 암호화 키 교체 — `rotate-secret.sh data-key` (2026-12-23 실측, 리뷰 R-288 ③)

위 6 과 같은 방법(운영 이미지 `c1d44ef` · 운영 Compose · 덧붙임 파일)으로 실행하고, 앱 컨테이너 안에서 가짜 접근 키 하나(`AKIAEXAMPLE…`)를 지금 키로 잠가 `cloud_credential` 에 넣은 뒤 실행했다. 열림 확인은 리허설용 스크립트(저장소에 넣지 않음)가 키 지문(sha256 앞 8자)과 "열림 · 열지 못함" 만 출력했다.

| 경우 | 결과 |
|---|---|
| 업데이트 배포 — `.env` 에 `DATA_ENCRYPTION_KEY` 가 없음 | 배포가 키를 만들어 넣음("DATA_ENCRYPTION_KEY 를 만들어 .env 에 넣었다"), `.env` 권한 600 그대로 |
| (가) 정상 교체 | 16초, 종료 0. 저장한 접근 키 지문이 앞 키 → 새 키로 변경되고 새 키만으로 열림. `.env` 의 `DATA_ENCRYPTION_KEY_PREVIOUS` 는 빈 값, 다시 만든 앱 컨테이너 안에서도 비어 있음. 기록 "성공" |
| (나) 다시 잠그는 중 실패 — DB 를 잠시 멈춰(`docker pause`) 앱 헬스체크가 30초 안에 통과하지 못하게 함 | 종료 1. `.env` 의 키가 원래 값 그대로, 앞 키 비움. DB 를 복원한 뒤 되돌림 확인 통과, 경보 "원래 값으로 되돌렸다". 저장한 접근 키는 원래 키로 열림. 기록 "실패(확인) · 원래 값으로 되돌림" |
| (다) 저장한 접근 키가 `.env` 의 키로 처음부터 열리지 않음(예: 낡은 `.env` 사본으로 되돌린 서버) — 다른 키로 잠가 넣고 돌림 | 종료 1. 다시 잠그기 "다시 잠그지 못했습니다" → 되돌림 → 되돌린 뒤 확인도 같은 이유로 실패, 경보 "되돌렸지만 앱 확인이 실패한다". 앱 컨테이너는 healthy, `.env` 키 원래 값 · 접근 키 행 그대로. 이 경보에 앱이 healthy 면 원인은 앱이 아니라 저장한 접근 키다 — 05-operations "비밀 값 교체" 표 |
| 새 키 · 앞 키 · 가짜 접근 키 값 | 명령 출력 · `run/rotations/rotations.log` · 앱 · DB 컨테이너 로그 어디에도 없음(값으로 찾아 0건) |

명령 출력의 ".env not found. Continuing without it." 은 앱 컨테이너 안 `npm run secret:reseal`(`node --env-file-if-exists=.env`)이 출력하는 안내다 — 컨테이너에는 `.env` 가 없고 값은 Compose 환경변수로 전달된다. 결과와 관계없다.

### 11. 운영과 같은 DB 역할로 실행한 전체 테스트 (2026-12-31, 03-decisions 13-406)

main `5d4c95ac` 의 앱을 제한된 역할(`ledger_app`, `db-roles.sh sql` 로 권한 부여)로 실행했다. 테스트의 자료 준비만 소유 역할을 사용했다. 외부 네트워크는 차단했다.

| 확인 | 결과 |
|---|---|
| 화면 테스트 전체(빈 DB 에 시드, 셋으로 분할해 동시 실행) | 555개 통과, 41개 건너뜀(별도 실행 조건 필요), 실패 0. 분할별 5.9 ~ 7.8분. DB 로그의 권한 오류 0건 |
| 예약 작업 47개를 한 번씩 실행(자산 5,025건) | 모두 정상 종료, 권한 오류 0건. 외부 연동은 네트워크 차단으로 수집 실패를 기록 |
| 서버 복구 명령 8개(접속 제한 해제 · 차단 해제 · 다중 기기 해제 · 비밀번호 재설정 · OS 기록 · 배포 기록 · 비밀값 다시 암호화 · 월 환산 재계산) | 모두 종료 코드 0 |
| 자료가 있는 이전 버전 DB(마이그레이션 96개)를 99개로 업그레이드 | 성공. 기존 테이블의 행 수 유지 |
| 백업 역할로 덤프한 뒤 복원 | 자산 5,025건 DB 는 덤프 1.6초(20.9MB) · 복원 2.2초. 모든 테이블의 행 수 일치 |
| `restore.sh rehearsal`(postgres 18.7 덤프, 리허설 이미지 18.6) | 7초, 성공 |
| 응답 헤더 크기(화면 1,009개) | 최대 653바이트. nginx 기본 버퍼(4KB) 이내 |
| 서버 로그의 개인정보(postgres · nginx 1.31) | **결함.** 중복 이메일 등록과 임직원 검색에서 이메일 · 검색어가 기록됨. 리뷰 R-359 의 두 설정을 적용한 뒤에는 기록되지 않음 |

PostgreSQL 은 이 환경의 16 을 사용했고(화면 테스트 · 예약 작업 · 업그레이드 · 백업), 18.6 · 18.7 이미지는 복구 리허설과 로그 확인에 사용했다.

## 답에서 따라 나온 것 — 리뷰 때 봐 주십시오

물어서 정한 것은 아니다. 만들면서 정했다.

| 항목 | 결정 사항 | 이유 |
|---|---|---|
| `tsx` | 운영 의존성으로 옮김 | 복구 명령 둘이 운영 이미지에서 `tsx` 로 실행된다 |
| npm 스크립트 | `--env-file=.env` → `--env-file-if-exists=.env` | 컨테이너에는 `.env` 파일이 없다. 이전 방식은 "not found" 로 죽었다 |
| nginx | `X-Forwarded-Host` 도 비운다. 내부 이름이 아닌 SNI 는 손잡기 거절 | `Host` 만 믿는다. 진입점은 하나 |
| 알림 발송 | **보내기 전에** `result=PENDING`·`nextTryAt` 을 조건으로 집는다(Q7) | 보낸 뒤에 상태를 수정하는 것으로는 두 번째 발송을 못 차단한다(실측: 37건) |
| 배포 파일 | 이미지 안 `/app/deploy` 에 같은 버전으로 넣고 배포 때 꺼낸다 | 서버에 저장소를 받을 자격 증명을 두지 않는다. 롤백한 이미지와 배포 파일의 버전이 맞는다 |
| backup 이미지 | 서버에서 빌드(`compose up --build`) | 받는 것이 apk 패키지뿐이다. ECR 저장소를 하나 더 두지 않는다 |
| 배포 전 덤프 | 서버 `run/dumps/` 30일 + S3 `predeploy/` | 롤백 지점이 서버와 함께 사라지지 않게 |
| 프록시 뒤 빌드 | 추가 CA 를 **선택적 빌드 비밀**로 받는다 | 사내 TLS 검사 프록시 뒤에서도 빌드된다. 이미지 층에 남지 않는다 |
| 운영 이미지에 남는 패키지 | 빌드 단계에서 `vitest`·`@vitest`·`@playwright`·`playwright`·`playwright-core` 를 삭제한다. `tsx` 는 남긴다(review R-15, f465e3d). 그 아래에만 있던 하위는 `npm ls` 가 주인 없음(`EXTRANEOUS`)으로 표시한 것을 선택해 삭제하고, 다시 집계해 남았거나 Next 의 musl 바이너리가 없으면 빌드를 멈춘다(R-15 결정 다). alpine 에서 읽히지 않는 Next 의 gnu 바이너리(96MB)도 빌드 단계에서 삭제한다(R-15 결정 나) | **크기가 아니라 취약점 관리 대상이 이유다.** 운영 이미지에 든 패키지는 쓰지 않아도 모두 검사·패치 대상이 된다(ISMS-P 2.10.8 패치관리·2.11.2 취약점 점검). `npm prune --omit=dev` 는 운영 의존성의 선택적 peer(vitest ← better-auth, @playwright/test ← next)를 삭제하지 못한다. 크기는 관련 패키지를 다 합쳐 36MB 라 문제가 아니었다. `--omit=optional` 은 Next 의 네이티브 바이너리까지 삭제해 쓰지 않는다(07-pitfalls 65) |

## 출처

- Let's Encrypt, "Ending Support for Expiration Notification Emails" (2025-01-22): https://letsencrypt.org/2025/01/22/ending-expiration-emails/
- Let's Encrypt, "Expiration Notification Service Has Ended" (2025-06-26): https://letsencrypt.org/2025/06/26/expiration-notification-service-has-ended/
- nginx `proxy_set_header` — 기본으로 `Host` 와 `Connection` 만 다시 정한다: https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header
- Docker, "Docker and ufw": https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-and-ufw
