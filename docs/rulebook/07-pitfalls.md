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
