# 검증 레시피 — 돌려서 확인하는 절차

> `tsc` · 단위 테스트 · 빌드가 통과한 코드가 실제로는 동작하지 않을 수 있다.
> 1단계에서 그런 결함이 5건 나왔고 전부 **실제로 돌려봐야** 드러나는 것이었다.
> 단계를 닫기 전에 이 문서대로 한 번 돌린다.

## 무엇을 잡아내는가

| 결함 | 정적 검사로 잡히나 | 돌려보면 |
|---|---|---|
| `migrate deploy` 가 마이그레이션을 못 찾고 조용히 성공 | 안 잡힘 | 테이블 0개로 드러남 |
| 시드가 이메일 형식 때문에 400 | 안 잡힘 | 계정 생성 실패로 드러남 |
| proxy 가 상태를 푸는 api 까지 막아 영구 교착 | 안 잡힘 | 화면에서 빠져나오지 못함 |
| 인증 상태 변경 직후 라우터 캐시로 제자리 | 안 잡힘 | 눌러보면 안 넘어감 |
| 부분 유니크 인덱스가 의도대로 거는지 | 안 잡힘 | 행 두 건 넣어보면 드러남 |

## 1 · 데이터베이스 띄우기

운영과 같은 PostgreSQL 18 을 쓴다. Docker 가 없는 환경에서도 npm 으로 공식 바이너리를 받을 수 있다.

> 아래 명령은 `sudo` 를 붙여 적었다. 이미 root 로 돌고 있고 `sudo` 가 깔려 있지 않은 환경이면 `sudo` 를 떼고 그대로 쓴다. 다만 **`initdb` 와 서버는 root 로 띄울 수 없다** — `sudo -u pgrun` 자리는 `su pgrun -c "..."` 로 바꾼다.

```bash
# 패키지 설치 (저장소 밖, 작업용 폴더에서)
mkdir -p ~/pgsetup && cd ~/pgsetup && npm init -y
npm i embedded-postgres@18.6.0-beta.19
```

> [불확실] `embedded-postgres` 의 최신 태그는 바뀔 수 있음. `npm view embedded-postgres version` 으로 18.x 인지 확인하고 쓸 것. 내부는 공식 PostgreSQL 바이너리임.

**바이너리를 고정 경로로 옮긴다.** 임시 폴더(스크래치패드 등)에 데이터 디렉터리를 두면 중간에 권한이 되돌아가면서 `PANIC: could not open file ... pg_control: Permission denied` 로 서버가 죽는다. 1단계 검증에서 실제로 한 번 날아갔다.

```bash
sudo mkdir -p /opt/pg18
sudo cp -r ~/pgsetup/node_modules/@embedded-postgres/linux-x64/native/* /opt/pg18/
sudo chmod -R a+rX /opt/pg18
```

**비권한 계정으로 띄운다.** `initdb` 는 root 로 실행되지 않는다.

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

작업 환경이 한동안 쉬면 서버 프로세스가 사라진다. 다음 명령이 `P1001` 로 막히면 죽은 것이므로 같은 `pg_ctl ... start` 를 다시 돌린다. 데이터는 그대로 남아 있다.

`psql` 은 시스템에 깔린 것으로도 된다. 클라이언트가 16 이어도 18 서버에 붙는다. `embedded-postgres` 는 `psql` · `createdb` · `pg_isready` 를 담고 있지 않다.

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

> **`BETTER_AUTH_URL` 과 브라우저가 접속하는 출처가 반드시 같아야 한다.** 여기에 `localhost` 를 적고 `127.0.0.1` 로 접속하면 로그인이 **403** 으로 막힌다. Better Auth 의 출처 검사다. 아래 브라우저 확인도 `localhost` 로 접속한다.

## 3 · 스키마와 계정

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:seed      # 1회차: 생성
npm run db:seed      # 2회차: "이미 있습니다" 가 떠야 함
```

**확인 쿼리.** 숫자만 보지 말고 인덱스가 의도대로 거는지 직접 넣어본다.

```bash
export PGPASSWORD=$(sudo cat /var/lib/pgledger.pw)
Q() { psql -h 127.0.0.1 -p 5432 -U ledger -d ledger -Atc "$1"; }

# 테이블 수 — 모델 수 + _prisma_migrations
Q "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'"

# 문법으로 선언할 수 없는 인덱스가 실제로 있는지
Q "select indexname, indexdef from pg_indexes where indexname in ('asset_serial_key','asset_attrs_gin')"

# 부분 유니크 인덱스가 의도대로 거는지 — 시리얼 없는 자산은 여러 건 되어야 함
Q "insert into asset (id, asset_no, name, updated_at) values
   (gen_random_uuid(),'V-1','검증1',now()), (gen_random_uuid(),'V-2','검증2',now())"
Q "insert into asset (id, asset_no, serial, name, updated_at) values (gen_random_uuid(),'V-3','V-DUP','검증3',now())"
Q "insert into asset (id, asset_no, serial, name, updated_at) values (gen_random_uuid(),'V-4','V-DUP','검증4',now())"  # 거부되어야 함
Q "delete from asset where asset_no like 'V-%'"

# 시드 결과
Q "select email, role, \"mustChangePassword\" from \"user\""
```

## 4 · 서버는 운영 빌드로 띄운다

```bash
npm run build && npm run start
```

**`npm run dev` 로 화면을 검증하지 않는다.** 개발 서버는 `/_next/hmr` 웹소켓을 쓰고, 그 연결이 깨지면 하이드레이션이 멈춰 **폼이 통째로 먹통인 것처럼 보인다.** 애플리케이션 결함과 구분되지 않는다. 운영 빌드에는 그 연결이 없다.

## 5 · 브라우저로 끝까지 눌러보기

Playwright 로 자동화한다. 환경에 미리 깔린 브라우저와 패키지 버전이 어긋나면 `executablePath` 로 직접 가리킨다.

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

확인할 순서. **각 단계의 URL 을 찍어두면 어디서 어긋났는지 바로 보인다.**

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 비로그인으로 `/ko` | `/ko/login` 으로 보내짐 |
| 2 | 틀린 비밀번호 | 401, 화면에 머무름 |
| 2-1 | 곧바로 다시 누름 | **429.** "N초 뒤에 다시 시도할 수 있습니다" 와 버튼이 막힘. 남은 초가 지나면 저절로 풀림 (03-flows 1 "로그인 속도") |
| 3 | 버튼이 풀린 뒤 올바른 로그인 | `/ko/password` 로 강제 이동 |
| 4 | 12자 미만 새 비밀번호 | 거부, 안내 문구 |
| 5 | 현재 비밀번호를 틀리게 | 거부, 안내 문구 |
| 6 | 정상 변경 | `/ko` 로 넘어감 |
| 7 | `/ko` 재접속 | 변경 화면으로 끌려가지 않음 |
| 8 | 390px 폭 | 가로 스크롤 0 |
| 9 | 쿠키 비우고 새 비밀번호로 로그인 | `/ko`. 3번에서 10초가 안 지났으면 먼저 남은 초가 보이고, 풀린 뒤 들어간다 |

**7번을 빠뜨리지 않는다.** 6번만 보면 통과처럼 보이지만 플래그가 안 내려간 경우 다음 접속에서 다시 갇힌다. 1단계의 가장 심한 결함이 여기서 잡혔다.

비밀번호 입력 칸이 여러 개인 화면은 **id 로 각각 채운다.** 전부 같은 값으로 채우면 "현재 비밀번호 불일치"가 나서 멀쩡한 화면을 결함으로 오진한다.

로그인은 **IP 당 10초 1회**다(R-9). 이 환경은 `X-Real-IP` 가 없어 모든 요청이 한 바구니에 든다 — 로그인을 연달아 하면 둘째부터 **429** 다. 그 자체가 정상 동작이다. 화면이 보여 주는 남은 초가 지나 버튼이 풀릴 때까지 기다린 뒤 누른다. 스크립트로 돌릴 때도 응답 코드가 429 면 기다렸다가 다시 누른다.

```bash
until [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/auth/sign-in/email \
  -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
  -d '{"email":"nobody@asset-ledger.local","password":"xxxxxxxxxxxx"}')" != "429" ]; do sleep 5; done
```

**계정을 처음 상태로 되돌릴 때**는 지우고 다시 시드한다.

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

**307 이 돌아오면 proxy 가 가로챈 것이다.** 라우트까지 가지도 않았다는 뜻이므로 `proxy.ts` 의 예외 목록을 본다.

## 완료 조건

- [ ] 서버가 18.x 로 응답함
- [ ] 테이블 수가 모델 수 + 1 과 일치함
- [ ] 문법으로 선언할 수 없는 인덱스가 `pg_indexes` 에 있고, 넣어본 결과가 의도와 같음
- [ ] 시드 2회차가 건너뜀
- [ ] 위 9단계가 전부 통과함
- [ ] `npx tsc --noEmit` · `npm run test:arch` · `npm test` · `npm run test:db` · `npm run build` 통과함

## 모듈 화면 — 단계마다 행을 더한다

모듈이 늘면 그 화면의 점검 행을 여기에 더한다. 단계 문서마다 따로 표를 만들면 두 문서가 각자 자란다.

### 자산 수명주기 (단계 3)

단계 3 의 완료 조건이 이 표다 — 자산을 등록해 배정하고 회수해 초기화까지 돌릴 수 있는지.

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 분류·직무·임직원·속성 하나씩 준비 | — |
| 2 | 자산 등록 화면에서 분류 선택 | 그 분류의 입력칸이 나타남 |
| 3 | 저장 | 자산번호가 `NB-2026-0001` 꼴로 자동 부여 (연도는 한국 달력) |
| 4 | 등록 직후 | 재고 · 등급 1/1/1 |
| 5 | **배정** | 사용 중 · 보유자의 직무 등급(3/2/3)을 물려받음 |
| 6 | 사용 중 상태의 버튼 | 폐기 버튼이 **없음** |
| 7 | **회수 접수** | 초기화 대기 · **등급 유지** · 보유자 유지 |
| 8 | **초기화 완료** | 재고 · 등급 1/1/1 · 보유자 비워짐 |
| 9 | 변경 이력 | 등록 · 배정 · 회수 접수 · 초기화 완료 4건 |
| 10 | 목록 | 분류 경로와 상태 꼬리표가 보임 |
| 11 | `?opStatus=` 필터 | 주소로 걸리고 새로고침해도 유지 |
| 12 | 대시보드 | 숫자를 누르면 그 필터가 걸린 목록으로 감 |
| 13 | 재고 자산 폐기 (최고관리자) | 폐기됨. 그 뒤로는 할 수 있는 동작이 없음 |
| 14 | **재고 자산을 수리 입고** | 수리 중. **"수리 완료" 버튼이 남아 있음** |
| 15 | 그 자산을 수리 완료 | 목적지에 "사용 중" 이 **없고** 회수 절차만 있음 |
| 16 | 퇴사자를 보유자로 지정 (api 직접) | 409 — 화면 목록만 믿지 않는다 |
| 17 | 하위 분류가 있는 분류로 등록 | 400 — 말단 분류만 붙는다 |
| 18 | `?classId=없는값` · `?opStatus=XX` | 그 필터만 무시하고 목록이 뜸 (500 아님) |
| 19 | 보유자·조직·보증 만료·점검 필터 | 각각 걸리고 주소에 남음 |
| 20 | 보증 만료일이 있는 자산 | 날짜 아래 `D-12` 꼴이 붙고 15일 이하는 붉음 |
| 21 | 390px | 목록·상세 모두 가로 스크롤 없음 |

7번과 8번을 갈라 확인한다. **등급이 내려가는 시점은 회수 접수가 아니라 초기화 완료다** — 그 사이에는 기기에 데이터가 남아 있다. 한 번에 몰아 확인하면 이 구분이 맞는지 알 수 없다.

### 임직원 · 조직 · 직무 (단계 3)

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 사이드바 | 임직원 · 조직 · 직무와 등급 세 항목 |
| 2 | 조직 추가 → 하위 조직 추가 | 들여쓰기로 단계가 보임 |
| 3 | 하위 있는 조직 삭제 | "하위 조직이 있어 지울 수 없습니다" |
| 4 | 소속 임직원 있는 조직 삭제 | "소속 임직원이 N명 있어..." |
| 5 | 직무 추가 (C/I/A 지정) | 등급이 `3 / 2 / 1` 로 보임 |
| 6 | 임직원 추가 (조직·직무 지정) | 목록에서 선택된 상태로 보임 |
| 7 | **직무 수정에 들어가기** | 저장 전에 영향받는 자산 건수가 보임 |
| 8 | **등급을 바꿔 저장** | "N건의 자산 등급을 함께 바꿨습니다" |
| 9 | 등급 반영 확인 (DB) | `INHERITED` 자산만 바뀌고 `MANUAL` 은 그대로 |
| 10 | 보유 자산 있는 사람 퇴사 처리 | "보유 자산이 N건 남아 있어..." |
| 11 | 상태 필터 | 해당 상태만 남음 |
| 12 | **등급을 바꿔 저장 (영향 N건)** | 한 번 더 확인을 묻고, "확인하고 저장" 을 눌러야 저장됨 |
| 13 | 물려받은 자산 있는 직무 삭제 | "등급을 물려받은 자산이 N건 있어..." |
| 14 | 조직을 5단계 아래로 이동 | 깊이 초과로 막힘 (추가에만 검사를 두면 새는 자리) |
| 15 | 같은 메일로 임직원 추가 | "이미 등록된 메일입니다" — **메시지에 메일 주소가 없음** |
| 16 | **자산 있는 사람의 직무를 다른 직무로 바꿈** | 건수를 보여주고 확인을 물음. 확인하면 자산 등급이 새 직무 등급으로 바뀜 |
| 17 | **그 사람의 직무를 비움** | 자산 등급은 **그대로**, 등급 출처가 "직접 지정" 으로 바뀜 |
| 18 | 390px | 가로 스크롤 없음 |

7·8번이 설계의 핵심이다 — 수백 건이 한꺼번에 바뀌므로 저장 전에 건수를 보여주고, 저장 후 몇 건을 바꿨는지 알려준다.

### 변경 이력 (단계 2)

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 분류를 하나 만들고 이름을 바꾼 뒤 `/ko/settings/changes` | 두 행이 보이고 이벤트 이름·대상·동작이 읽힘 |
| 2 | 목록 원문 | 전후 값(jsonb)이 **목록에는 없음** |
| 3 | 상세 → 접기 | 전후 값이 펼쳐지고 다시 닫힘 |
| 4 | CSV 내보내기 | `text/csv`, 전후 값 포함, 첫 3바이트가 `EF BB BF` |
| 5 | 대상 종류 필터 | 해당 종류만 남음 |
| 6 | 변경이 막히는 동작 (하위 있는 분류 삭제) | 이력이 **남지 않음** |

4번의 BOM 은 바이트로 확인한다. `fetch().text()` 는 BOM 을 떼고 디코딩하므로 문자열로 보면 늘 없다고 나온다.

### 분류 · 속성 정의 (단계 2)

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 사이드바 | "분류" 와 "속성 정의" 두 항목이 보임 |
| 2 | `/ko/settings/classification` | 빈 상태에 무엇을 하라는 문구가 보임 |
| 3 | 대분류 추가 | 표에 한 줄 |
| 4 | 같은 코드로 또 추가 | 409 와 안내 문구 |
| 5 | 소문자 코드로 api 직접 호출 | **400** (409 가 아님) |
| 6 | 중·소분류 추가 | 들여쓰기로 단계가 보임 |
| 7 | 소분류 아래 추가 시도 | 상위 선택 목록에 소분류가 없음. api 로 보내면 409 |
| 8 | 이름 바꾸기 → 저장 | 바뀐 이름이 남고, 한 번 더 저장해도 409 가 나지 않음 |
| 9 | ↑ ↓ 로 순서 변경 | 두 행의 위치가 바뀜 |
| 10 | 하위가 있는 분류 삭제 | "하위 분류가 있어 지울 수 없습니다" |
| 11 | `/ko/settings/attributes?classId=abc` | 화면이 죽지 않고 다시 고르라는 안내 |
| 12 | 중분류에 속성 추가 → 소분류 조회 | 상위 것이 먼저 오고 "상위에서 물려받음" 꼬리표 |
| 13 | select 속성 추가 | 선택지가 표에 보임 |
| 14 | 390px 폭 | 두 화면 모두 가로 스크롤 없음 |

8번과 9번을 빠뜨리지 않는다. dto 에 `version` 이 없으면 두 번째 저장이 영구히 409 가 되는데, 한 번만 눌러 보면 통과처럼 보인다.

### 스키마 제약 (단계 4-A)

화면이 없는 조각이므로 psql 과 DB 테스트가 검증의 전부다. `npm run test:db` 가 `tests/schema/` 를 함께 돌린다.

```bash
# 빈 DB 에서 끝까지 도는지 — 이것을 건너뛰면 배포에서 처음 깨진다
psql -h 127.0.0.1 -p 5432 -U ledger -d postgres -c "create database ledger_fresh owner ledger"
DATABASE_URL="postgresql://ledger:$PGPASSWORD@127.0.0.1:5432/ledger_fresh" npx prisma migrate deploy
psql ... -d ledger_fresh -Atc "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'"
psql ... -d ledger_fresh -Atc "select count(*) from pg_constraint where contype='c' and connamespace='public'::regnamespace"
psql -h 127.0.0.1 -p 5432 -U ledger -d postgres -c "drop database ledger_fresh"
```

| 확인 | 기대 |
|---|---|
| 빈 DB 에 `migrate deploy` | 전부 적용. 테이블 29개, CHECK 10개 |
| `select conname from pg_constraint where contype='c'` | 10개가 다 보임 — 마이그레이션을 손으로 고치다 빠뜨리기 쉽다 |
| 계약 대상에 자산과 소프트웨어를 둘 다 | 막힘 |
| 공용계정에 보유자를 넣음 | 막힘 |
| 좌석 수 `null` / `0` / `-1` | 받음 / 받음 / 막힘 |
| 월 환산 `2026-13` · `2026-1` | 둘 다 막힘 |
| 등급이 달린 소프트웨어 삭제 | 막힘 |
| 계약 삭제 | 그 계약의 대상·월 환산만 함께 사라짐 |

**CHECK 제약은 Prisma 스키마 문법으로 선언할 수 없다.** 마이그레이션 SQL 에만 있으므로 아무도 지켜 주지 않는다. `tests/schema/constraints.db.test.ts` 가 그 자리를 메운다.

### 소프트웨어 · 계정 (단계 4-B)

화면은 4-D 에서 만든다. 이 조각은 **DB 테스트와 api 왕복**이 검증의 전부다.
`modules/account/tests/service.db.test.ts` 47건이 service 를, 로그인 뒤 `fetch` 로 도는
api 왕복이 입력 검증과 상태 코드를 본다.

**`USER` 행을 api 로 확인하려면** 검증 DB 에 역할이 `USER` 인 계정이 필요하다. 없으면
`update "user" set role='USER' where email='admin@asset-ledger.local'` 로 잠시 바꿔 확인하고
되돌린다. service 쪽은 DB 테스트가 `personId` 를 넣은 `Ctx` 로 덮는다.

| 확인 | 기대 |
|---|---|
| USER 로 소프트웨어 등록 | **404** — 없는 것과 권한 없는 것을 구분해 응답하지 않는다 |
| USER 로 소프트웨어 조회 | 200 — 전사 공개 |
| USER 의 플랜에 단가 | **필드가 없다** (0 이 아니다) |
| USER 로 계정 목록 | **자기 계정만** 온다. 남의 id 로 질의해도 자기 것만 |
| USER 로 접근자 명단 · 회수 대기 | 404 |
| USER 에게 남의 계정 식별자 | 필드가 없다. 자기 계정의 것은 온다 |
| 정지(SUSPENDED) 계정 | 좌석에서 빠지고, 퇴사하면 회수 대기에는 올라온다 |
| 좌석 상한 `0` 에 한 명 | `over: 1` — `null` 과 뜻이 다르다 |
| 낡은 `version` 으로 저장 | 409 (소프트웨어·플랜·계정·해제 모두) |
| 해제된 계정 수정·책임자 변경·명단 기록 | 모두 409 |
| 개인 계정에 명단 | 400, 접근자 표에 행이 생기지 않는다 |
| 명단에 없는 임직원 uuid | 400, 계정도 함께 롤백 |
| 플랜 없는 계정 둘 | 409 — 한 사람에게 하나만 |
| 단가 13자리 | 400 (500 아님) |
| 해제 뒤 `accountCount` | 0 — `listAccounts` 와 숫자가 맞는다 |
| 좌석 소비 끈 계정 | 좌석 수에 안 세어진다 |
| 관리자 토글만 켜기 | 좌석 수가 변하지 않는다 |
| 상한 없는 플랜에 계정 3개 | `seatTotal` null · `over` 0 |
| 1석 플랜에 둘째 계정 | **201 이고 `over: 1`** — 막지 않는다 |
| 플랜 없이 좌석 소비 | 400 |
| 플랜 없이 좌석 안 씀 (관리 전용) | 201 |
| 다른 소프트웨어의 플랜 | 400 |
| 같은 사람 같은 플랜 두 번 | 409 |
| 다른 플랜 둘 (풀 + 뷰어) | 둘 다 201 |
| 해제 뒤 같은 플랜 재할당 | 201 |
| 공용계정에 책임자 없음 / 명단 없음 | 각각 400 |
| 책임자 변경에 명단 없음 | 400 |
| 명단 기록 | 덮어쓰지 않고 쌓인다 (생성 2 + 변경 1 + 실사 1 = 4) |
| 퇴사자에게 새 계정 | 409 |
| 퇴사자를 책임자로 | 409 |
| **보유 계정 있는 사람 퇴사 처리** | **204 — 자산과 달리 막지 않는다** |
| 회수 대기 | 보유자 퇴사 `HOLDER_LEFT`, 책임자 퇴사 `OWNER_LEFT` |
| 해제 뒤 회수 대기 | 목록에서 빠진다 |
| 플랜·계정 있는 것 삭제 | 409 이고 몇 건인지 알려준다 |
| `?softwareId=엉뚱한값` | 400 (500 아님) |
| 변경 이력 | `SW_CREATE` `PLAN_CREATE` `ACCOUNT_ASSIGN` `ACCOUNT_RELEASE` 가 `change_log` 에 남는다 |

**api 왕복을 건너뛰지 않는다.** service 가 맞아도 zod 스키마가 틀리면 400 이 날 자리에서
500 이 나가고, 그것은 DB 테스트로 드러나지 않는다.

### 비용 · 계약 (단계 4-C)

화면은 4-D 에서 만든다. `modules/cost/rules.test.ts` 17건이 금액 쪼개기를,
`modules/cost/tests/service.db.test.ts` 25건이 service 를, 로그인 뒤 `fetch` 로 도는
api 왕복 39건이 입력 검증과 상태 코드를 본다. USER 경로는 역할을 잠시 바꿔 9건을 따로 돈다.

| 확인 | 기대 |
|---|---|
| 계약 저장 | 기간 전체의 월 환산이 **한 번에** 생긴다 (12달 계약 → 12행) |
| 월 환산 합계 | 계약 금액과 **정확히 일치**. 나머지는 마지막 달에 몰린다 |
| 396만 / 12 · 100만 / 12 | 33만 × 12 · 83,333 × 11 + 83,337 |
| 대상 이름 | 자산과 소프트웨어 **양쪽**에서 온다. 지워졌으면 빈 문자열 |
| 금액을 고침 | 월 환산을 다시 만든다 |
| **이름만 고침** | 월 환산을 건드리지 않는다. 보정한 달이 살아 있다 |
| **결제가 붙은 달** | 남고, **그 금액이 잔액에서 빠진다** — 합계는 여전히 계약 금액과 같다 |
| 1월에 33만 붙은 채 120만으로 고침 | 1월 330,000 · 2~12월 79,090 × 10 + 79,100 · **합계 1,200,000** |
| **기간을 당겨 결제 붙은 달이 기간 밖으로** | 그 행이 남고 `note` 에 "계약 기간 밖", `offRule` 이 `OUTSIDE_PERIOD` |
| 해지 `2026-06-20` | 1~6월 그대로, **7월부터 0**. `zeroed: 6` · `keptPaid: 0` |
| **9월에 결제가 붙은 채 6월 해지** | 9월은 남고 `offRule` 이 `AFTER_TERMINATION`. **`zeroed: 5` · `keptPaid: 1`** |
| 두 번 해지 · 시작일보다 이른 해지 · 보관된 계약 해지 | 409 · 400 · 409 |
| 보관 | 목록에서 빠지고 `?includeArchived=1` 로는 보인다. **비용 숫자는 불변** |
| 결제 있는 계약 삭제 | 409 — 몇 건인지 알려준다. 해지를 쓰라고 말한다 |
| 결제 없는 계약 삭제 | 대상·월 환산이 함께 사라진다 |
| 환불 | 음수 결제 행으로 받고 그 달 **실지출만** 줄인다 (환산은 불변) |
| 원화 금액에 소수점 | 400 — 칸이 `Decimal(14,0)` 이라 반올림되어 들어갔다 |
| 외화 금액만 적고 환율 없음 | 400 |
| 월 환산이 물린 결제 삭제 | 409 — 먼저 떼야 한다 |
| 같은 달에 결제를 두 번 매기 | 409 — 덮어쓰면 앞 결제의 "남긴다" 표시가 조용히 풀린다 |
| **외화 계약에 자동 적용 켜짐** | 기준일 고시를 가져오고 `fxSource` 에 고시일자를 적는다 |
| **7일 넘은 고시만 있음** | 400 — 며칠 지났는지 알려주고 자동 적용을 끄라고 말한다 |
| **자동 적용 꺼짐 + 환율 비움** | 400. 적으면 그 값을 쓰고 **이름을 고쳐도 덮이지 않는다** |
| **자동 적용 켠 채 환율도 적음** | 400 — 어느 값이 쓰였는지 알 수 없다 |
| **통화만 외화로 바꿈** | 400 (`contract_fx_pairs_currency`). 고시가 있으면 환율이 따라 들어온다 |
| 원화 계약에 환율 · 원화에 자동 적용 | 각각 400 (`contract_fx_pairs_currency` · `contract_krw_no_fx_auto`) |
| 보정 이유 없음 | 400. 적으면 그 달만 바뀐다 |
| 일회성 | 기간으로 쪼개지고 요약의 `onetimeKrw` 에 **따로** 잡힌다 |
| 갱신 목록 | 해지·보관된 계약은 안 올라온다 |
| **지난 갱신일** | **목록 맨 위에 `overdue: true` 로 올라온다** — 빼면 놓친 계약이 사라진다 |
| 대상별 비용 | 되풀이와 일회성을 갈라 세고, **가장 이른** 갱신일을 돌려준다 |
| `2026-13` · `2026-1` · 거꾸로 된 기간 | 모두 400 |
| 금액 13자리 · `?targetId=엉뚱한값` · `?renewals=abc` | 400 (500 아님) |
| 고시 환율 6자리(`1466.666667`) | 받는다 — `zMoney` 로는 400 이 났다 |
| 낡은 `version` 으로 해지·보관 | 409 |
| 날짜 자리에 `2026-02-29` | 400 — service 도 본다. 3월 1일로 굴러가지 않는다 |
| **USER 로 비용 조회** | **404** — 없는 것과 구분해 응답하지 않는다 |
| **USER 로 계약·결제 등록** | **404** — `respond.ts` 가 `Forbidden` 도 404 로 바꾼다 |
| USER 로 소프트웨어 조회 | 200 — 비용만 막혔다 |

**`cleanDb` 에 표를 빠뜨리면 엉뚱한 테스트가 빨개진다.** `fx_rate` 를 더하고 지우지 않아
다음 실행에서 유니크 제약으로 터졌다. `tests/arch/clean-db.test.ts` 가 스키마의 모든 표를
세므로, 표를 늘리면 그 테스트가 먼저 알려 준다.

## 검증 범위 밖

- **IP 화이트리스트.** 절대 규칙 8 은 nginx 가 `$remote_addr` 로 덮어쓴 `X-Real-IP` 만 읽는 것을 전제로 한다. 이 환경에는 nginx 가 없어 헤더를 채우는 주체가 다르다. 통과해도 운영에서 같다는 보장이 없으므로 EC2 에서 따로 확인한다. 단계 6 의 e2e 는 헤더를 직접 실어 흉내 낸 것이다 — 클라이언트가 보낸 `X-Real-IP` 를 nginx 가 덮어쓰는지, Better Auth 가 같은 값을 읽는지(`advanced.ipAddress`)를 EC2 에서 본다.
- **TLS 종료 · 요청 크기 제한 · 백업 · 스케줄 작업.** 모두 EC2 전제다.

## 끝나면

```bash
sudo -u pgrun /opt/pg18/bin/pg_ctl -D /var/lib/pgledger stop
```

데이터와 `.env` 는 남기지 않는다. 검증용 가짜 데이터만 들어 있어야 하며, 실제 임직원 정보를 넣은 적이 있으면 그 환경은 폐기 대상이다.

### 화면 (단계 4-D)

브라우저로 끝까지 눌러본다. 로그인 뒤 20건을 자동으로 돈다.

| 확인 | 기대 |
|---|---|
| 사이드바 | 소프트웨어·계정·공용계정·계약·비용 다섯 메뉴로 모두 간다 |
| 소프트웨어 현황 | 좌석 막대가 사용률 5단계로 그려진다 |
| **상한 없는 플랜** | 막대 없이 **이용자 수**만 적는다 (`used` 가 아니라 `members`) |
| 소프트웨어 상세 | 플랜·계정·공용계정·계약이 한 화면에 |
| **좌석 토글** | 끄면 현황의 좌석 집계가 **바로 줄어든다** (4/5 → 3/5) |
| **관리자 토글** | 좌석 집계를 **바꾸지 않는다** — 별개 축이다 |
| 토글을 누른 직후 | 서버 왕복을 기다리지 않고 그 자리가 바뀐다. 실패하면 되돌린다 |
| 공용계정 · 명단 없이 저장 | 막고 이유를 말한다 |
| 공용계정 · 책임자와 명단 | 함께 적으면 저장된다 |
| 비용 대시보드 | 실제 지출·월 환산·일회성 세 숫자를 나란히 |
| 달별 막대 | 두 숫자를 **나란히** 세운다. 쌓지 않는다 |
| `?from=2026-13` | 기본 기간으로 떨어진다 (500 아님) |
| `?onetime=only` | 일회성만 남는다 |
| 라이트·다크·420px | 가로 넘침 없음 · 콘솔 오류 없음 |

**표 선택자에 `:has-text` 를 쓸 때 주의한다.** `tr:has-text("풀 시트")` 는 그 행의 `select` 안에 있는 **option 텍스트까지** 본다. 플랜 드롭다운이 모든 플랜을 담고 있으므로 같은 소프트웨어의 모든 행이 걸린다. 상태로 좁혀야 한다(`filter({ has: ... input:checked })`).

**화면을 찍기 전에 데이터가 있는지 본다.** `npm run test:db` 가 `cleanDb` 로 표를 비우므로, 테스트를 돌린 뒤 스크린샷을 찍으면 빈 화면이 나온다. `scripts/seed-demo-cost.ts` 를 다시 돌린다.

### 빈 DB 에서 화면만으로 (단계 4-D)

**이것을 돌리지 않으면 화면이 끝난 것이 아니다.** 시드 데이터로 목록이 그려지는 것만 보면 등록 경로가 빠진 것을 놓친다.

소프트웨어·플랜·계정·계약 표를 비우고 로그인해 화면만으로 16단계를 돈다.

| 단계 | 기대 |
|---|---|
| `/software` | 빈 상태 안내가 보이고 **등록 버튼이 있다** |
| 소프트웨어 등록 | 목록에 바로 뜬다 |
| 상세에서 플랜 등록 (좌석 3) | 막대가 그려진다 |
| 상세에서 플랜 등록 (좌석 비움) | **`0 / 무제한`** 으로 적고 막대를 그리지 않는다 |
| 계정 할당 · 세 명 한 번에 | "3명에게 붙였습니다" |
| 좌석이 찬 뒤 | `3 / 3` |
| 한 명 더 할당 | 막지 않고 **"좌석을 1 넘겼습니다"** |
| 공용계정 · 책임자 없이 | 막는다 |
| 공용계정 · 명단 없이 | 막는다 |
| 공용계정 · 둘 다 적음 | 등록된다 |
| 계정 두 건 선택 | 일괄 막대가 뜬다 |
| **일괄 해제** | "2건을 해제했습니다" — DELETE 에 `version` 을 보내야 한다(함정 37) |
| 계약 등록 | 대상으로 그 소프트웨어를 고를 수 있다 |
| `/software` 다시 | 월 비용이 올라와 있다 |

**해제·삭제 버튼은 반드시 눌러 본다.** 목록이 그려지는 것만 보면 지우는 길이 깨진 채 남는다 — 실제로 세 곳이 본문 없이 DELETE 를 보내 400 을 받고 있었다.

### 보안 지원 종료 (단계 5)

판정은 **수집분 · 하드웨어 등록 · 자산의 OS 세 칸**이 맞물려야 나온다. 하나만 보고는 알 수 없다.

| 확인 | 이렇게 보인다 |
|---|---|
| 수집기가 v1 응답을 읽는다 | `eolFrom` 이 null 인 릴리스는 빠지고, 구 API 의 `eol: false` 가 와도 버린다 |
| `schema_version` major 가 다르면 멈춘다 | 그 제품만 실패하고 알림이 남는다. 나머지 제품은 저장된다 |
| 모델 미등록 | **판정 보류.** 교체로 떨어지지 않는다 — 등록을 안 했다는 이유로 예산이 잡히면 안 된다 |
| 상위 OS 등록 | 보류가 **업그레이드**로 바뀐다. 상위 OS 도 끝났으면 **교체** |
| 에디션이 빈 자산 | 그 릴리스의 가장 이른 종료일로 판정되고 행에 "에디션 미확인" |
| 수집 범위 밖 OS | 목록에 오르지 않고 **요약에서 건수로** 센다. 행에 달면 그 행이 안 올라와 보이지 않는다 |
| 확인을 누름 | 판정·확인자·시각이 남고 그 행의 버튼이 "확인" 표시로 바뀐다 |
| 그 자산의 OS 를 올림 | 확인이 무효가 되어 **"재확인 필요"** 로 돌아간다 |
| 만료 알림 | 하루치 한 통의 본문에 `[보안 지원 종료]` 블록이 들어온다. 보류는 들어오지 않는다 |

실제 수집값으로 화면을 띄워 네 갈래가 모두 보이는 것과 콘솔 오류가 없는 것을 확인했다(2026-11-06).

### 접근 통제 (단계 6)

이 환경에는 nginx 가 없다. **요청에 `X-Real-IP` 를 직접 실어 nginx 를 흉내 낸다** — e2e(`e2e/access.spec.ts`)가 그렇게 한다. 흉내가 통과해도 운영의 nginx 가 그 헤더를 덮어쓰는지는 따로 확인해야 한다(아래 "검증 범위 밖"). 주소는 문서용 예약 대역(RFC 5737)만 쓴다.

| 확인 | 이렇게 보인다 |
|---|---|
| IP 제한 화면을 엶 | 첫 줄에 "최고관리자 계정에만 걸리는 제한", 추가 칸에 현재 IP `/32` 가 미리 채워짐 |
| 목록에 현재 IP 없이 켬 | 거부. "지금 접속한 IP 가 허용 목록에 없습니다" |
| 켬 | "확인 대기" + 15분 확인 띠. 마감 시각이 적힘 |
| 확인을 누름 | "켜짐". 띠가 사라짐 |
| 목록 밖 IP 의 최고관리자 세션 | 모든 경로 403 — `/api/auth/*` 포함 |
| 목록 밖에서 최고관리자 로그인 | 비밀번호가 맞아도 403. 접속 기록에 "거부 · 허용 목록 밖 최고관리자" |
| 같은 IP 의 관리자·직원 | 막히지 않음 |
| 끔 | 바로 "꺼짐". 목록 밖 IP 도 다시 들어옴 |
| **확인하지 않고 15분이 지남** | **저절로 꺼짐.** `change_log` 에 `IP_GUARD_UPDATE` · `system` · 수행자 없음 — 아래 시계 옮기기로 본다 |
| 같은 IP 에서 로그인 요청 6건을 한꺼번에 | 그 IP 만 모든 경로 403. 다른 IP 의 로그인 화면은 열림 — 계정은 막지 않는다 |
| 접속 기록 화면에서 차단 해제 | "해제된 차단" 으로 내려가고 그 IP 가 다시 들어옴 |
| 새 브라우저로 로그인 | 접속 기록 기기 칸에 "새 기기" |
| `npm run ip-allowlist:disable` · `npm run ip-block:release -- <IP>` | 끄고·풀고 `change_log` 에 `system` 으로 남음. 인자가 없으면 종료 코드 2 |

**15분 원복은 서버 시계를 옮겨 본다.** 기다리지 않는다. 서버(Node)를 libfaketime 아래 띄우고 시각 파일을 고치면 다음 호출부터 시계가 바뀐다.

```bash
echo "+0" > /tmp/ft.rc
LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 \
  FAKETIME_TIMESTAMP_FILE=/tmp/ft.rc FAKETIME_NO_CACHE=1 npm start
# 켜고 확인하지 않은 채로
echo "+16m" > /tmp/ft.rc   # 다음 요청에서 loadGuard() 가 끈다
```

`TZ` 만 바꿔서는 안 된다 — 유예는 시각 차이로 판정하므로 시간대와 무관하다. 단계 6 에서 이 방법으로 확인했다(2026-11-07) — 켜고 확인하지 않은 채 목록 밖 최고관리자 403, 서버 시계 +16분 뒤 200, `ip_setting.enabled` 거짓, `change_log` 에 `IP_GUARD_UPDATE / system / 수행자 없음` 한 줄.

### 만료 알림과 스케줄러 (단계 4-E)

알림은 **기록(PENDING)과 발송을 나눈다.** 하루치를 한 통으로 모으는지, 두 번 돌아도 한 통인지는 행 수로만 드러난다.

```bash
# 1 · 스케줄러가 뜨는지. SCHEDULER 가 on 이 아니면 띄우지 않는다.
SCHEDULER=on npm start
#   {"msg":"스케줄러 시작","jobs":["fx-collect","notify-flush","expiry-daily"]}
#   1분 뒤  {"msg":"작업 완료","job":"notify-flush","result":{"sent":0,"failed":0}}
```

| 확인 | 이렇게 보인다 |
|---|---|
| 하루치를 한 통으로 모은다 | 갱신 4건이 `notification_log` **한 행**의 본문에 묶여 들어간다 |
| 같은 날 두 번 돌아도 한 통 | 2회차가 `notified:false` — 부분 유니크 `notification_dedupe` 가 막는다 |
| 기록과 발송이 분리된다 | 만든 직후 `PENDING`, `flushNotifications()` 뒤 `SENT` 와 `sentAt` |
| 권한이 없는 종류만 빈다 | 보증 조회 권한이 없어도 갱신·회수는 그대로 들어온다 |
| 환율 키가 없으면 조용히 끝난다 | `{"saved":0,"skipped":"no-key"}` — 키 원문은 로그에 남지 않는다 |
| 고시가 오류를 돌려주면 터진다 | `result` 2·3·4 는 값이 전부 null 인 한 줄로 와, 분기가 없으면 **0건 성공으로 끝난다**(05-operations) |

> 검증 때 쓴 스크립트는 저장소에 남기지 않는다. `getExpiryDigest` → `runDailyExpiry` 두 번 → `flushNotifications` → `collectFxRates` 를 차례로 부르고 행 수와 `result` 를 찍으면 된다. 계약은 **service 로** 만든다 — Prisma 로 직접 넣으면 필드 이름이 맞아도 제약을 건너뛴다.

### 화면 왕복 — `npm run test:e2e`

**손으로 눌러 본 것은 저장소에 남지 않는다.** 4-D 에서 34건을 돌리고도 치명 두 건이 들어갔다(07-pitfalls 39). 깨지면 쓸 수 없게 되는 길만 `e2e/` 에 고정한다.

```
npm run build && npm start &     # 서버를 먼저 띄운다
npm run test:e2e
```

**계정 값은 `.env` 에서만 읽는다.** `SEED_ADMIN_PASSWORD` · `E2E_PASSWORD` · `E2E_NEW_PASSWORD` 세 개가 있어야 돌아간다. 코드에 기본값을 두었더니 시드가 만든 값과 어긋난 채 **로그인만 조용히 실패했다**(07-pitfalls 47). `playwright.config.ts` 가 `.env` 를 읽어 둔다.

**빈 DB 에 시드만 넣고 돌아간다.** 시드 계정은 최초 로그인에서 비밀번호 변경이 강제되므로 `login()` 이 그 화면을 넘는다. 이 길이 막히면 처음 설치한 사람이 아무것도 할 수 없다.

| 파일 | 지키는 것 |
|---|---|
| `auth.setup.ts` | 로그인 한 번. 테스트마다 다시 들어가면 뒤쪽이 막힌다 |
| `setup-flow.spec.ts` | **화면만으로 끝까지 등록된다** — 소프트웨어 → 플랜 → 할당 → 공용계정 → 일괄 해제 |
| `contract.spec.ts` | 계약을 **고칠 수 있다**. 수정 화면이 대상을 켜진 채로 연다. 월 환산 합계가 금액과 같다 |
| `permission.spec.ts` | 없는 id·uuid 아닌 id 가 404(500 아님). 사이드바 모든 메뉴가 200 |
| `seat.spec.ts` | 좌석 토글이 집계를 바꾸고 관리자 토글은 바꾸지 않는다 |
| `narrow.spec.ts` | **390px 에서 옆으로 밀리지 않는다** — 표에 행을 채운 뒤 밀어 본다 |
| `eol.spec.ts` | 지원 종료 화면이 열리고 하드웨어 상위 OS 를 등록·수정·삭제할 수 있다 |
| `theme.spec.ts` | **OS 가 라이트여도 기본은 다크**다. 설정에서 고른 테마가 새로고침 뒤에도 남고 되돌릴 수 있다 |
| `helpers.ts` | 전제를 화면으로 만든다 — 시드는 계정만 만들고 임직원은 만들지 않는다 |

**빈 DB 를 전제하지 않는다.** 각 테스트가 자기 데이터를 만들고, 상태를 바꾼 것은 끝에서 되돌린다 — 몇 번을 돌려도 같은 결과여야 한다.

**`test.skip()` 을 쓰지 않는다.** 전제가 없을 때 건너뛰면 `7 passed` 가 아니라 `5 passed 2 skipped` 가 되는데, 줄 수만 보면 초록이라 지나친다. 4-E 검증에서 좌석과 등록 흐름 두 건이 **그렇게 조용히 빠져 있었다** — 4-D 치명 두 건을 잡으려고 만든 바로 그 둘이다. 전제는 `helpers.ts` 의 `ensurePeople` · `ensureSeatFixture` 가 **화면으로** 만들고, 그래도 비어 있으면 실패한다(07-pitfalls 41).

**가드가 실제로 잡는지 확인했다.** `contract-form.tsx` 에서 `targetId` 를 조인 행 id 로 되돌리니 계약 수정 테스트만 빨개졌다. 390px 검사도 `globals.css` 의 `contain: paint` 를 빼고 돌려 `/ko/accounts` 가 빨개지는 것을 확인했다.

**390px 는 손으로 줄여 보던 것이었고, 그래서 새어 있었다.** 단계 4 완료 조건에 적혀 있었는데 계정 관리 화면이 실제로 298px 밀리고 있었다 — `overflowsX` 헬퍼를 만들어 두고 아무 데서도 부르지 않은 채였다(07-pitfalls 42).
