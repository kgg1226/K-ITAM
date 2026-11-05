// Prisma 의 Decimal 을 dto 로 보낼 때 쓴다. 여러 모듈이 같은 변환을 한다.
import type { Prisma } from '@prisma/client'

/**
 * Decimal 을 그대로 보내면 직렬화가 흔들린다. 문자열로 담는다.
 * 숫자로 바꾸지 않는 이유는 부동소수점이 금액을 1원씩 어긋나게 하기 때문이다.
 */
export function money(v: Prisma.Decimal | null): string | null {
  return v === null ? null : v.toString()
}
