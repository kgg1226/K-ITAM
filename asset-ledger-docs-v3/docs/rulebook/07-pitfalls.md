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
