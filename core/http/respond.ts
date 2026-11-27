// api 가 에러를 상태 코드로 옮기는 유일한 지점.
// docs/rulebook/03-service.md 의 표를 그대로 구현한다.
import { ZodError } from 'zod'
import { Conflict, Forbidden, Invalid, NotFound, TransitionDenied } from '@/core/domain/errors'
import { transitionText } from '@/core/locales/ko'

/** Prisma 오류 코드 → 상태 코드. 여기서 걸러내지 않으면 전부 500 으로 샌다. */
const PRISMA_STATUS: Record<string, number> = {
  P2002: 409, // 유니크 제약 위반
  P2003: 409, // 외래키 제약 — 참조가 남아 있어 지울 수 없음
  P2025: 404, // 대상 행이 그 사이 사라짐
  P2023: 400, // 값의 형식이 컬럼 타입과 맞지 않음 (uuid 아닌 문자열 등)
  P2007: 400, // 값이 컬럼 제약을 벗어남 (길이 초과 등)
  P2000: 400, // 값이 컬럼 길이를 넘음
  P2020: 400, // 숫자가 컬럼 범위를 넘음 (Decimal 자리 초과)
}

function prismaCode(e: unknown): string | null {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : null
  return typeof code === 'string' && code.startsWith('P') ? code : null
}

export function toResponse(e: unknown): Response {
  // 없음과 권한 없음을 구분해 내보내지 않는다. 존재 여부가 드러난다.
  if (e instanceof NotFound || e instanceof Forbidden) {
    return Response.json({ message: '찾을 수 없습니다.' }, { status: 404 })
  }
  if (e instanceof ZodError) {
    return Response.json({ message: zodMessage(e) }, { status: 400 })
  }
  // 본문이 JSON 이 아닐 때 req.json() 이 던진다. 입력 오류이므로 400 이다.
  if (e instanceof SyntaxError) {
    return Response.json({ message: '본문이 올바른 JSON 이 아닙니다.' }, { status: 400 })
  }
  if (e instanceof Invalid) {
    return Response.json({ message: e.message }, { status: 400 })
  }
  // 전이 거부는 코드만 실려 온다 — 화면의 말로 바꾸는 곳이 여기다(리뷰 50). Conflict 보다 먼저 본다.
  if (e instanceof TransitionDenied) {
    return Response.json({ message: transitionText(e) }, { status: 409 })
  }
  if (e instanceof Conflict) {
    return Response.json({ message: e.message }, { status: 409 })
  }

  const code = prismaCode(e)
  if (code && PRISMA_STATUS[code]) {
    const status = PRISMA_STATUS[code]
    const message =
      status === 409 ? '다른 자료가 이 값을 참조하고 있어 처리할 수 없습니다.'
      : status === 404 ? '찾을 수 없습니다.'
      : '입력 값의 형식이 올바르지 않습니다.'
    return Response.json({ message }, { status })
  }

  return Response.json({ message: '처리 중 문제가 생겼습니다.' }, { status: 500 })
}

/**
 * 어느 칸이 왜 틀렸는지 적는다. 값이 아니라 칸 이름만 쓰므로 개인정보가 섞이지 않는다.
 *
 * 스키마에 적은 문구를 먼저 쓴다. 그것이 무엇이 틀렸는지 말해 준다 —
 * "원화 금액은 정수로 적습니다" 가 "amountKrw 칸의 값이 올바르지 않습니다" 보다 낫다.
 *
 * zod 의 기본 메시지는 영문이라 사용자에게 보여줄 수 없다. 한글이 섞였는지로 가른다 —
 * 이 시스템의 사용자 문구는 전부 한국어이므로 그것으로 충분하다.
 */
function zodMessage(e: ZodError): string {
  const first = e.issues[0]
  if (!first) return '입력이 올바르지 않습니다.'
  if (/[가-힣]/.test(first.message)) return first.message
  const where = first.path.filter((p) => typeof p !== 'number').join('.')
  return where ? `${where} 칸의 값이 올바르지 않습니다.` : '입력이 올바르지 않습니다.'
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
