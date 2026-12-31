# 07 자주 하는 실수 — service · api · 데이터

> v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `07-pitfalls.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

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

`tests/arch/service.test.ts` 가 차단한다 — 쓰기가 트랜잭션 밖이거나 같은 경계에 이력이 없으면 실패한다. 가드가 없는 동안 가장 늦게 만든 `eol` 이 세 곳을 누락했다(리뷰 01 R-1·R-3).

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

## 13 설계에 없는 테이블을 만듦

필요해 보여도 먼저 질문한다. 테이블이 늘면 마이그레이션·백업·증적 범위가 함께 늘어난다.

## 14 모듈 파일을 빠뜨림

`reads.ts` 나 `tests/` 가 비어 있다고 건너뛰지 않는다. 빈 파일을 두고 주석으로 이유를 기재한다.

## 19 Prisma 7 에서 마이그레이션 폴더를 못 찾음

스키마를 `prisma/schema/` 폴더로 두면 7 은 마이그레이션도 그 폴더 밑에서 찾는다. `prisma.config.ts` 에 `migrations.path` 를 기재하지 않으면 `migrate deploy` 가 **오류 없이** "No migration found" 로 넘어간다. 테이블이 하나도 없는데 성공처럼 보이는 것이 가장 위험하다.

## 20 마이그레이션 폴더를 미래 날짜로 만듦

적용 순서는 폴더 이름의 사전순이다. 수동으로 `20261105000000_init` 을 만들어 두고 11월 4일에 `migrate dev` 를 실행하면 `20261104xxxxxx_...` 가 **init 보다 앞에** 놓인다. 이미 실행 중인 DB 는 정상이지만(적용 기록은 따로 남는다) **빈 DB 에 배포하면 테이블이 없는 상태에서 다음 마이그레이션이 실행되어 깨진다.** 단계 2 에서 실제로 `relation "asset" does not exist` 로 드러났다.

수정할 때는 폴더 이름을 변경하고 `_prisma_migrations` 의 `migration_name` 도 함께 변경한다. 한쪽만 변경하면 Prisma 가 적용 안 된 마이그레이션으로 본다.

## 21 입력 형식 오류를 Conflict 로 던짐

코드 형식·키 형식·허용되지 않은 타입은 **입력 오류**이므로 400 이다. `Conflict` 로 던지면 409 가 나가고, 낙관적 잠금 충돌(진짜 409)과 구분되지 않는다. 형식은 api 의 zod 로 차단하고, service 는 2차 방어로 `Invalid` 를 던진다.

## 22 dto 에 version 을 넣지 않아 수정이 불가능해짐

낙관적 잠금을 쓰는 테이블은 수정 요청에 `version` 을 받아야 한다. 그런데 화면은 dto 에 기재된 필드만 받으므로(절대 규칙 2) **dto 에 `version` 이 없으면 화면이 수정 요청을 만들 수 없다.** 두 번째 저장이 영구히 409 가 된다. 사람이 수정하는 테이블의 dto 에는 `version` 을 넣는다.

## 24 `upsert` 의 `update` 를 비워 두고 카운터를 올림

```ts
// 틀렸다 — 두 요청이 같은 번호를 받는다
const row = await tx.appSetting.upsert({ where: { id: 1 }, create: {...}, update: {} })
await tx.appSetting.update({ where: { id: 1 }, data: { assetNoSeq: row.assetNoSeq + 1 } })
```

`update: {}` 는 아무것도 변경하지 않으므로 **행 잠금을 획득하지 않는다.** 둘이 같은 값을 읽고 같은 번호를 쓴다. 증분 갱신을 한 문장으로 보내고 그 **반환값**을 쓴다.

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

1회차에 앞 100건을 변경하면 2회차도 **같은 100건을 읽고** 전부 필터링하 0건이 되어 멈춘다. 나눠 읽는 일괄 작업은 **"아직 처리되지 않은 것" 을 질의 조건에 넣는다.** 그래야 묶음을 처리할수록 대상이 줄어드는 것이 보장된다. 재실행도 같은 조건으로 이어진다.

## 26 "오늘" 을 UTC 로 셈

`new Date().getUTCFullYear()`·`getUTCMonth()` 로 날짜를 집계하면 한국에서 **오전 9시 이전에 하루가 불일치한다.** 1월 1일 오전에 등록한 자산에 작년 연도가 지정되고, 월말 오전에 "이번 달 만료" 가 다음 달을 집는다. 시각 규정은 `docs/design/05-operations.md`, 구현은 `core/domain/day.ts` 한 곳이다.

`new Date().toISOString().slice(0, 10)` 도 같은 함정이다 — UTC 날짜를 자른다. 변경 이력 내보내기 파일명이 한국 시각 00~09시에 전날 날짜로 나갔고, 수집 실패 알림의 하루 1통 키가 한국 하루와 9시간 불일치해 있었다(리뷰 01 R-6 나). `tests/arch/day.test.ts` 가 `day.ts` 밖의 자르기를 차단한다. "오늘" 은 `kstToday()`, 저장된 날짜 칸은 `dayOf()` 다.

**맞는 헬퍼를 틀린 칸에 써도 같은 결함이다.** 자르는 모양을 막자 결함은 `dayOf(r.fetchedAt)` 로 옮겨갔다 — `fetchedAt` 은 시각 칸이라 UTC 날짜가 나왔고, db 테스트는 한국 00~09시에만 실패해 나머지 15시간 동안 아무도 몰랐다(리뷰 01 R-8). 시각 칸을 날짜로 보여줄 때는 `kstDayOf()` 다. 같은 가드가 `.prisma` 를 읽어 `dayOf` 의 인자가 `@db.Date` 칸인지 확인한다. 시각에 따라 결과가 달라지는 테스트는 **입력 시각을 고정해** 언제 실행해도 같은 것을 보게 한다.

## 27 화면이 걸러낸 것을 service 가 다시 보지 않음

목록에서 퇴사자를 제외하고 버튼을 숨기는 것은 **편의**다. api 를 직접 호출하면 그대로 통과한다. 조회·수정·첨부 다운로드·내보내기 네 지점의 인가(절대 규칙 7)와 별도로, **상태에 따라 차단해야 하는 일은 service 가 저장 직전에 다시 본다.** 퇴사자 할당, 폐기 자산 수정, 사고 자산 할당이 모두 여기 해당한다.

## 30 relation 이 있으니 `include` 로 읽어도 된다고 생각함

Prisma 는 관계의 **양쪽 필드를 모두 요구한다.** `contract_target.asset_id` 에 외래 키를 설정하면 `Asset.contractTargets` 가 함께 생긴다. 외래키를 지키면서 역관계만 제외할 수는 없다.

그래서 **스키마에는 낮은 층이 높은 층 테이블을 읽을 수 있는 경로가 존재한다.** `lifecycle`(1)이 `prisma.asset.findMany({ include: { contractTargets: true } })` 한 줄로 `cost`(2)의 테이블을 읽는다. import 가 없으므로 층 검사의 import 규칙에 검출되지 않는다 — `include` 는 문자열이 아니라 객체 키다.

`tests/arch/layer.test.ts` 가 이것을 따로 검사한다. 같은 층과 더 높은 층의 relation 필드를 `include`·`select` 키로 쓰면 실패한다. 낮은 층을 조인해 읽는 것(자산 목록이 보유자 이름을 함께 읽는 것)은 성능 때문에 허용한다.

## 31 층 번호를 여러 곳에 복사함

층을 재배치할 때 `CLAUDE.md`·`04-architecture.md`·`roadmap.md` 를 수정하고 `tests/arch/layer.test.ts` 의 표를 누락했다. 그 결과 **설계가 하라고 적은 호출을 층 검사가 거부하는** 상태가 됐다. 아직 그 모듈 폴더가 없어 테스트는 통과했고, 다음 단계에서야 드러날 결함이었다.

지금은 층의 정본이 `CLAUDE.md` 의 "모듈 층" 목록 하나다. 테스트가 그 목록을 읽고, 각 모듈 `slot.ts` 의 `layer` 가 목록과 같은지도 함께 본다. **잘못된 가드는 없는 가드보다 나쁘다** — 없으면 사람이 조심하지만, 틀린 가드는 사람을 틀린 방향으로 떠민다.

## 34 조회를 404 로 숨기고 쓰기는 403 으로 답함

비용은 조회 자체가 ADMIN 이라 USER 에게 `404` 를 준다. 그런데 등록 요청에 `403` 을 주면 **찔러 보기만 해도 비용 기능이 있다는 것이 드러나** 숨긴 뜻이 없어진다.

조회 권한이 없으면 쓰기도 404 다.

```ts
function requireManage(ctx: Ctx) {
  if (!canSeeCost(ctx)) throw new NotFound()
  if (!canManageCost(ctx)) throw new Forbidden()
}
```

둘째 줄은 지금 죽은 분기다 — 비용 조회와 비용 관리가 같은 역할이고, `respond.ts` 가 `Forbidden` 도 404 로 변경한다. 뜻을 코드에 남겨 두되 **문서에 "403 을 준다" 고 기재하지 않는다.** 나가지 않는 상태 코드를 기재하면 다음 사람이 그것을 검증하려다 시간을 버린다.

## 35 표를 늘리고 CHECK 를 한쪽만 봄

`contract_krw_no_fx` 는 "원화면 환율이 없어야 한다" 만 보고 **"외화면 환율이 있어야 한다" 를 보지 않았다.** 통화만 `USD` 로 변경하는 요청이 환율 없이 통과했고, 그 계약의 월 환산은 2,700 달러를 2,700원으로 기재했다.

짝이 있는 칸은 **양방향으로** 기재한다.

```sql
-- 한쪽만 본다
CHECK (("currency" = 'KRW' AND "fx_rate" IS NULL) OR "currency" <> 'KRW')
-- 양쪽을 본다
CHECK (("currency" = 'KRW') = ("fx_rate" IS NULL))
```

service 에도 같은 검사를 둔다. 부분 갱신(`PATCH`)은 **보내지 않은 칸을 기존 값과 합쳐** 검사해야 한다 — 통화만 보낸 요청에서 환율을 보지 않으면 짝이 깨진 채 저장된다.

## 36 되돌릴 때 남긴 몫을 잔액에서 빼지 않음

월 환산을 다시 만들 때 결제가 연결된 달은 유지한다. 그런데 남긴 금액을 총액에서 제외하지 않고 **기간 전체로 나눈 값을 나머지 달에** 넣으면, 남긴 금액만큼 합계가 계약 금액을 넘는다.

396만원 계약의 1월에 33만원이 연결된 채 금액을 120만원으로 수정하면 합계가 **143만원**이 됐다 (10만 × 11 + 33만).

```ts
// 남긴 달을 빼고 잔액을 쪼갠다
const rest = BigInt(total) - keptSum
```

**합계를 보지 않는 테스트는 이것을 잡지 못한다.** 다른 테스트가 모두 합계를 보는데 정작 합계가 틀리는 경로에서만 `rows[0]` 과 `paymentId` 만 봤다. 금액을 다루는 테스트는 **마지막 줄에 합계 검증을 둔다.**

## 37 같은 모듈의 DELETE 가 서로 다른 약속을 가짐

`account` 모듈의 DELETE 세 개 중 **계정 해제만 본문에 `version` 을 요구한다.**

| 경로 | 본문 |
|---|---|
| `DELETE /api/account/software/[id]` | 없음 |
| `DELETE /api/account/plans/[id]` | 없음 |
| `DELETE /api/account/accounts/[id]` | **`{ version }` 필수** |

이유는 있다 — 해제는 행을 삭제하지 않고 상태를 변경하는 일이라 동시성 검사가 필요하고, 삭제는 행이 사라지므로 `version` 이 뜻이 없다. 그래도 화면 쪽에서 틀리기 쉽다. 실제로 단건 해제·일괄 해제·회수 대기 세 곳이 모두 본문 없이 보내 **400 "본문이 올바른 JSON 이 아닙니다"** 를 받았다.

화면이 DELETE 를 호출하기 전에 그 api 파일을 열어 본문을 받는지 확인한다. 그리고 **버튼을 실제로 클릭해 본다** — 목록이 표시되는 것만 확인하면 삭제 경로의 결함이 남는다.

## 40 id 가 둘인 dto

`TargetDto` 가 `id`(계약↔대상 조인 행)와 `targetId`(자산·소프트웨어)를 함께 담았다. 폼이 `t.id` 를 집어 `softwareIds` 로 되돌려 보냈고, **모든 계약의 수정이 409 로 차단됐다.**

조인 행 id 는 화면이 쓸 일이 없다. **쓰지 않는 id 를 dto 에 두지 않는다.** 꼭 둬야 하면 `rowId` 처럼 이름으로 구분한다.

목록 key 는 `${kind}-${targetId}` 처럼 **뜻이 있는 값을 조합해** 만든다. 조인 행 id 를 key 로 쓰려고 dto 에 남기면 그것이 다시 섞인다.

## 53 라이브러리가 출처 IP 를 다른 헤더에서 읽음

절대 규칙 8 은 "nginx 가 덮어쓴 `X-Real-IP` 만 읽는다" 이고 `proxy.ts` 는 그렇게 했다. 그런데 Better Auth 는 **기본값으로 `X-Forwarded-For` 를 읽는다**(`@better-auth/core` 의 `DEFAULT_IP_HEADERS`). 로그인 속도 제한의 키와 세션에 기재되는 IP 가 그 값이었다 — 헤더 한 줄을 변경해 보내면 속도 제한을 매번 새 버킷으로 피할 수 있었다. 우리 코드가 아니라 라이브러리 기본값이라 규칙을 지킨 파일만 보면 보이지 않았다(단계 6 에서 발견).

- 출처 IP 를 읽는 곳은 `core/http/client-ip.ts` 하나다. 다른 파일이 `x-real-ip`·`x-forwarded-for` 를 직접 읽지 않는다.
- IP 를 스스로 읽는 라이브러리는 **설정으로 같은 헤더에 묶는다.** Better Auth 는 `advanced.ipAddress.ipAddressHeaders: ['x-real-ip']`.
- `tests/arch/ip.test.ts` 가 두 가지를 차단한다 — 헤더를 직접 읽는 파일, `lib/auth.ts` 에 그 설정이 누락된 것.

## 54 라이브러리 제한이 먼저 걸려 우리 차단이 죽은 코드가 됨

설계는 "로그인 1초 5회 초과 → IP 자동 차단" 이다. 처음에는 로그인 훅에서 로그인 이력을 집계해 판정하게 짰다. 그런데 Better Auth 는 로그인 경로에 **기본 제한(10초 3회)** 을 적용하고, 넘은 요청은 429 로 돌려보내며 **훅을 호출하지 않는다**(`rate-limiter` 의 `getDefaultSpecialRules`). 훅에서 집계하면 같은 IP 의 시도가 1초에 3건을 넘을 수 없으므로 차단은 발동하지 않는다 — 테스트는 판정 함수를 직접 호출하면 통과한다.

- 횟수는 라이브러리보다 **앞에서** 집계한다. 그래서 proxy 가 메모리로 집계한다(`core/app/access/burst.ts`).
- 라이브러리가 요청을 거부하는 지점이 있으면, 우리 판정이 그 뒤에 있는지 앞에 있는지 먼저 본다.
- 확인은 판정 함수가 아니라 **실제 요청 경로로** 한다 — e2e 가 같은 IP 로 로그인을 몰아 보내 403 을 본다.

R-9 에서 값을 확정하며 같은 뿌리가 하나 더 나왔다 — 최상위 `rateLimit { window: 10, max: 20 }` 만 두면 로그인 경로는 라이브러리의 **경로 기본값**(10초 3회)을 따르고 20 은 그 경로에 닿지 않는다. 코드만 읽으면 "로그인 10초 20회" 로 보였다. 이제 `customRules` 로 경로마다 명시하고 `tests/arch/rate-limit.test.ts` 가 03-flows 의 표와 대조한다.

## 57 정책을 부르는 것과 막는 것은 다름

절대 규칙 7 가드(`tests/arch/authz.test.ts`)를 처음에는 "`[id]` 경로의 service 함수가 `policy.ts` 의 함수를 부르는가" 로 세웠다. `getAsset` 에서 차단하는 줄(`requireRead`)을 삭제해 봤는데 **통과했다** — 같은 함수에 `canSeeFullAssetHistory(ctx) ? 50 : 5` 가 남아 있었다. 보여 줄 양을 선택하는 정책 호출도 정책 호출이다.

- 가드는 **차단하는 모양**을 본다 — `!정책(...)` 이 있고 그 줄이나 다음 줄에서 던진다. 조각(`requireRead`)을 거쳐도 된다.
- 다운로드는 추가 조건이 있다 — 객체를 전달하고, 파일을 읽기(`.get(`) **전에** 확인한다. 확인하는 줄이 파일 뒤로 가면 결과가 같아 보여도 파일이 먼저 나간다.
- 가드를 세우면 삭제만 해 보지 말고 **남은 비슷한 것이 가드를 우회하는지** 확인한다. 삭제한 위치 옆에 같은 이름 모양의 다른 호출이 있으면 가드는 그것을 이력으로 오인한다.

## 67 모듈을 만들고 `modules/index.ts` 에 넣지 않음 — 메뉴와 예약 작업이 오류 없이 사라짐

`modules/evidence/slot.ts` 는 단계 8 에서 메뉴 하나와 작업 셋(월간 내보내기·놓친 실행 보정·보관 정리)을 선언했다. `modules/index.ts` 의 `slots` 에는 넣지 않았다. **아무것도 실패하지 않았다** — 타입 검사도, 층 가드도, DB 테스트도, e2e 도 통과했다. e2e 는 `/ko/exports` 를 주소로 바로 열었고, DB 테스트는 `runMonthlyExport()` 를 직접 호출했다. 그 결과 월간 내보내기는 한 번도 예약된 적이 없고, 사이드바에 "내보내기" 가 없었다. step-9 는 이 셋을 넣어 "작업 아홉 개" 라고 기재했지만 `allJobs()` 가 반환하는 것은 여섯이었다(2026-11-12, R-14 를 만들다 `allJobs()` 를 출력해 보고 찾았다).

같은 뿌리가 R-14 다 — 05-operations 의 작업 표에는 있는데 코드에 없는 작업이 다섯이었다. **선언한 곳과 모으는 곳이 다르면, 누락된 것은 "없는 것" 으로만 나타난다.**

- 모듈을 만들면 `modules/index.ts` 에 넣는다. `tests/arch/jobs.test.ts` 가 `slot.ts` 를 둔 폴더와 `slots` 를 대조한다.
- 작업을 더하거나 제외하면 05-operations 의 표(이름·시각)와 함께 수정한다. 같은 가드가 양쪽에서 본다.
- **함수를 직접 호출하는 테스트는 등록을 증명하지 못한다.** 스케줄러가 호출하는 길(`allJobs()` 에서 이름으로 꺼내 `run()`)로 한 번은 실행한다 — `tests/app/jobs.db.test.ts`. 화면도 같다. 주소로 여는 e2e 는 메뉴가 있는지 확인하지 않는다 — `e2e/evidence.spec.ts` 는 이제 사이드바의 "내보내기" 를 클릭해 진입한다. evidence 를 `slots` 에서 제외하고 다시 빌드하니 그 테스트만 실패했다(메뉴를 찾지 못해 60초 뒤 실패).
- "N개" 라고 적을 때는 집계하는 명령을 실행해서 기재한다. 선언을 집계하지 말고 **모인 결과**를 집계한다.

## 70 이름 변경은 삭제와 같다 — 운영 뒤에는 두 번에 나눈다

`20261113095500_names_carry_meaning` 은 enum 값 셋과 칸 둘의 이름을 한 번에 변경했다. 05-operations 는 "컬럼을 지울 때 두 번에 나눈다", "구 이미지가 신 스키마에서 동작해야 한다" 고 기재해 두었는데, PR 은 "설계와 다른 점 — 없음" 으로 올라갔다(리뷰 13 R-19). **이름을 변경하는 것을 삭제하는 것으로 읽지 않았다.** 이전 이름이 사라지는 것은 같다 — 구 이미지는 `owner_id` 칸도 `CLOSED` 값도 찾지 못한다.

지금 실패하는 것은 없다. 운영 DB 가 없고, EC2 는 처음 올릴 때 마이그레이션 전부를 빈 DB 에 적용한다. 문제는 그 뒤다 — 예외라고 기재해 두지 않으면 이 마이그레이션이 본보기가 된다.

- 설계 문서의 제약을 볼 때 **그 문장의 낱말이 아니라 이유**을 본다. "지울 때" 의 이유는 "구 이미지가 돌아야 한다" 다. 이름 변경도 그 이유에 해당한다.
- **EC2 에 실제 데이터가 저장된 뒤에는 이름 변경도 두 번에 나눈다.** 1차에 새 이름을 더하고(구 이미지도 실행된다), 안정된 뒤 2차에 이전 이름을 삭제한다.
- 운영 전에 한 번에 변경한 마이그레이션은 셋이다(`plan_rename_and_guards` · `attachment_file_key` · `names_carry_meaning`). `tests/arch/migration.test.ts` 가 목록으로 묶는다. 넷째를 더하려면 운영 전인지 뒤인지를 답해야 한다.
- 검증 환경(Vercel)에서는 병합 뒤 새 배포로 변경될 때까지 이전 배포에서 오류가 발생한다. 빌드가 마이그레이션을 먼저 적용하기 때문이다.
- "설계와 다른 점 — 없음" 을 적기 전에 **변경한 영역의 설계 문서를 다시 읽는다.** 용어를 수정하는 PR 이었지만 마이그레이션이 포함되어 있었고, 마이그레이션의 제약은 05-operations 에 있었다.

## 74 라이브러리가 기본으로 여는 길 — 켜지 않은 가입이 열려 있었음

이메일 · 비밀번호 로그인을 켜면서(`emailAndPassword.enabled`) 가입 주소도 함께 열렸다. 설계는 "일반 임직원은 SSO 로 들어온다" 였고 가입 화면도 없어, 아무도 가입이 열려 있다고 생각하지 않았다. 2026-11-19 묶음 F 를 앞두고 로그인 계정이 어디서 생기는지 찾다가 발견했다 — 가입한 계정이 로그인해 임직원 이름 · 이메일과 자산 목록을 읽었다(03-decisions S-1).

- **라이브러리를 켤 때 그것이 여는 경로를 집계해 본다.** 화면이 없다고 경로가 없는 것이 아니다. 주소가 있으면 요청은 온다.
- 차단한 것은 설정 한 줄(`disableSignUp`)이지만, **실제 주소로 요청을 보내 거절되는지** 브라우저 테스트(`e2e/access.spec.ts`)가 본다. 설정 글자만 보는 검사는 라이브러리가 이름을 변경하면 통과한 채 뚫린다(71).

## 77 대상 수에 상한이 없는 반복 저장을 기본 제한 시간의 트랜잭션에 넣음

실사 회차 마감이 미확인 자산을 한 대씩 저장하고 이력을 추가했다. 자산 수십 대의 테스트는 통과했으나 2,000대에서는 Prisma 의 기본 제한 시간 5초를 초과해 전체가 취소되었다(2026-12-31, 리뷰 R-380, `docs/survey/scale-survey.md` 13절).

- **대상 수가 데이터 양에 따라 증가하면** `updateMany` · `createMany` 로 일괄 저장하고, `{ timeout: 120_000, maxWait: 10_000 }` 을 지정한다(CSV 가져오기와 같은 값).
- 반복 저장이 트랜잭션에서 호출하는 함수 안에 있으면 본문만으로는 발견하기 어렵다. 호출하는 함수까지 확인한다.
- 나누어 저장해도 되는 작업은 100건씩 처리하고 같은 조건으로 이어서 실행한다(25).
