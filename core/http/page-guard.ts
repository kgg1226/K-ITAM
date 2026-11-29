// 서버 컴포넌트가 service 를 부를 때 쓰는 가드.
//
// service 가 던지는 **도메인 `NotFound`** 는 Next 의 `notFound()` 와 다른 것이다.
// 서버 컴포넌트에서 잡지 않으면 그대로 500 이 되고, 화면이 "여기 뭔가 있다" 를
// 알려 준다 — api 는 404 를 내는데 화면만 새는 구멍이었다(07-permissions).

import { notFound } from 'next/navigation'
import { Forbidden, NotFound } from '@/core/domain/errors'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * service 호출을 감싼다. 없음·권한 없음을 **둘 다 404** 로 바꾼다 —
 * 존재 여부를 드러내지 않는다.
 *
 * ```ts
 * const rows = await orNotFound(listContracts(ctx, {}))
 * const [a, b] = await orNotFound(Promise.all([f(), g()]))
 * ```
 */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p
  } catch (e) {
    if (e instanceof NotFound || e instanceof Forbidden) notFound()
    throw e
  }
}

/**
 * 경로의 id 를 거른다. uuid 가 아니면 404 다.
 * 오타 URL 이나 낡은 북마크가 Prisma 까지 내려가면
 * `invalid input syntax for type uuid` 로 500 이 된다.
 */
/** 질의로 받은 id(`?managerId=` 등) — uuid 가 아니면 없는 것으로 본다. 목록은 모르는 값을 무시한다(rulebook 04-ui "연결 이동") */
export function uuidOrUndefined(v: string | undefined): string | undefined {
  return v && UUID.test(v) ? v : undefined
}

export function uuidOr404(v: string): string {
  if (!UUID.test(v)) notFound()
  return v
}
