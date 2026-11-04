// api 가 에러를 상태 코드로 옮기는 유일한 지점.
// docs/rulebook/03-service.md 의 표를 그대로 구현한다.
import { ZodError } from 'zod'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'

export function toResponse(e: unknown): Response {
  // 없음과 권한 없음을 구분해 내보내지 않는다. 존재 여부가 드러난다.
  if (e instanceof NotFound || e instanceof Forbidden) {
    return Response.json({ message: '찾을 수 없습니다.' }, { status: 404 })
  }
  if (e instanceof ZodError) {
    return Response.json({ message: '입력이 올바르지 않습니다.' }, { status: 400 })
  }
  if (e instanceof Conflict) {
    return Response.json({ message: e.message }, { status: 409 })
  }
  return Response.json({ message: '처리 중 문제가 생겼습니다.' }, { status: 500 })
}

/** api 핸들러를 감싼다. 핸들러마다 try/catch 를 반복하지 않는다. */
export function handler<T extends unknown[]>(
  fn: (...args: T) => Promise<Response>,
): (...args: T) => Promise<Response> {
  return async (...args: T) => {
    try {
      return await fn(...args)
    } catch (e) {
      return toResponse(e)
    }
  }
}
