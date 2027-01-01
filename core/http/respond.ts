// api 가 에러를 상태 코드로 옮기는 유일한 지점.
// docs/rulebook/03-service.md 의 표를 그대로 구현한다.
import { ZodError } from 'zod'
import { Conflict, DuplicateAsset, Forbidden, Invalid, NeedsConfirm, NotFound, TransitionDenied, type DuplicateAssetDto } from '@/core/domain/errors'
import { common, transitionText } from '@/core/locales/ko'
import { hasBadText } from '@/core/domain/bad-text'
import { normalizeJson } from '@/core/domain/text-normalize'
import { CHANGE_FIELD_WORDS } from '@/core/domain/change-words'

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
    return Response.json(e.field ? { message: e.message, field: e.field } : { message: e.message }, { status: 400 })
  }
  // 전이 거부는 코드만 실려 온다 — 화면의 말로 바꾸는 곳이 여기다(리뷰 50). Conflict 보다 먼저 본다.
  if (e instanceof TransitionDenied) {
    return Response.json({ message: transitionText(e) }, { status: 409 })
  }
  // 겹친 자산 — 화면이 "기존 자산으로 이동" 링크를 만들 id · 자산번호를 싣는다(리뷰 R-65 다). Conflict 보다 먼저 본다
  if (e instanceof DuplicateAsset) {
    const { field, id, assetNo } = e.duplicate
    return Response.json({ message: e.message, duplicate: { field, id, assetNo } satisfies DuplicateAssetDto }, { status: 409 })
  }
  // 확인이 필요한 동작 — 화면이 확인 창에 쓸 영향 줄을 싣는다(리뷰 R-389). Conflict 보다 먼저 본다
  if (e instanceof NeedsConfirm) {
    return Response.json({ message: e.message, confirm: { lines: e.lines } }, { status: 409 })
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
 * "원화 금액은 정수로 적으십시오" 가 "원화 금액 칸의 값이 올바르지 않습니다" 보다 낫다.
 *
 * zod 의 기본 메시지는 영문이라 사용자에게 보여줄 수 없다. 한글이 섞였는지로 가른다 —
 * 이 시스템의 사용자 문구는 전부 한국어이므로 그것으로 충분하다.
 *
 * 칸 이름도 화면의 말로 낸다 — 06-glossary "항목 이름"(`CHANGE_FIELD_WORDS`, 변경 이력과 같은 표). 영문 키(`serial`)는 화면에
 * 내보내지 않는다(리뷰 R-65 카). 표에 없는 칸이면 칸 이름 없이 말한다. 글자 수를 넘겼으면 몇 자까지인지 함께 말한다.
 */
function zodMessage(e: ZodError): string {
  const first = e.issues[0]
  if (!first) return '입력이 올바르지 않습니다.'
  if (/[가-힣]/.test(first.message)) return first.message
  // 가장 안쪽 칸의 이름 — `manager.personId` 면 `personId`. 줄 번호(숫자)는 건너뛴다
  const key = first.path.findLast((p): p is string => typeof p === 'string')
  const word = key !== undefined && Object.hasOwn(CHANGE_FIELD_WORDS, key) ? CHANGE_FIELD_WORDS[key]! : null
  if (!word) return '입력이 올바르지 않습니다.'
  if (first.code === 'too_big' && first.origin === 'string') return `${word} 칸은 ${first.maximum}자까지 입력하십시오.`
  if (first.code === 'too_small' && first.origin === 'string' && first.minimum === 1) return `${word} 칸을 채워야 합니다.`
  return `${word} 칸의 값이 올바르지 않습니다.`
}

/** api 핸들러를 감싼다. 핸들러마다 try/catch 를 반복하지 않는다. */
export function handler<T extends unknown[]>(
  fn: (...args: T) => Promise<Response>,
): (...args: T) => Promise<Response> {
  return async (...args: T) => {
    try {
      const req = await readJsonBody(args[0])
      if (req) args[0] = req as T[0]
      return await fn(...args)
    } catch (e) {
      return toResponse(e)
    }
  }
}

/**
 * 저장 요청 본문(JSON)을 읽어 판정하고 정규화한다. 모든 쓰기가 지나는 이 한 곳에서 본다 — api 마다 고치지 않는다.
 *
 * - 널 문자 · 짝이 없는 유니코드 글자 → 400(03-decisions 13-427 · 리뷰 R-384). PostgreSQL 은 글자 값의 U+0000 과 깨진 UTF-16 을 거부해
 *   500 이 되었다.
 * - 모든 문자열을 `normalizeJson` 으로 정규화한다(rulebook 03-service "입력 글자의 정규화", 13-436 · 리뷰 R-395). 바뀐 글자가 있으면
 *   정규화한 본문으로 만든 새 요청을 돌려주고, 없으면 null(원래 요청을 그대로 쓴다). 원래 요청은 사본으로 읽으므로 손대지 않는다.
 *
 * JSON 본문만 본다(파일 업로드는 각 가져오기가 글자 판정을 따로 하고, 파일 이름은 `cleanFileName` 이 정규화한다). JSON 이 아니면 여기서
 * 판정하지 않는다 — 핸들러의 `req.json()` 이 400 으로 낸다. 조회 조건은 `queryText`(13-425 ④)가 따로 처리한다. 비밀번호는 Better Auth
 * 경로로만 오므로 이곳을 거치지 않는다.
 */
async function readJsonBody(req: unknown): Promise<Request | null> {
  if (!(req instanceof Request) || req.method === 'GET' || req.method === 'HEAD') return null
  if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return null
  let body: unknown
  try {
    body = JSON.parse(await req.clone().text())
  } catch {
    return null
  }
  if (hasBadText(body)) throw new Invalid(common.badCharacter)
  const normal = normalizeJson(body)
  if (normal === body) return null
  const headers = new Headers(req.headers)
  headers.delete('content-length')
  return new Request(req, { body: JSON.stringify(normal), headers })
}

/** 확인 표시 — 화면이 확인 창에서 실행을 누르고 다시 보낸 요청(`?confirm=1`, 리뷰 R-389). 없으면 영향이 있는 동작은 409 `NeedsConfirm` */
export function confirmedOf(req: Request): boolean {
  return new URL(req.url).searchParams.get('confirm') === '1'
}
