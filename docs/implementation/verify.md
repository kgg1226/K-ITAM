# 검증 레시피 — 돌려서 확인하는 절차

> `tsc` · 단위 테스트 · 빌드가 통과한 코드가 실제로는 동작하지 않을 수 있다.
> 1단계에서 그런 결함이 5건 나왔고 전부 **실제로 실행해봐야** 드러나는 것이었다.
> 단계를 닫기 전에 이 문서대로 한 번 실행한다.

## 문서 구성

| 문서 | 절 |
|---|---|
| 이 문서 | 무엇을 잡아내는가 · 1 · 데이터베이스 띄우기 · 2 · `.env` 작성 · 3 · 스키마와 계정 · 4 · 서버는 운영 빌드로 띄운다 · 5 · 브라우저로 끝까지 눌러보기 · 6 · 서버 단독 확인 · 7 · 날짜를 옮겨 실행 · 8 · 모듈 화면 · 완료 조건 · 검증 범위 밖 · 끝나면 · 배포 구성 |
| `verify-e2e.md` | 화면 왕복 — `npm run test:e2e` |
| `verify-web.md` | 자동 웹 점검 (13-308) · 웹 접근성 (13-298) |

## 무엇을 잡아내는가

| 결함 | 정적 검사 검출 여부 | 실행 시 결과 |
|---|---|---|
| `migrate deploy` 가 마이그레이션을 못 찾고 경고 없이 성공 | 안 잡힘 | 테이블 0개로 드러남 |
| 시드가 이메일 형식 때문에 400 | 안 잡힘 | 계정 생성 실패로 드러남 |
| proxy 가 상태를 해제하는 api 까지 차단해 영구 교착 | 안 잡힘 | 화면에서 벗어나지 못함 |
| 인증 상태 변경 직후 라우터 캐시로 화면이 변경되지 않음 | 안 잡힘 | 클릭해보면 안 넘어감 |
| 부분 유니크 인덱스가 의도대로 제약하는지 | 안 잡힘 | 행 두 건 넣어보면 드러남 |

## 1 · 데이터베이스 띄우기

운영과 같은 PostgreSQL 18 을 쓴다. Docker 가 없는 환경에서도 npm 으로 공식 바이너리를 받을 수 있다.

> 아래 명령은 `sudo` 를 포함해 기재했다. 이미 root 로 실행되고 있고 `sudo` 가 깔려 있지 않은 환경이면 `sudo` 를 제거하고 그대로 쓴다. 다만 **`initdb` 와 서버는 root 로 실행할 수 없다** — `sudo -u pgrun` 위치는 `su pgrun -c "..."` 로 변경한다.

```bash
# 패키지 설치 (저장소 밖, 작업용 폴더에서)
mkdir -p ~/pgsetup && cd ~/pgsetup && npm init -y
npm i embedded-postgres@18.6.0-beta.19
```

> [불확실] `embedded-postgres` 의 최신 태그는 변경될 수 있음. `npm view embedded-postgres version` 으로 18.x 인지 확인하고 쓸 것. 내부는 공식 PostgreSQL 바이너리임.

**바이너리를 고정 경로로 옮긴다.** 임시 폴더(스크래치패드 등)에 데이터 디렉터리를 두면 중간에 권한이 되돌아가면서 `PANIC: could not open file ... pg_control: Permission denied` 로 서버가 죽는다. 1단계 검증에서 실제로 한 번 날아갔다.

```bash
sudo mkdir -p /opt/pg18
sudo cp -r ~/pgsetup/node_modules/@embedded-postgres/linux-x64/native/* /opt/pg18/
sudo chmod -R a+rX /opt/pg18
```

**비권한 계정으로 실행한다.** `initdb` 는 root 로 실행되지 않는다.

```bash
sudo useradd -M -s /bin/bash pgrun 2>/dev/null || true
sudo install -d -o pgrun -g pgrun -m 700 /var/lib/pgledger /var/lib/pgledger-sock

# 비밀번호는 생성해서 파일로만 넘긴다. 명령줄에 적지 않는다.
python3 -c "import secrets,string; a=string.ascii_letters+string.digits; print(''.join(secrets.choice(a) for _ in range(24)))" \
  | sudo tee /var/lib/pgledger.pw > /dev/null
sudo chown pgrun /var/lib/pgledger.pw && sudo chmod 600 /var/lib/pgledger.pw

sudo -u pgrun /opt/pg18/bin/initdb -D /var/lib/pgledger -U ledger \
  --auth-host=scram-sha-256 --auth-local=trust --pwfile=/var/lib/pgledger.pw -E UTF8
sudo -u pgrun /opt/pg18/bin/pg_ctl -D /var/lib/pgledger -l /var/lib/pgledger/pg.log \
  -o '-p 5432 -h 127.0.0.1 -k /var/lib/pgledger-sock' start
```

작업 환경이 한동안 쉬면 서버 프로세스가 사라진다. 다음 명령이 `P1001` 로 차단되면 죽은 것이므로 같은 `pg_ctl ... start` 를 다시 실행한다. 데이터는 그대로 남아 있다.

`psql` 은 시스템에 깔린 것으로도 된다. 클라이언트가 16 이어도 18 서버에 접속된다. `embedded-postgres` 는 `psql` · `createdb` · `pg_isready` 를 담고 있지 않다.

```bash
export PGPASSWORD=$(sudo cat /var/lib/pgledger.pw)
psql -h 127.0.0.1 -p 5432 -U ledger -d postgres -c "CREATE DATABASE ledger"
psql -h 127.0.0.1 -p 5432 -U ledger -d ledger -Atc "select version()"   # 18.x 가 나와야 함
```

## 2 · `.env` 작성

```bash
cd <저장소>
{ printf 'DATABASE_URL=postgresql://ledger:%s@127.0.0.1:5432/ledger\n' "$(sudo cat /var/lib/pgledger.pw)"
  printf 'BETTER_AUTH_SECRET=%s\n' "$(python3 -c 'import secrets;print(secrets.token_urlsafe(32))')"
  printf 'BETTER_AUTH_URL=http://localhost:3000\n'
} > .env
chmod 600 .env
```

> **`BETTER_AUTH_URL` 과 브라우저가 접속하는 출처가 반드시 같아야 한다.** 여기에 `localhost` 를 기재하고 `127.0.0.1` 로 접속하면 로그인이 **403** 으로 차단된다. Better Auth 의 출처 검사다. 아래 브라우저 확인도 `localhost` 로 접속한다.

## 3 · 스키마와 계정

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:seed      # 1회차: 생성
npm run db:seed      # 2회차: "이미 있습니다" 가 떠야 함
```

**확인 쿼리.** 숫자만 보지 말고 인덱스가 의도대로 제약하는지 직접 넣어본다.

```bash
export PGPASSWORD=$(sudo cat /var/lib/pgledger.pw)
Q() { psql -h 127.0.0.1 -p 5432 -U ledger -d ledger -Atc "$1"; }

# 테이블 수 — 모델 수 + _prisma_migrations
Q "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'"

# 문법으로 선언할 수 없는 인덱스가 실제로 있는지
Q "select indexname, indexdef from pg_indexes where indexname in ('asset_serial_key','asset_attrs_gin')"

# 부분 유니크 인덱스가 의도대로 제약하는지 — 시리얼 없는 자산은 여러 건 되어야 함
Q "insert into asset (id, asset_no, name, updated_at) values
   (gen_random_uuid(),'V-1','검증1',now()), (gen_random_uuid(),'V-2','검증2',now())"
Q "insert into asset (id, asset_no, serial, name, updated_at) values (gen_random_uuid(),'V-3','V-DUP','검증3',now())"
Q "insert into asset (id, asset_no, serial, name, updated_at) values (gen_random_uuid(),'V-4','V-DUP','검증4',now())"  # 거부되어야 함
Q "delete from asset where asset_no like 'V-%'"

# 시드 결과
Q "select email, role, \"mustChangePassword\" from \"user\""
```

**앱 역할로 실행(2026-12-31, 03-decisions 13-406 · 리뷰 R-359).** 운영의 앱은 기록 표를 수정 · 삭제할 수 없는 앱 역할로 접속한다(05-operations "환경과 비밀"). 소유 역할로만 실행하면 앱 역할에 권한이 없는 코드를 발견하지 못하므로, 시드와 서버는 CI 화면 테스트와 같이 앱 역할로 실행한다. `.env` 의 `DATABASE_URL`(소유 역할)은 마이그레이션과 테스트의 자료 준비에 그대로 사용한다.

```bash
npx prisma migrate deploy
app_pw=$(openssl rand -hex 24)                       # 실행할 때마다 난수, 파일에 남기지 않는다
export DB_APP_USER=ledger_app DB_APP_PASSWORD=$app_pw DB_BACKUP_USER=ledger_backup DB_BACKUP_PASSWORD=$(openssl rand -hex 24)
POSTGRES_USER=ledger POSTGRES_DB=ledger sh deploy/ops/db-roles.sh sql | psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U ledger -d ledger
APP_URL="postgresql://ledger_app:$app_pw@127.0.0.1:5432/ledger"
DATABASE_URL="$APP_URL" npm run db:seed
npm run build && DATABASE_URL="$APP_URL" npm run start
```

## 4 · 서버는 운영 빌드로 띄운다

```bash
npm run build && npm run start
```

**`npm run dev` 로 화면을 검증하지 않는다.** 개발 서버는 `/_next/hmr` 웹소켓을 쓰고, 그 연결이 실패하면 하이드레이션이 멈춰 **폼 전체가 먹통인 것처럼 보인다.** 애플리케이션 결함과 구분되지 않는다. 운영 빌드에는 그 연결이 없다.

## 5 · 브라우저로 끝까지 눌러보기

Playwright 로 자동화한다. 환경에 미리 깔린 브라우저와 패키지 버전이 불일치하면 `executablePath` 로 직접 참조한다.

브라우저는 `LANG=C.UTF-8` 로 실행한다(2026-12-04, QA 순회 2026-12-04(둘째) 덧붙임). POSIX 로캘이면 한글 이름 파일을 올리지 못하고 다운로드한 파일 이름이 `download` 가 된다 — 제품의 결함이 아니다.

```bash
ls /opt/pw-browsers/            # chromium-<빌드번호> 확인
node -e "console.log(require.resolve('playwright'))"
```

```js
// 저장소 밖에 두고 실행. CommonJS 패키지이므로 기본 import 로 받는다.
import playwrightPkg from '<playwright 경로>/index.js'
const { chromium } = playwrightPkg

const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-<빌드번호>/chrome-linux/chrome' })
const p = await b.newPage()
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
```

확인할 순서. **각 단계의 URL 을 출력해두면 어디서 불일치했는지 바로 보인다.**

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 비로그인으로 `/ko` | `/ko/login` 으로 보내짐 |
| 2 | 틀린 비밀번호 | 401, 화면에 머무름 |
| 2-1 | 비밀번호를 다시 입력하고 곧바로 누름(실패하면 비밀번호 칸이 빈다 — 13-191) | **429.** "N초 뒤에 다시 시도할 수 있습니다" 와 버튼이 막힘. 남은 초가 지나면 자동으로 풀림 (03-flows 1 "로그인 속도") |
| 3 | 버튼이 해제된 뒤 올바른 로그인 | `/ko/password` 로 강제 이동 |
| 4 | 15자 미만 새 비밀번호 | 거부, 안내 문구 |
| 4-1 | 내장 목록의 흔한 비밀번호(15자 이상, 예 `1q2w3e4r5t6y7u8i9o0p`) | 거부, "자주 쓰이거나 유출된 비밀번호입니다" (13-305) |
| 5 | 현재 비밀번호를 틀리게 | 거부, 안내 문구 |
| 6 | 정상 변경 | `/ko` 로 넘어감 |
| 7 | `/ko` 재접속 | 변경 화면으로 끌려가지 않음 |
| 8 | 390px 폭 | 가로 스크롤 0 |
| 9 | 쿠키 비우고 새 비밀번호로 로그인 | `/ko`. 3번에서 10초가 안 지났으면 먼저 남은 초가 보이고, 해제된 뒤 로그인된다 |

**7번을 누락하지 않는다.** 6번만 보면 통과처럼 보이지만 플래그가 안 내려간 경우 다음 접속에서 다시 갇힌다. 1단계의 가장 심한 결함이 여기서 잡혔다.

비밀번호 입력 칸이 여러 개인 화면은 **id 로 각각 채운다.** 전부 같은 값으로 채우면 "현재 비밀번호가 올바르지 않습니다."가 나서 멀쩡한 화면을 결함으로 오진한다.

로그인은 **IP 당 10초 1회**다(R-9). 이 환경은 `X-Real-IP` 가 없어 모든 요청이 하나의 제한 단위로 집계된다 — 로그인을 연달아 하면 둘째부터 **429** 다. 그 자체가 정상 동작이다. 화면이 보여 주는 남은 초가 지나 버튼이 풀릴 때까지 기다린 뒤 클릭한다. 스크립트로 실행할 때도 응답 코드가 429 면 기다렸다가 다시 클릭한다.

```bash
until [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/auth/sign-in/email \
  -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"email":"nobody@example.com","password":"xxxxxxxxxxxx"}')" != "429" ]; do sleep 5; done
```

**계정을 처음 상태로 되돌릴 때**는 삭제하고 다시 시드한다.

```bash
psql -h 127.0.0.1 -p 5432 -U ledger -d ledger -c 'truncate "session", account, "user" cascade'
npm run db:seed
```

## 6 · 서버 단독 확인

화면이 의심스러우면 api 를 직접 때려 서버와 화면을 분리한다. 서버가 200 인데 화면이 안 넘어가면 클라이언트 문제다.

```bash
C=/tmp/c.txt; rm -f $C
curl -s -c $C -X POST http://localhost:3000/api/auth/sign-in/email \
  -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"email":"admin@asset-ledger.local","password":"1234"}' -o /dev/null -w "로그인 %{http_code}\n"
```

**307 이 반환되면 proxy 가 가로챈 것이다.** 라우트까지 가지도 않았다는 뜻이므로 `proxy.ts` 의 예외 목록을 본다.

## 7 · 날짜를 옮겨 실행

고정한 날짜 때문에 실패하는 테스트와 새해 · 월말 · 윤일의 계산 오류를 그날이 되기 전에 찾는다. 컴퓨터의 시계는 변경하지 않고 `libfaketime` 으로 프로세스의 시각만 옮긴다. DB 와 테스트를 같은 시각으로 옮겨야 `now()` 와 `new Date()` 가 일치한다.

```bash
sudo apt-get update && sudo apt-get install -y faketime
T="2027-02-15 03:00:00"   # 옮길 시각(UTC)
export FAKETIME="+$(( $(date -u -d "$T UTC" +%s) - $(date -u +%s) ))s" FAKETIME_DONT_FAKE_MONOTONIC=1 FAKETIME_FORCE_MONOTONIC_FIX=0
export FT=/usr/lib/x86_64-linux-gnu/faketime/libfaketimeMT.so.1
# DB 서버 — pgrun 계정으로 전환한 뒤에 적용한다. root 로 적용하고 전환하면 세마포어 권한 오류로 종료된다
su pgrun -c "LD_PRELOAD=$FT FAKETIME='$FAKETIME' FAKETIME_DONT_FAKE_MONOTONIC=1 <1 의 pg_ctl … start>"
LD_PRELOAD=$FT npm test
LD_PRELOAD=$FT npm run test:db
```

- 빈 DB 를 새로 만들어 사용한다. 실제 날짜로 사용하던 DB 를 옮기지 않는다.
- 화면 테스트는 앱(`npm run start`)과 `npx playwright test` 에도 같은 값을 적용한다. `FAKETIME_FORCE_MONOTONIC_FIX=0` 이 없으면 Chromium 의 화면 갱신이 지연되어 시간 초과로 실패한다.
- `tests/arch/deploy.test.ts` 의 백업 삭제 테스트 1개는 하위 프로세스가 실제 날짜로 실행되어 실패한다. 결함이 아니다.

## 8 · 모듈 화면

모듈의 동작은 자동 테스트가 확인한다. 테스트가 확인하는 내용을 이 문서에 표로 다시 작성하지 않는다. 동작을 추가하거나 변경하면 아래 위치의 테스트를 추가하거나 수정한다(2026-12-31, 모듈별 확인표 `verify-screens.md` 를 삭제하고 이 절로 통합).

| 확인할 것 | 테스트 위치 |
|---|---|
| 판정 · 계산 | `modules/<모듈>/*.test.ts` · `core/domain/**/*.test.ts` |
| service 의 저장 · 권한 · 이력 | `modules/<모듈>/tests/*.db.test.ts` · `tests/app/*.db.test.ts` |
| DB 제약(CHECK · 유니크 · 외래키) | `tests/schema/constraints.db.test.ts` |
| 화면 동작 · api 상태 코드 | `e2e/*.spec.ts`(`verify-e2e.md`) |

**자동 테스트가 없는 확인.** 관련 코드를 변경한 단계에서 직접 확인한다.

| 확인 | 방법 | 기대 |
|---|---|---|
| 조직 5단계 제한 | 5단계 조직 아래에 추가하고, 하위 조직이 있는 조직을 이동해 6단계로 만든다 | 둘 다 409 와 안내 문구. 이동에도 같은 검사를 적용한다 |
| 예약 작업의 시작 | `SCHEDULER=on npm run start` | 로그에 `스케줄러 시작` 과 작업 이름 목록, 1분 안에 `작업 완료` |
| 복구 명령 | `npm run ip-allowlist:disable` · `npm run ip-block:release -- <IP>` | 적용한 뒤 변경 이력에 `source` 가 `system` 인 행이 추가된다. IP 를 생략하면 종료 코드 2 |
| 내보낸 CSV 를 엑셀에서 열기 | 실제 엑셀에서 연다 | 한글이 정상이고 `=` 로 시작하는 값이 수식으로 실행되지 않는다 |

**확인할 때 주의할 점**

- 화면과 api 를 함께 확인한다. service 가 정상이어도 zod 스키마가 잘못되면 400 이어야 할 요청이 500 이 되고, DB 테스트로는 발견되지 않는다.
- 저장 · 삭제 버튼을 실제로 클릭하고, 저장은 연속으로 두 번 한다. dto 에 `version` 이 없으면 두 번째 저장부터 409 가 되고, `DELETE` 본문에 `version` 이 없으면 400 이 된다(07-pitfalls 37).
- 등록 경로는 빈 DB 에서 확인한다. 시드 자료로 목록만 확인하면 등록 버튼이 없는 결함을 발견하지 못한다.
- BOM 은 바이트로 확인한다. `fetch().text()` 는 BOM 을 제거하므로 문자열로 확인하면 항상 없다.
- Playwright 의 `tr:has-text("…")` 는 행에 있는 `select` 의 모든 선택지까지 검색한다. 행의 상태나 칸을 기준으로 선택한다.
- `npm run test:db` 는 표를 비운다. 화면을 캡처하기 전에 `npm run db:seed` 와 `scripts/seed-demo-cost.ts` 를 다시 실행한다.
- 새 테스트는 구현에 결함을 넣었을 때 실패하는지 확인한다.

## 완료 조건

- [ ] 서버가 18.x 로 응답함
- [ ] 테이블 수가 모델 수 + 1 과 일치함
- [ ] 문법으로 선언할 수 없는 인덱스가 `pg_indexes` 에 있고, 넣어본 결과가 의도와 같음
- [ ] 시드 2회차가 건너뜀
- [ ] 위 9단계가 전부 통과함
- [ ] `npx next typegen && npx tsc --noEmit`(깨끗한 체크아웃에는 Next 의 전역 타입이 없다 — CI 가 처음 돌며 드러났다) · `npm run test:arch` · `npm test` · `npm run test:db` · `npm run build` 통과함

## 검증 범위 밖

단계 9 부터 **Docker 가 되는 환경이면 운영 구성을 그대로 실행해 볼 수 있다** — 아래 "배포 구성 (단계 9)". nginx 의 `X-Real-IP` 덮어쓰기, TLS, 두 벌 교대, 백업·복구가 여기서 확인된다. 그래도 남는 것은 EC2 에서만 본다(step-9 "EC2 에서만 볼 수 있는 것").

- **실제 사용자 IP.** 이 환경에서는 nginx 가 도커 게이트웨이 주소만 본다. 덮어쓰기는 확인되지만 그 위치에 사용자 IP 가 설정되는지는 EC2 에서 본다.
- **보안그룹·IAM·S3 실물·SSM 배포·22번 분리.** AWS 가 있어야 한다.

## 끝나면

```bash
sudo -u pgrun /opt/pg18/bin/pg_ctl -D /var/lib/pgledger stop
```

데이터와 `.env` 는 남기지 않는다. 검증용 가짜 데이터만 포함되어 있어야 하며, 실제 임직원 정보를 넣은 적이 있으면 그 환경은 폐기 대상이다.

### 배포 구성 (단계 9)

운영 Compose·nginx·스크립트를 **EC2 대신 이 환경의 Docker 로** 실행한다. 데몬 소켓이 없으면(`docker version` 이 서버에 닿지 못함) `dockerd` 를 실행한다(13-336). 절차는 `deploy/README.md` 의 "처음 설치" 와 같다. 이미지는 `docker build -t ledger-app:local .`(TLS 검사 프록시 뒤면 `--secret id=extra_ca,src=<CA 묶음>`), 서버 폴더는 `deploy/` 를 작업용 폴더에 복사해 `.env`·`certs/` 를 채운다. S3·Slack 대역 주소는 `COMPOSE_OVERRIDE` 덧붙임 파일에만 둔다 — 저장소에 넣지 않는다.

| 확인 | 이렇게 보인다 |
|---|---|
| `docker build` (운영 이미지) | 빌드 단계 끝의 검사 둘을 지난다 — 의존 관계가 없는 패키지 0건, `@next/swc-linux-*-musl` 있음. 하나라도 불일치하면 **빌드가 멈춘다**(review R-15) |
| 지은 이미지를 네트워크를 차단하고 실행(`docker run --network none … npx next start`) | `Downloading swc` 없이 기동한다. 운영은 아웃바운드가 열려 있어 바이너리가 누락되어도 경고 없이 다운로드해 기동한다 — 네트워크를 차단해야 드러난다(07-pitfalls 65) |
| `bash deploy.sh ledger-app:local` (첫 배포) | 마이그레이션 → blue healthy → nginx 전환 → nginx 를 거친 확인 3번 → "배포 끝 — 요청을 받는 벌: blue" |
| 같은 이메일로 임직원을 두 번 등록한 뒤 `docker compose logs postgres`(13-406) | `ERROR` · `STATEMENT` 줄은 있고 `DETAIL` 줄과 이메일은 없다(`log_error_verbosity=terse`) |
| 임직원 검색(`/ko/people?q=…`) 뒤 nginx 접근 로그(13-406) | 경로 `/ko/people` 은 있고 검색어 · 참조 주소는 없다(형식 `ledger`) |
| 첫 배포 뒤 DB 역할(13-268) | `.env` 의 `DB_APP_*` · `DB_BACKUP_*` 가 채워지고, 앱 컨테이너는 앱 역할로 접속한다. 두 역할 모두 superuser 가 아니고, 앱 역할은 기록 표(`asset_event` 등)를 수정할 수 없다 |
| 위조 `X-Real-IP` 를 변경해 가며 틀린 비밀번호 두 번(1초 넘게 실행) | 두 번째가 **429** — Better Auth 가 같은 IP 로 집계했다. 로그인 이력의 IP 는 nginx 가 본 주소 |
| 헬스체크를 끝내 통과하지 못하는 이미지로 배포 | 새 컨테이너를 내리고 요청을 받는 컨테이너는 그대로, 경보. **이미지는 하나도 삭제되지 않는다** |
| 배포를 두 번 넘게 한 뒤 `docker image ls` | app 이미지가 **둘** — 요청을 받는 컨테이너의 것과 멈춰 둔 벌의 것. backup·nginx·postgres 이미지는 그대로(review R-16) |
| 상태 파일을 비우고 배포(처음 배포) | 삭제하지 않고 경보 한 통 — "상태 파일에 두 벌의 이미지가 다 적혀 있지 않다" |
| `bash .github/scripts/release-gate.sh <푸시 전> <푸시 후>` 를 실제 커밋 범위로 | 문서만 변경된 범위는 `deploy=false`, 코드가 섞인 범위는 `deploy=true`(review R-17) |
| 정상 교대 중 0.2초마다 요청 | 전부 200 |
| `restore.sh rehearsal <덤프>` | 기록 파일 — 결과 성공, 표별 행 수가 원본과 같다 |
| `restore.sh live <빈 DB 덤프> --yes` | 확인 실패 → 직전 상태로 되돌리고 역할 권한을 다시 부여한 뒤 앱이 다시 기동한다, 경보 |
| 다른 이름·IP 로 443 · 80번 | 손잡기 거절 · 연결 안 됨 |
| `deploy/backup/verify.sh` 를 오래된·깨진 덤프로 | 둘 다 경보 |
| `BACKUP_TARGET=local` 에서 배포한 뒤 백업 폴더 | 덤프 600 · 폴더 700 — 수동으로 실행한 백업 · 배포 전 덤프(`docker exec`)도 같다 |
| 접근 키 하나를 넣고 `rotate-secret.sh data-key` (정상 · 다시 잠그는 중 실패) | 정상: 접근 키가 새 키로만 열리고 앞 키 칸이 빈다. 실패: `.env` 키가 원래 값, 앞 키 칸이 비고 접근 키는 원래 키로 열린다, 경보(리뷰 R-288) |

**실측 결과는 `step-9-measured.md` "만든 것과 실측" 에 있다(2026-11-09, 배포 · 백업 · 복구 6 ~ 8 은 2026-12-22, 저장 비밀 암호화 키 교체 10 은 2026-12-23).**
