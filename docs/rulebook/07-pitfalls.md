# 07 자주 하는 실수

익숙한 패턴으로 돌아가다가 생기는 것들이다. 코드를 쓰기 전에 훑는다.

## 1 api 에서 Prisma 직접 호출

```ts
// 금지
export async function GET() {
  const assets = await prisma.asset.findMany()
  return Response.json(assets)
}
```

```ts
// 올바름
export async function GET() {
  const ctx = await requireCtx()
  return Response.json(await listAssets(ctx))
}
```

## 2 상태만 바꾸고 이력을 안 남김

```ts
// 금지
await prisma.asset.update({ where: { id }, data: { opStatus: 'IN_USE' } })
```

```ts
// 올바름 — 같은 트랜잭션에서 둘 다
await uow.run(async ({ asset, event }) => {
  await asset.save(after)
  await event.append({ assetId: id, type: 'ASSIGN', before, after, actorId: ctx.userId, source: 'ui' })
})
```

`tests/arch/service.test.ts` 가 막는다 — 쓰기가 트랜잭션 밖이거나 같은 경계에 이력이 없으면 빨개진다. 가드가 없는 동안 가장 늦게 만든 `eol` 이 세 곳을 빠뜨렸다(리뷰 01 R-1·R-3).

## 3 Prisma 객체를 화면으로 그대로

```ts
// 금지
return <Detail asset={await prisma.asset.findUnique({ where: { id } })} />
```

```ts
// 올바름
return <Detail asset={await getAsset(ctx, id)} />   // dto 를 반환
```

## 4 core/domain 에서 라이브러리 import

```ts
// 금지 — core/domain/asset/rules.ts
import { z } from 'zod'
import type { Asset } from '@prisma/client'
```

```ts
// 올바름 — 타입을 직접 선언한다
import type { Asset } from './types'
```

## 5 모듈의 service 를 직접 호출

```ts
// 금지 — modules/loss/service.ts
import { listAccountsByPerson } from '@/modules/account/service'
```

```ts
// 올바름
import { accountReads } from '@/modules/account/reads'
```

## 6 트랜잭션 안에서 알림 발송

```ts
// 금지
await uow.run(async ({ asset, event }) => {
  await asset.save(after)
  await event.append(...)
  await sendEmail(...)      // 메일 서버가 느리면 트랜잭션이 열려 있다
})
```

```ts
// 올바름 — 커밋 후
const r = await uow.run(...)
await queueNotification({ kind: 'ASSIGNED', targetId: r.id })
```

## 7 객체 인가 누락

```ts
// 금지 — 역할만 보고 통과
if (ctx.role !== 'USER') return await repo.findById(id)
```

```ts
// 올바름 — 그 건에 대한 자격을 본다
const asset = await repo.findById(id)
if (!asset || !canRead(ctx, asset)) throw new NotFound()
```

## 8 날짜를 문자열로

```ts
// 금지
if (asset.warrantyUntil < '2026-12-31') { ... }
```

```ts
// 올바름
if (asset.warrantyUntil && asset.warrantyUntil < new Date('2026-12-31')) { ... }
```

## 9 상태값을 문자열 리터럴로 흩뿌림

```ts
// 금지
if (asset.opStatus === 'in_use') { ... }     // 대소문자도 틀렸다
```

```ts
// 올바름 — 타입이 잡아준다
if (asset.opStatus === 'IN_USE') { ... }
```

## 10 로그에 개인정보

```ts
// 금지
logger.info({ user: session.user }, '로그인 성공')
```

```ts
// 올바름
logger.info({ userId: session.user.id, ip }, '로그인 성공')
```

## 11 X-Forwarded-For 를 읽음

```ts
// 금지 — 클라이언트가 위조할 수 있다
const ip = req.headers.get('x-forwarded-for')?.split(',')[0]
```

```ts
// 올바름 — nginx 가 $remote_addr 로 덮어쓴 값
const ip = req.headers.get('x-real-ip')
```

## 12 middleware.ts 를 만듦

Next.js 16 에서는 `proxy.ts` 다. 함수 이름도 `proxy` 다. `middleware` 라는 이름으로 만들면 동작하지 않는다.

## 13 설계에 없는 테이블을 만듦

필요해 보여도 먼저 묻는다. 테이블이 늘면 마이그레이션·백업·증적 범위가 함께 늘어난다.

## 14 모듈 파일을 빠뜨림

`reads.ts` 나 `tests/` 가 비어 있다고 건너뛰지 않는다. 빈 파일을 두고 주석으로 이유를 적는다.

## 15 비밀번호 강제 변경을 proxy 로 잠가버림

`mustChangePassword` 가 true 인 동안 `/password` 외의 모든 경로를 변경 화면으로 돌려보내면, **플래그를 내리는 api 자신도 막힌다.** 비밀번호는 바뀌지만 플래그가 그대로 남아 영구히 변경 화면에 갇힌다. 1단계 검증에서 실제로 걸렸고 `POST /api/me/password-changed` 가 307 로 돌아가는 것으로 드러났다.

예외 목록을 두고 거기에 그 api 를 넣는다.

```ts
const PASSWORD_FLOW = [/\/password$/, /^\/api\/me\/password-changed$/]
if (mustChange && !PASSWORD_FLOW.some((p) => p.test(pathname))) { ... }
```

상태 전이를 막는 규칙을 proxy 에 넣을 때마다 **그 상태를 푸는 경로가 예외에 있는지** 확인한다.

## 16 인증 상태가 바뀐 직후 router.push

로그인·비밀번호 변경 직후의 `router.push('/ko')` 는 제자리에 머물 수 있다. 조금 전 같은 경로가 리다이렉트로 돌아간 결과가 클라이언트 라우터 캐시에 남아 있고, push 가 그 캐시를 재생하기 때문이다. 세션 쿠키가 막 생기거나 바뀐 뒤에는 캐시를 믿지 않고 `window.location.assign` 으로 통째로 다시 불러온다.

## 17 proxy 매처에서 _next 를 일부만 제외

`_next/static` 과 `_next/image` 만 빼면 개발 서버의 `/_next/hmr` 웹소켓까지 proxy 를 탄다. 업그레이드 요청에 리다이렉트가 돌아가 핸드셰이크가 깨지고, 화면이 하이드레이션되지 않아 폼이 통째로 먹통이 된 것처럼 보인다. `_next/` 전체를 뺀다.

## 18 Better Auth 의 이메일 형식과 trusted origin

- 로그인 ID 는 점이 있는 도메인이어야 한다. `admin@local` 은 1.7.16 에서 `[body.email] Invalid email address` 로 거부된다. 기본 계정은 `admin@asset-ledger.local` 을 쓴다.
- `BETTER_AUTH_URL` 이 브라우저가 실제로 접속한 출처와 다르면 로그인이 **403** 으로 막힌다. `localhost` 로 적어두고 `127.0.0.1` 로 접속하면 걸린다. 배포 도메인과 반드시 같은 값을 넣는다.

## 19 Prisma 7 에서 마이그레이션 폴더를 못 찾음

스키마를 `prisma/schema/` 폴더로 두면 7 은 마이그레이션도 그 폴더 밑에서 찾는다. `prisma.config.ts` 에 `migrations.path` 를 적지 않으면 `migrate deploy` 가 **오류 없이** "No migration found" 로 넘어간다. 테이블이 하나도 없는데 성공처럼 보이는 것이 가장 위험하다.

## 20 마이그레이션 폴더를 미래 날짜로 만듦

적용 순서는 폴더 이름의 사전순이다. 손으로 `20261105000000_init` 을 만들어 두고 11월 4일에 `migrate dev` 를 돌리면 `20261104xxxxxx_...` 가 **init 보다 앞에** 놓인다. 이미 돌아가는 DB 는 멀쩡하지만(적용 기록은 따로 남는다) **빈 DB 에 배포하면 테이블이 없는 상태에서 다음 마이그레이션이 실행되어 깨진다.** 단계 2 에서 실제로 `relation "asset" does not exist` 로 드러났다.

고칠 때는 폴더 이름을 바꾸고 `_prisma_migrations` 의 `migration_name` 도 함께 바꾼다. 한쪽만 바꾸면 Prisma 가 적용 안 된 마이그레이션으로 본다.

## 21 입력 형식 오류를 Conflict 로 던짐

코드 형식·키 형식·허용되지 않은 타입은 **입력 오류**이므로 400 이다. `Conflict` 로 던지면 409 가 나가고, 낙관적 잠금 충돌(진짜 409)과 구분되지 않는다. 형식은 api 의 zod 로 막고, service 는 2차 방어로 `Invalid` 를 던진다.

## 22 dto 에 version 을 넣지 않아 수정이 불가능해짐

낙관적 잠금을 쓰는 테이블은 수정 요청에 `version` 을 받아야 한다. 그런데 화면은 dto 에 적힌 필드만 받으므로(절대 규칙 2) **dto 에 `version` 이 없으면 화면이 수정 요청을 만들 수 없다.** 두 번째 저장이 영구히 409 가 된다. 사람이 고치는 테이블의 dto 에는 `version` 을 넣는다.

## 23 테스트에서 TRUNCATE ... CASCADE

`CASCADE` 는 그 테이블을 참조하는 테이블까지 비운다. `classification` 을 비우면 `asset.class_id` FK 를 타고 `asset`·`asset_event`·`attachment` 가 함께 사라진다. 룰북 02 가 `cascade delete` 를 금지한 이유가 그대로 적용된다. 테스트 정리는 자식부터 `deleteMany()` 로 지운다.

## 24 `upsert` 의 `update` 를 비워 두고 카운터를 올림

```ts
// 틀렸다 — 두 요청이 같은 번호를 받는다
const row = await tx.appSetting.upsert({ where: { id: 1 }, create: {...}, update: {} })
await tx.appSetting.update({ where: { id: 1 }, data: { assetNoSeq: row.assetNoSeq + 1 } })
```

`update: {}` 는 아무것도 바꾸지 않으므로 **행 잠금을 걸지 않는다.** 둘이 같은 값을 읽고 같은 번호를 쓴다. 증분 갱신을 한 문장으로 보내고 그 **반환값**을 쓴다.

```ts
const row = await tx.appSetting.upsert({
  where: { id: 1 }, create: { id: 1, assetNoSeq: 1 }, update: { assetNoSeq: { increment: 1 } },
})
// row.assetNoSeq 가 이번에 쓸 번호다
```

## 25 `take` 로 묶음을 끊고 조건을 뒤에서 걸러냄

```ts
// 틀렸다 — 101건째부터 영원히 손대지 못한다
const batch = await prisma.asset.findMany({ where: { inheritedFrom: id }, take: 100 })
const todo = batch.filter((a) => a.ciaC !== cia.c)
```

1회차에 앞 100건을 바꾸면 2회차도 **같은 100건을 읽고** 전부 걸러내 0건이 되어 멈춘다. 끊어 읽는 일괄 작업은 **"아직 처리되지 않은 것" 을 질의 조건에 넣는다.** 그래야 묶음을 처리할수록 대상이 줄어드는 것이 보장된다. 재실행도 같은 조건으로 이어진다.

## 26 "오늘" 을 UTC 로 셈

`new Date().getUTCFullYear()`·`getUTCMonth()` 로 날짜를 세면 한국에서 **오전 9시 이전에 하루가 어긋난다.** 1월 1일 오전에 등록한 자산에 작년 연도가 붙고, 월말 오전에 "이번 달 만료" 가 다음 달을 집는다. 시각 규정은 `docs/design/05-operations.md`, 구현은 `core/domain/day.ts` 한 곳이다.

`new Date().toISOString().slice(0, 10)` 도 같은 함정이다 — UTC 날짜를 자른다. 변경 이력 내보내기 파일명이 한국 시각 00~09시에 전날 날짜로 나갔고, 수집 실패 알림의 하루 1통 열쇠가 한국 하루와 9시간 어긋나 있었다(리뷰 01 R-6 나). `tests/arch/day.test.ts` 가 `day.ts` 밖의 자르기를 막는다. "오늘" 은 `kstToday()`, 저장된 날짜 칸은 `dayOf()` 다.

**맞는 헬퍼를 틀린 칸에 써도 같은 결함이다.** 자르는 모양을 막자 결함은 `dayOf(r.fetchedAt)` 로 옮겨갔다 — `fetchedAt` 은 시각 칸이라 UTC 날짜가 나왔고, db 테스트는 한국 00~09시에만 빨개져 나머지 15시간 동안 아무도 몰랐다(리뷰 01 R-8). 시각 칸을 날짜로 보여줄 때는 `kstDayOf()` 다. 같은 가드가 `.prisma` 를 읽어 `dayOf` 의 인자가 `@db.Date` 칸인지 본다. 시각에 따라 갈리는 테스트는 **입력 시각을 박아서** 언제 돌려도 같은 것을 보게 한다.

## 27 화면이 걸러낸 것을 service 가 다시 보지 않음

목록에서 퇴사자를 빼고 버튼을 숨기는 것은 **편의**다. api 를 직접 부르면 그대로 통과한다. 조회·수정·첨부 다운로드·내보내기 네 지점의 인가(절대 규칙 7)와 별도로, **상태에 따라 막아야 하는 일은 service 가 저장 직전에 다시 본다.** 퇴사자 배정, 폐기 자산 수정, 사고 자산 배정이 모두 여기 해당한다.

## 28 화면 버튼 목록이 막다른 길을 만듦

전이표에 길이 있는데 화면이 버튼을 주지 않으면 그 자산은 **화면에서 꺼낼 수 없다.** 보유자 없는 수리 건에 빈 배열을 돌려준 것이 그 예다 — 전이표에는 `REPAIR → WIPE_PENDING` 이 있었다. 버튼 목록을 좁힐 때는 전이표를 보고 **남는 길이 하나라도 있는지** 확인한다. 테스트가 빈 배열을 정답으로 못 박아 두면 결함이 규격이 된다.

## 29 `<>` 에 key 를 줌

`dt`·`dd` 처럼 두 칸을 함께 반복할 때 `<>` 로 묶으면 key 를 줄 수 없다. 자식에 key 를 붙여도 경고가 사라지지 않는다. `<Fragment key={...}>` 를 쓴다.

## 30 relation 이 있으니 `include` 로 읽어도 된다고 생각함

Prisma 는 관계의 **양쪽 필드를 모두 요구한다.** `contract_target.asset_id` 에 외래키를 걸면 `Asset.contractTargets` 가 함께 생긴다. 외래키를 지키면서 역관계만 뺄 수는 없다.

그래서 **스키마에는 낮은 층이 높은 층 테이블을 읽는 길이 깔려 있다.** `lifecycle`(1)이 `prisma.asset.findMany({ include: { contractTargets: true } })` 한 줄로 `cost`(2)의 테이블을 읽는다. import 가 없으므로 층 검사의 import 규칙에 걸리지 않는다 — `include` 는 문자열이 아니라 객체 키다.

`tests/arch/layer.test.ts` 가 이것을 따로 검사한다. 같은 층과 더 높은 층의 relation 필드를 `include`·`select` 키로 쓰면 실패한다. 낮은 층을 조인해 읽는 것(자산 목록이 보유자 이름을 함께 읽는 것)은 성능 때문에 허용한다.

## 31 층 번호를 여러 곳에 복사함

층을 재배치할 때 `CLAUDE.md`·`04-architecture.md`·`roadmap.md` 를 고치고 `tests/arch/layer.test.ts` 의 표를 빠뜨렸다. 그 결과 **설계가 하라고 적은 호출을 층 검사가 거부하는** 상태가 됐다. 아직 그 모듈 폴더가 없어 테스트는 초록이었고, 다음 단계에서야 드러날 결함이었다.

지금은 층의 정본이 `CLAUDE.md` 의 "모듈 층" 목록 하나다. 테스트가 그 목록을 읽고, 각 모듈 `slot.ts` 의 `layer` 가 목록과 같은지도 함께 본다. **잘못된 가드는 없는 가드보다 나쁘다** — 없으면 사람이 조심하지만, 틀린 가드는 사람을 틀린 방향으로 떠민다.

## 32 제약 테스트가 "어떤 오류든" 통과로 봄

```ts
// 틀렸다 — 문법 오류·없는 칸·엉뚱한 외래키로 거부돼도 통과한다
await expect(prisma.$executeRawUnsafe(sql)).rejects.toThrow()
```

공용계정 CHECK 를 검사하던 테스트가 보유자 자리에 **엉뚱한 uuid** 를 넣고 있었다. 외래키가 먼저 거부하므로 **CHECK 를 지워도 초록**이었다. 제약 이름까지 본다.

```ts
await expect(prisma.$executeRawUnsafe(sql)).rejects.toThrow(/software_account_shared_person/)
```

받아야 하는 쪽도 같다. `resolves.toBeDefined()` 는 `$executeRawUnsafe` 가 돌려주는 **0건 갱신**도 통과시킨다. 밑자료가 깨져 대상 행이 없어도 초록이 된다. `resolves.toBe(1)` 로 적는다.

제약을 고쳤으면 **그 제약을 지워 보고 테스트가 빨개지는지** 확인한다. 통과만 보고 믿으면 아무것도 검증하지 않는 테스트가 쌓인다.

## 33 표를 추가하고 `cleanDb` 에 넣지 않음

`fx_rate` 를 만들고 `tests/db/clean.ts` 에 지우는 줄을 넣지 않았다. 그 표를 쓰는 테스트가 **처음 한 번은 초록**이었고, 두 번째 실행에서 유니크 제약으로 터졌다. 터진 곳은 환율을 넣은 줄이지만 원인은 전혀 다른 곳이라 찾는 데 시간이 든다.

표를 늘릴 때 `cleanDb` 를 같이 고친다. 잊어도 `tests/arch/clean-db.test.ts` 가 스키마의 모든 표를 세어 알려 준다. 일부러 남기는 표는 그 테스트의 `KEEP` 에 **남기는 이유와 함께** 적는다.

아직 쓰는 모듈이 없는 표도 미리 비운다. 단계 5·6 에서 쓰기 시작할 때 같은 사고가 반복된다.

## 34 조회를 404 로 숨기고 쓰기는 403 으로 답함

비용은 조회 자체가 ADMIN 이라 USER 에게 `404` 를 준다. 그런데 등록 요청에 `403` 을 주면 **찔러 보기만 해도 비용 기능이 있다는 것이 드러나** 숨긴 뜻이 없어진다.

조회 권한이 없으면 쓰기도 404 다.

```ts
function requireManage(ctx: Ctx) {
  if (!canSeeCost(ctx)) throw new NotFound()
  if (!canManageCost(ctx)) throw new Forbidden()
}
```

둘째 줄은 지금 죽은 분기다 — 비용 조회와 비용 관리가 같은 역할이고, `respond.ts` 가 `Forbidden` 도 404 로 바꾼다. 뜻을 코드에 남겨 두되 **문서에 "403 을 준다" 고 적지 않는다.** 나가지 않는 상태 코드를 적으면 다음 사람이 그것을 검증하려다 시간을 버린다.

## 35 표를 늘리고 CHECK 를 한쪽만 봄

`contract_krw_no_fx` 는 "원화면 환율이 없어야 한다" 만 보고 **"외화면 환율이 있어야 한다" 를 보지 않았다.** 통화만 `USD` 로 바꾸는 요청이 환율 없이 통과했고, 그 계약의 월 환산은 2,700 달러를 2,700원으로 적었다.

짝이 있는 칸은 **양방향으로** 적는다.

```sql
-- 한쪽만 본다
CHECK (("currency" = 'KRW' AND "fx_rate" IS NULL) OR "currency" <> 'KRW')
-- 양쪽을 본다
CHECK (("currency" = 'KRW') = ("fx_rate" IS NULL))
```

service 에도 같은 검사를 둔다. 부분 갱신(`PATCH`)은 **보내지 않은 칸을 기존 값과 합쳐** 검사해야 한다 — 통화만 보낸 요청에서 환율을 보지 않으면 짝이 깨진 채 저장된다.

## 36 되돌릴 때 남긴 몫을 잔액에서 빼지 않음

월 환산을 다시 만들 때 결제가 붙은 달은 남긴다. 그런데 남긴 금액을 총액에서 빼지 않고 **기간 전체로 나눈 값을 나머지 달에** 넣으면, 남긴 몫만큼 합계가 계약 금액을 넘는다.

396만원 계약의 1월에 33만원이 붙은 채 금액을 120만원으로 고치면 합계가 **143만원**이 됐다 (10만 × 11 + 33만).

```ts
// 남긴 달을 빼고 잔액을 쪼갠다
const rest = BigInt(total) - keptSum
```

**합계를 보지 않는 테스트는 이것을 잡지 못한다.** 다른 테스트가 모두 합계를 보는데 정작 합계가 깨지는 경로에서만 `rows[0]` 과 `paymentId` 만 봤다. 금액을 다루는 테스트는 **마지막 줄에 합계 검증을 둔다.**

## 37 같은 모듈의 DELETE 가 서로 다른 약속을 가짐

`account` 모듈의 DELETE 세 개 중 **계정 해제만 본문에 `version` 을 요구한다.**

| 경로 | 본문 |
|---|---|
| `DELETE /api/account/software/[id]` | 없음 |
| `DELETE /api/account/plans/[id]` | 없음 |
| `DELETE /api/account/accounts/[id]` | **`{ version }` 필수** |

까닭은 있다 — 해제는 행을 지우지 않고 상태를 바꾸는 일이라 동시성 검사가 필요하고, 삭제는 행이 사라지므로 `version` 이 뜻이 없다. 그래도 화면 쪽에서 틀리기 쉽다. 실제로 단건 해제·일괄 해제·회수 대기 세 곳이 모두 본문 없이 보내 **400 "본문이 올바른 JSON 이 아닙니다"** 를 받았다.

화면이 DELETE 를 부르기 전에 그 api 파일을 열어 본문을 받는지 본다. 그리고 **버튼을 실제로 눌러 본다** — 목록이 그려지는 것만 보고 넘기면 지우는 길이 깨진 채 남는다.

## 38 등록할 길 없는 화면

목록·상세만 만들고 **등록·수정 경로를 빠뜨리는 일이 반복된다.** api 가 다 있어 `tsc` 도 테스트도 통과하고, 시드 스크립트로 넣은 데이터가 화면에 떠서 다 된 것처럼 보인다. 실제로는 시드 없이 아무것도 만들 수 없다.

화면을 닫기 전에 **빈 DB 에서 화면만으로 끝까지 가 본다.** 소프트웨어를 만들고 → 플랜을 붙이고 → 계정을 할당하고 → 계약을 걸어 비용이 올라오는지. 한 곳이라도 막히면 그 화면은 끝나지 않았다.

`screens.md` 가 화면 수를 27개로 묶어 두었으므로 **등록만을 위한 화면을 새로 만들지 않는다.** 목록·상세 안에서 접었다 펴는 폼으로 넣는다.

## 39 손으로 눌러 본 것은 저장소에 남지 않는다

4-D 에서 "브라우저 왕복 34건" 을 돌리고 커밋했다. 그 34건이 **계약을 고치는 길을 한 번도 밟지 않아**, 모든 계약이 수정 불가인 채로 들어갔다. 비용 막대가 300배 차이를 같은 높이로 그리던 것도 함께 통과했다.

`tsc`·층 검사·단위 92·DB 198·build 가 전부 초록이었다. **화면 코드 2,200줄에 자동 검사가 하나도 없었기 때문이다.**

화면을 만들면 `e2e/` 에 왕복을 남긴다. 전부가 아니라 **깨지면 쓸 수 없게 되는 길**만 고정한다.

- 만들고 **고치는** 왕복 (등록만 보면 수정 경로가 비어 있어도 초록이다)
- 권한이 없을 때의 응답
- 한 화면의 조작이 다른 화면의 숫자를 바꾸는지

`npm run test:e2e` 로 돌린다. 서버는 미리 띄워 둔다 — 여기서 빌드까지 하면 느려서 돌리지 않게 된다.

**로그인은 `auth.setup.ts` 에서 한 번만 한다.** 테스트마다 새로 로그인하면 앞 세션이 살아 있는 동안 다시 들어가지 못해 뒤쪽이 통째로 막힌다.

**상태를 바꾸는 테스트는 끝에서 되돌린다.** 좌석을 끄고 켜지 않으면 두 번째 실행에서 고를 행이 없어 조용히 건너뛴다.

## 40 id 가 둘인 dto

`TargetDto` 가 `id`(계약↔대상 조인 행)와 `targetId`(자산·소프트웨어)를 함께 담았다. 폼이 `t.id` 를 집어 `softwareIds` 로 되돌려 보냈고, **모든 계약의 수정이 409 로 막혔다.**

조인 행 id 는 화면이 쓸 일이 없다. **쓰지 않는 id 를 dto 에 두지 않는다.** 꼭 둬야 하면 `rowId` 처럼 이름으로 가른다.

목록 key 는 `${kind}-${targetId}` 처럼 **뜻이 있는 값을 조합해** 만든다. 조인 행 id 를 key 로 쓰려고 dto 에 남기면 그것이 다시 섞인다.

## 41 건너뛴 검사는 가드가 아니다

e2e 두 건이 전제가 없을 때 `test.skip()` 으로 빠지게 되어 있었다. 4-E 검증에서 DB 를 비운 뒤 돌리니 `5 passed 2 skipped` 가 나왔고, 줄 수만 보면 빨간 줄이 없어 그냥 넘어갈 상태였다. **빠진 둘이 4-D 치명 두 건을 잡으려고 만든 바로 그 둘이었다.**

조용한 건너뛰기는 "통과하지만 아무것도 증명하지 않는 검사"의 한 형태다. 33·39 와 같은 뿌리다.

- 전제가 필요하면 **테스트가 화면으로 만든다.** `ensurePeople` 은 고정 이메일로 찾고 없으면 등록하므로 몇 번을 돌려도 같다.
- 시드는 믿을 전제가 아니다. `prisma/seed.ts` 는 로그인 계정만 만들고 임직원·소프트웨어는 만들지 않는다.
- 그래도 비어 있으면 `expect(n).toBeGreaterThan(0)` 으로 **빨개진다.** 건너뛰지 않는다.
- 돌린 뒤 `passed` 숫자뿐 아니라 `skipped` 가 0 인지 본다.

## 42 `overflow-x: auto` 가 넓은 표를 가두지 못한다

계정 관리 화면이 390px 에서 **298px 옆으로 밀렸다.** 표는 `.table-scroll`(`overflow-x: auto`) 안에 제대로 들어 있었고, 그 컨테이너의 폭은 334px, 표의 `scrollWidth` 는 736px — 수치만 보면 가둬진 모습이다. 그런데 문서가 밀렸다.

`table-layout: fixed` 에 `min-width` 를 준 표는 넘치는 폭이 스크롤 컨테이너를 넘어 **문서 가로 스크롤로 전파된다.** `width: 100%` 나 `max-width: 100%` 를 더해도 그대로다. `contain: paint` 가 그 전파를 끊는다 — 스크롤 래퍼 전부에 걸어 두었다.

- 스크롤 래퍼를 새로 만들면 `app/globals.css` 의 그 묶음에 넣는다. `overflow-x: auto` 만 적으면 같은 일이 반복된다.
- 그 안에 `position: sticky`·`fixed` 를 두면 기준 박스가 래퍼로 바뀐다. 지금은 쓰는 곳이 없다.

**판정 방식도 틀려 있었다.** `document.documentElement.scrollWidth > innerWidth` 는 오탐한다 — 고친 뒤에도 그 값은 688 로 남지만 실제로는 밀리지 않는다. `window.scrollTo(9999, 0)` 후 `scrollX` 가 0 인지를 본다. 밀어 보는 것 말고는 믿을 수 없다.

**데이터가 없으면 드러나지 않는다.** 표가 비면 `min-width` 가 효력을 내지 못해 좁은 화면이 통과한다. 390px 검사는 `ensureSeatFixture` 로 행을 채운 뒤에 한다(함정 41).

## 43 가드가 생성된 클라이언트를 읽어 조용히 통과함

`cleanDb` 가드(함정 33)가 표 세 개를 더하고도 초록이었다. 가드가 `Prisma.dmmf` — **생성된 클라이언트** — 를 읽었고, `prisma generate` 가 아직 안 돌아 새 표가 거기에 없었다. 모델 29개만 보고 "다 지운다" 고 답한 것이다.

주석에는 "DB 에 붙지 않고 스키마 정의만 읽는다" 고 적혀 있었다. 생성물을 스키마 정의로 여긴 것이 틀렸다.

- 스키마를 세는 가드는 **`.prisma` 파일을 직접 읽는다.** 생성 상태와 무관해진다.
- 가드를 고친 뒤 `osEol` 한 줄을 빼고 돌려 빨개지는 것을 확인했다. 고치기만 하고 넘어가면 같은 구멍이 남는다.
- 더 넓은 교훈: **가드가 보는 것이 진짜 원본인지 본다.** 생성물·캐시·복사본을 보고 있으면 원본이 바뀌어도 모른다.

## 44 고정 날짜를 적은 테스트는 그날이 지나면 깨진다

알림 백오프 테스트가 `new Date('2026-11-06T00:00:00.000Z')` 를 기준 시각으로 넘겼다. 2026-11-06 00:00 UTC 를 지나자 두 건이 빨개졌다.

`notify()` 는 `nextTryAt` 을 **현재 시각**으로 적는다. 고정 시각이 그보다 과거가 되면 `nextTryAt <= now` 조건에 걸리지 않아 행이 집히지 않는다. 실패가 아니라 **아무 일도 일어나지 않는 것**이라 "1분 뒤로 밀렸다" 가 "50초 전에 만들어졌다" 로 측정됐다.

- 기준 시각은 **만들어진 행에서 가져온다** — `(await findFirstOrThrow()).nextTryAt!`. 어느 날 돌려도 같다.
- 날짜를 글자로 적어야 할 때는 그 날짜가 지나도 뜻이 변하지 않는 자리에만 적는다(종료일 비교 등).
- 통과하던 검사가 코드 변경 없이 깨지면 **시계부터 본다.** 이 둘은 단계 5 작업 중에 드러났지만 원인은 4-E 에 있었다.

## 45 층 검사가 `prisma.남의표` 를 보지 않음

`eol`(층 2) 의 service 에 `prisma.asset.findMany()` 한 줄을 일부러 넣고 돌렸더니 **층 검사 12건이 전부 초록이었다.** import 검사는 `@/modules/lifecycle/service` 를 잡고 `CROSS_RELATION` 은 `include: { ... }` 를 잡는데, `prisma.<표>` 를 직접 쓰는 길은 아무도 보지 않았다.

절대 규칙 3 과 step-4.md 의 함정 7 에 "`reads` 로만 읽는다" 고 적어 두고도 가드가 없었다. **적어 둔 규칙은 가드가 아니다.**

- `tests/arch/layer.test.ts` 의 `TABLE_OWNER` 에 표의 주인을 적는다. 표를 더할 때 여기도 더한다.
- 예외는 `DIRECT_OK` 에 **이유를 적어** 넣는다. 왜 `reads.ts` 로 안 되는지 쓸 수 없으면 예외가 아니다.
- 가드를 넣자마자 실제 위반 한 건이 나왔다 — `lifecycle/service.ts` 가 `prisma.classification` 을 직접 읽었다. 층 방향(1 → 0)은 맞지만 창구를 거치지 않았다. `classification.reads.getClassCode` 를 열어 고쳤다.

## 46 손으로 적은 미래 날짜 마이그레이션이 뒤에 만든 것을 깨뜨림

룰북 02-data 56번이 경고한 일이 그대로 일어났다. 4-E 에서 `20261106000000_notification_body` 를 손으로 만들었는데 그때 실제 시각은 `2026-11-05T22:5x` 였다 — **미래 시각**이다. 단계 5-A 에서 `migrate dev` 가 `20261105235524_eol_tables` 를 만들자 그것이 **앞에 끼어들었다.**

그 자체로도 깨졌지만, 더 나쁜 것이 함께 들어왔다. `notification_body` 가 `timestamptz` 로 칸을 만들었고 스키마에는 `@db.Timestamptz` 가 없어, Prisma 가 그 차이를 드리프트로 보고 `eol_tables` 안에 **되돌리는 ALTER 세 줄**을 끼워 넣었다.

```sql
ALTER TABLE "notification_log" ALTER COLUMN "next_try_at" SET DATA TYPE TIMESTAMP(3);
```

빈 DB 에서는 이 ALTER 가 **아직 만들어지지 않은 칸**을 건드려 `42703` 으로 멈춘다. 운영에 배포되었다면 시간대 정보가 있는 칸이 조용히 시간대 없는 칸으로 바뀌었을 것이다.

- 폴더 이름은 `date -u` 로 확인한 시각보다 **과거**를 쓴다. 예외가 없다.
- 손으로 쓰는 SQL 도 **룰북의 타입 규정을 따른다** — 시각은 `DateTime`(`timestamp`), 날짜는 `@db.Date`. 스키마에 적지 않은 타입을 SQL 에만 쓰면 다음 `migrate dev` 가 되돌린다.
- `migrate dev` 가 만든 마이그레이션에 **내가 바꾸지 않은 표의 ALTER 가 섞여 있으면** 그것이 드리프트 신호다. 그대로 커밋하지 않고 왜 생겼는지 먼저 본다.
- 고친 뒤 `migrate reset` 으로 **빈 DB 에 처음부터 깔아** 16건이 순서대로 들어가는 것과 `migrate status` 가 드리프트 없음을 말하는 것을 확인했다.

**단계 6 에서 같은 일이 또 나왔다.** 단계 4 의 `contract_archive`·`contract_fx` 도 `TIMESTAMPTZ` 였는데 5-A 에서는 `notification_log` 만 고쳤다. `migrate status` 는 칸 타입 차이를 말하지 않는다 — `migrate dev` 가 다음 마이그레이션에 ALTER 를 끼워 넣을 때에야 드러난다. 정정은 `20261107052900_timestamp_drift_fix` 로 따로 두었고, **`USING ... AT TIME ZONE 'UTC'` 를 명시했다** — 생략하면 세션 TimeZone 으로 바뀌어 서울 시간대 DB 에서 값이 9시간 밀린다(직접 돌려 확인함). 이제 `tests/arch/migration.test.ts` 가 막는다.

## 47 로그인 성공을 레이아웃으로 판정함

e2e 의 `login()` 이 `aside nav a` 가 그려지는 것을 로그인 성공으로 보았다. 그런데 **레이아웃이 메뉴를 그리므로 비밀번호 변경 화면에도 메뉴가 14개 보인다.** 그래서 setup 은 초록인데 저장된 세션으로는 어느 경로를 열어도 `/ko/password` 로 되돌려졌고, 뒤 테스트 6건이 데이터와 무관한 이유로 깨졌다.

- 로그인 성공은 **`/password` 가 아닌 곳에 도달한 것**으로 판정한다. `waitForURL((u) => !u.pathname.includes('/password'))`.
- 어떤 화면에나 있는 요소를 성공 조건으로 쓰지 않는다. 그 화면에만 있는 것을 본다.

같은 자리에서 **제품 결함 둘**이 함께 드러났다.

**비밀번호 변경이 두 요청으로 쪼개져 있었다.** `authClient.changePassword` 로 바꾸고, 그 뒤 `fetch('/api/me/password-changed')` 로 강제 플래그를 끈다. 두 번째 응답을 확인하지 않아, 그것이 실패하거나 중간에 창이 닫히면 **비밀번호는 바뀌었는데 변경 화면에 남는다.** 응답을 확인하고 실패하면 "마무리하고 들어가기" 버튼으로 그 단계만 다시 하게 고쳤다 — 비밀번호를 또 바꾸게 하지 않는다.

**비밀번호가 코드에 두 곳에 적혀 있었다.** 시드와 e2e 가 서로 다른 값을 기본값으로 들고 있어, DB 를 비우고 시드를 다시 넣은 순간 어긋났다. 둘 다 `.env` 한 곳에서 읽고 **없으면 멈추게** 했다. 기본값을 두면 그 값이 저장소에 남고 운영까지 따라간다.

## 48 메뉴가 원칙과 다르게 늘어남

`screens.md` 는 "한 화면에서 할 수 있는 일을 여러 화면으로 쪼개지 않는다 — 구 시스템 53개를 27개로 줄인 이유" 를 적어 두었다. 그런데 **메뉴는 그 원칙을 따르지 않아 업무 메뉴가 9개까지 늘었다.** 모듈이 화면을 만들 때마다 `navs` 에 한 줄씩 더했고, 그것을 검토하는 자리가 없었다.

함께 드러난 것이 둘 더 있었다.

- **`order` 번호대 규정이 설계에 없었다.** 모듈마다 적당히 골라 `14` 가 둘 겹쳤고, 겹친 둘은 모듈 등록 순서로 갈려 **초록인 채 지나갔다** — `modules/index.ts` 한 줄만 옮겨도 메뉴 순서가 바뀌는 상태였다.
- **분류가 섞였다.** 하드웨어 관심사인 "지원 종료" 가 "소프트웨어" 와 "계정" 사이에 끼었다. 번호에 뜻이 없으니 어디 넣어도 틀린 줄 몰랐다.

고친 방식은 룰북 04-ui 의 "메뉴 번호대" 와 "메뉴를 늘리는 대신 탭으로 묶는다" 가 정본이다. 요점만 남긴다.

- 번호대가 뜻을 갖는다 — 10 하드웨어 · 20 소프트웨어 · 30 비용 · 40 사람 · 80~99 설정.
- `NavItem.group` 으로 묶으면 사이드바에 올라가지 않고 그 화면의 탭이 된다. **URL 은 그대로 둔다** — 북마크·공유·알림 본문의 링크가 살아 있어야 한다.
- `tests/arch` 가 **order 중복**과 **없는 묶음을 가리키는 group** 을 막는다. 둘 다 일부러 깨뜨려 빨개지는 것을 확인했다.
- e2e 는 사이드바뿐 아니라 **탭도 돈다.** 메뉴에서 빼면 탭이 유일한 진입점이 되므로, 사이드바만 돌면 그 화면이 검사에서 빠진다.

**탭이 층 규칙을 피하는 길이기도 하다.** 자산 화면에 "지원 종료 n건" 배지를 두려면 `lifecycle`(층 1)이 `eol`(층 2)의 집계를 읽어야 해서 규칙 3 에 걸린다. 탭 바는 core 가 그리고 `tabsOf()` 가 core 에서 모든 `navs` 를 모으므로, 화면은 자기 경로만 알고 상대 모듈을 모른다.

**비용과 계약은 어느 화면 하위로도 넣지 않았다.** `contract_target` 이 자산과 소프트웨어를 모두 덮으므로(02-data-model), 소프트웨어 화면 안에 넣으면 자산 계약을 볼 자리가 사라진다. 메뉴를 줄이는 것이 목적이어도 **덮는 범위가 넓은 것을 좁은 것 아래 두지 않는다.**

## 49 시드가 만들 수 있지만 로그인할 수 없는 계정

검증 환경에 `SEED_ADMIN_PASSWORD=1234` 를 넣었더니 **계정은 만들어졌는데 로그인이 "틀렸다" 로 막혔다.** 비밀번호는 맞았다.

`prisma/seed.ts` 는 `minPasswordLength: 4` 인 별도 better-auth 인스턴스를 쓴다 — 주석에 "운영 정책(12자)을 시드에서 우회하기 위해" 라고 적혀 있었다. 그런데 **로그인은 `lib/auth.ts` 의 운영 인스턴스를 타고 거기 `minPasswordLength` 가 12 다.** 짧은 비밀번호는 길이 검증에서 먼저 걸려 해시를 맞춰 볼 기회조차 없다.

즉 그 우회는 **애초에 동작하지 않는다.** 짧게 시드하면 아무도 들어갈 수 없는 계정이 생긴다.

- 시드가 길이를 먼저 본다. 12자 미만이면 계정을 만들기 전에 멈추고 이유를 말한다.
- 별도 인스턴스는 **해시 함수를 운영과 맞추기 위한 것**이고, 길이 우회로 쓰지 않는다.
- 로컬에서는 `.env` 값이 길어 드러나지 않았다. **같은 코드가 환경에 따라 다르게 보이는 결함**은 값이 바뀌는 자리에서만 나온다 — 검증 환경에 다른 값을 넣어 보는 것이 그래서 필요하다.

더 넓게: **두 곳이 같은 규칙을 각자 들고 있으면 어긋난다.** 여기서는 "비밀번호 최소 길이" 가 `lib/auth.ts` 와 `prisma/seed.ts` 에 따로 있었다. 시드가 `LOGIN_MIN_LENGTH` 로 그 값을 명시하고 비교하게 했지만, 근본적으로는 한 곳에서 읽어야 한다.

## 50 선언하지 않은 CSS 변수는 조용히 투명이 된다

`app/globals.css` 427~428 행이 `var(--bg)` 로 표 가장자리 흐림을 그리고 있었는데, **`--bg` 라는 토큰은 어디에도 선언되어 있지 않았다.** 그래서 그 그라데이션은 처음부터 투명이었고, 가로로 넓은 표의 가장자리 흐림이 한 번도 그려지지 않았다.

아무도 잡지 못한다. CSS 는 모르는 변수를 만나면 오류를 내지 않고 초기값으로 떨어진다. 빌드·린트·타입 검사·e2e 전부 통과한다. **화면이 "틀린" 것이 아니라 "없는" 것이라 눈으로도 안 보인다.**

- 쓰는 토큰이 전부 선언되어 있는지 `tests/arch/design.test.ts` 가 본다.
- `var(--x)` 를 적을 때 `:root` 를 열어 그 이름이 있는지 확인한다. 비슷한 이름(`--bg` vs `--paper`)이 있으면 더 위험하다.

## 51 참조한다고 적은 것과 실제 값이 달랐다

`docs/design-system.md` 가 "Wiz Technologies 의 화면 밀도와 정돈된 느낌을 참고했다" 로 시작하면서, 바로 아래 토큰은 **라이트 베이지**(`--paper: #f3eadb`)였다. 그리고 이미 만들어 둔 화면 시안(`docs/design/mockup/app.html`)은 **흰 배경 + 청록 강조 5단**이었다. 셋이 전부 달랐다.

`git log -S` 로 보니 Wiz 문장과 베이지 팔레트가 **같은 커밋에 함께 들어왔다.** 나중에 흐트러진 것이 아니라 처음부터 어긋나 있었다. 시안에서 넘어온 것은 좌석 막대 `--u0`~`--u4` 다섯 개와 `--r: 6px` 뿐이었다.

왜 반년을 갔나 — **`design-system.md` 는 검사가 없는 유일한 문서였다.** `tests/arch` 가 층·남의 표 직접 조회·메뉴 번호대를 막는 동안, 토큰과 방향 문장이 어긋나는 것은 아무도 막지 않았다. `01-overview.md` 가 구 시스템 실패 원인으로 적은 "규칙을 문서에만 적어둔 것" 과 같은 구조다.

- 참조 대상이 있으면 **값을 재서** 적는다. "참고했다" 는 문장은 근거가 아니다.
- 시안이 있으면 시안이 정본이다. 시안을 두고 새로 칠하지 않는다.
- 문서의 토큰 목록과 CSS 의 토큰 선언이 같은지 가드가 본다 (`tests/arch/design.test.ts`).
- 시안을 그대로 베끼기 전에 **대비를 계산한다.** 이 시안은 라이트에서 WCAG 4건이 미달이었다.

## 52 공유할 자리가 없어 모듈마다 각자 만듦

라벨·금액 포맷터·service 동작 이름이 모듈마다 복제되어 어긋났다(리뷰 01 R-5 · R-6). 같은 라벨 열쇠 32개를 모듈이 각자 적었고 13개는 한국어가 달랐다 — 같은 자산 사람을 한 화면은 "사용자", 다른 화면은 "보유자" 로 불렀다. 금액 포맷터는 일곱 파일이 각자 만들어 같은 외화 계약 금액이 목록에서는 `1,234.56`, 상세에서는 `1,234` 로 나갔다. 튀는 이름(`remove*`·`set*`)은 전부 가장 늦게 만든 자리였다.

용어를 한 번 맞추는 것은 증상 처리다. 원인은 공유 창구가 없는 것이다.

- 여러 모듈이 쓰는 라벨은 `core/locales/ko.ts` 의 `common`, 금액·환율 표기는 `core/domain/money-view.ts`, 동작 이름은 03-service 의 접두어 표가 정본이다.
- `tests/arch/shared.test.ts` 가 두 모듈의 같은 열쇠·`common` 재정의·화면의 `toLocaleString` 을, `service.test.ts` 가 표에 없는 접두어를 막는다. 가드를 세우자 리뷰 표에 없던 포맷터 복제 두 곳이 더 나왔다.
- 같은 열쇠가 **뜻이 다르면** `common` 으로 올리지 않는다. 열쇠를 뜻이 드러나게 바꾼다(`colOpStatus`·`colContract`).
- 공유 라벨을 바꾸면 **같은 화면의 비슷한 라벨도 함께 본다.** `colHolder` 만 "사용자" 로 올리자 자산 목록의 필터가 "보유자" 로 남아 한 화면에서 둘이 갈렸다.

## 53 라이브러리가 출처 IP 를 다른 헤더에서 읽음

절대 규칙 8 은 "nginx 가 덮어쓴 `X-Real-IP` 만 읽는다" 이고 `proxy.ts` 는 그렇게 했다. 그런데 Better Auth 는 **기본값으로 `X-Forwarded-For` 를 읽는다**(`@better-auth/core` 의 `DEFAULT_IP_HEADERS`). 로그인 속도 제한의 열쇠와 세션에 적히는 IP 가 그 값이었다 — 헤더 한 줄을 바꿔 보내면 속도 제한을 매번 새 버킷으로 피할 수 있었다. 우리 코드가 아니라 라이브러리 기본값이라 규칙을 지킨 파일만 보면 보이지 않았다(단계 6 에서 발견).

- 출처 IP 를 읽는 곳은 `core/http/client-ip.ts` 하나다. 다른 파일이 `x-real-ip`·`x-forwarded-for` 를 직접 읽지 않는다.
- IP 를 스스로 읽는 라이브러리는 **설정으로 같은 헤더에 묶는다.** Better Auth 는 `advanced.ipAddress.ipAddressHeaders: ['x-real-ip']`.
- `tests/arch/ip.test.ts` 가 두 가지를 막는다 — 헤더를 직접 읽는 파일, `lib/auth.ts` 에 그 설정이 빠진 것.

## 54 라이브러리 제한이 먼저 걸려 우리 차단이 죽은 코드가 됨

설계는 "로그인 1초 5회 초과 → IP 자동 차단" 이다. 처음에는 로그인 훅에서 접속 기록을 세어 판정하게 짰다. 그런데 Better Auth 는 로그인 경로에 **기본 제한(10초 3회)** 을 걸고, 넘은 요청은 429 로 돌려보내며 **훅을 부르지 않는다**(`rate-limiter` 의 `getDefaultSpecialRules`). 훅에서 세면 같은 IP 의 시도가 1초에 3건을 넘을 수 없으므로 차단은 영영 걸리지 않는다 — 테스트는 판정 함수를 직접 부르면 초록이다.

- 횟수는 라이브러리보다 **앞에서** 센다. 그래서 proxy 가 메모리로 센다(`core/app/access/burst.ts`).
- 라이브러리가 요청을 자르는 자리가 있으면, 우리 판정이 그 뒤에 있는지 앞에 있는지 먼저 본다.
- 확인은 판정 함수가 아니라 **실제 요청 경로로** 한다 — e2e 가 같은 IP 로 로그인을 몰아 보내 403 을 본다.

R-9 에서 값을 확정하며 같은 뿌리가 하나 더 나왔다 — 최상위 `rateLimit { window: 10, max: 20 }` 만 두면 로그인 경로는 라이브러리의 **경로 기본값**(10초 3회)을 따르고 20 은 그 경로에 닿지 않는다. 코드만 읽으면 "로그인 10초 20회" 로 보였다. 이제 `customRules` 로 경로마다 명시하고 `tests/arch/rate-limit.test.ts` 가 03-flows 의 표와 맞춰 본다.

## 55 가드 범위 밖 파일에 쓰기를 둠

CSV 원본 정리를 처음에 `modules/integrity/jobs.ts` 로 따로 두었다. "업무 변경이 아니라 정책에 따른 정리라 이력을 남기지 않는다" 는 주석과 함께. 층 가드가 "화면과 api 는 Prisma 를 직접 쓰지 않는다" 로 막았는데, 막지 않았어도 문제였다 — **규칙 6 가드는 `service.ts` 만 본다.** `jobs.ts` 의 쓰기는 트랜잭션도 이력도 검사받지 않고, 원본에는 보유자 이메일이 들어 있어 지운 기록이 없으면 파기를 증명하지 못한다.

- 일일 작업도 쓰기를 하면 `service.ts` 에 `run` 접두어로 둔다(inventory-audit 의 `runAuditEscalation` 과 같다). 슬롯은 `import('./service')` 로 부른다.
- 사람이 누르지 않은 변경은 `writeSystemChangeLog` 로 남긴다. 가드가 이것도 이력으로 센다.
- 가드에 걸렸을 때 **가드가 보지 않는 자리로 옮기는 것은 고친 것이 아니다.** 가드가 왜 그 자리를 보는지부터 본다.
- e2e 선택자는 화면 구역으로 좁힌다. `.band--info` 가 IP 제한 안내 띠와 가져오기의 "가져오지 않는 칸" 띠 둘을 잡아 strict 모드에서 깨졌다 — `.import .band--info`.

## 56 가드가 판정 못 한 입력을 그냥 넘김 — 침묵이 통과처럼 보임

`tests/arch/day.test.ts` 는 `dayOf(x.칸이름)` 꼴만 칸 종류로 판정한다. 그 모양이 아니면 `continue` 한다. 그래서 `dayOf(row.fetchedAt)` 은 빨개지지만, **구조분해 한 줄을 거친 `const { fetchedAt } = row; dayOf(fetchedAt)` 은 초록이다.** 같은 결함인데 가드가 아무 말도 하지 않는다(리뷰 01 R-10, 실측 2026-11-09).

가드가 내놓는 답은 셋이다 — **위반이다 / 위반이 아니다 / 판정할 수 없다.** 셋째를 `continue` 로 처리하면 둘째와 구분되지 않는다. 읽는 사람도, 다음에 코드를 쓰는 사람도 "검사받았고 통과했다" 로 읽는다.

- 판정할 수 없는 입력은 **세어서 빨갛게 만든다.** 지금 정상인 것은 자리를 이름으로 적어 예외 목록에 둔다. 그래야 새로 들어온 모양이 목록에 없어 걸린다.
- 이미 그렇게 하는 가드를 본보기로 삼는다 — `layer.test.ts` 의 "모든 모듈이 slot.ts 에 층을 적어 두고" 검사가 바로 이 침묵을 막으려고 따로 있는 것이다.
- 예외 목록은 **왜 예외인지**를 한 줄씩 들고 있어야 한다. 이유 없는 예외는 다음 사람이 늘린다.
- 결함은 모양을 바꿔 가며 되돌아온다. `toISOString().slice(0,10)`(R-6) → `dayOf(시각 칸)`(R-8) → 구조분해(R-10) 셋이 전부 같은 결함이었다. **모양 하나를 막을 때마다 "이 모양이 아니면 어떻게 되나" 를 같이 묻는다.**

## 57 정책을 부르는 것과 막는 것은 다름

절대 규칙 7 가드(`tests/arch/authz.test.ts`)를 처음에는 "`[id]` 경로의 service 함수가 `policy.ts` 의 함수를 부르는가" 로 세웠다. `getAsset` 에서 막는 줄(`requireRead`)을 지워 봤는데 **초록이었다** — 같은 함수에 `canSeeFullAssetHistory(ctx) ? 50 : 5` 가 남아 있었다. 보여 줄 양을 고르는 정책 호출도 정책 호출이다.

- 가드는 **막는 모양**을 본다 — `!정책(...)` 이 있고 그 줄이나 다음 줄에서 던진다. 조각(`requireRead`)을 거쳐도 된다.
- 내려받기는 한 걸음 더 — 객체를 넘기고, 파일을 읽기(`.get(`) **전에** 묻는다. 묻는 줄이 파일 뒤로 가면 결과가 같아 보여도 파일이 먼저 나간다.
- 가드를 세우면 지우기만 해 보지 말고 **남은 비슷한 것이 가드를 속이는지** 본다. 지운 자리 옆에 같은 이름 모양의 다른 호출이 있으면 가드는 그것을 센다.

## 58 정해지지 않은 순서·환경에 기대는 테스트

두 가지가 단계 8 에서 나왔다.

**같은 시각의 두 이벤트.** `asset_event.occurredAt` 은 트랜잭션 시작 시각이라 한 트랜잭션의 이벤트는 시각이 같다. 말일 시점을 되살리며 `seq` 로 순서를 정했는데, `seq` 정렬을 빼도 테스트가 **초록이었다** — 넣은 순서가 우연히 맞았다. 순서가 정해지지 않은 것은 한 방향으로 넣어서는 잡히지 않는다. **넣은 순서가 `seq` 와 같은 자산과 반대인 자산을 함께** 두자 `seq` 를 빼면 매번 빨개졌다.

**컨테이너 로캘.** e2e 에서 첨부를 내려받은 이름이 `download` 였다. 응답 머리(`filename*=UTF-8''…`)는 맞았다 — 로캘이 `C` 인 컨테이너에서는 Chrome 이 ASCII 가 아닌 파일 이름을 버린다. `LANG=C.UTF-8` 로 띄우자 한글 이름이 그대로 나왔다. `playwright.config.ts` 가 브라우저만 UTF-8 로캘로 띄운다.

- 머리를 고치기 전에 **같은 머리를 작은 서버로 따로 내려받아** 원인이 코드인지 환경인지 가른다.
- 사용자의 브라우저는 UTF-8 로캘이다. 테스트가 사용자와 다른 환경에서 실패하면 환경을 사용자 쪽으로 맞춘다 — 코드를 ASCII 이름으로 바꾸지 않는다.
