// 애플리케이션 로그. 아직 pino 를 붙이지 않았다 — 지금은 console 한 겹이고,
// 바꿀 때 이 파일만 고치면 된다(06-tech-choices).
//
// **규칙 9 를 지키는 자리다.** 세션 토큰 원문·비밀번호·이름·이메일을 남기지 않는다.
// 알림 본문에는 사람 이름이 들어갈 수 있으므로 로그에는 **무엇이 실패했는지만** 적는다.
//
// 가림막은 마지막 그물이다. 호출부가 애초에 넘기지 않는 것이 먼저다(03-service "로그").
// 이 결함은 평소에는 안 보이고 **오류가 났을 때만** 남는다 — 하필 로그를 꺼내 보는 그 순간에
// (리뷰 01 R-4). 그래서 열쇠 이름만 보지 않고 값 안까지 본다.

type Fields = Record<string, unknown>

/**
 * 열쇠 이름에 이 조각이 **들어 있으면** 값을 가린다. 대소문자는 보지 않는다.
 * 정확히 같을 때만 가리면 `userEmail`·`personName`·`newPassword` 가 그대로 나간다.
 * 넓게 가려서 잃는 것은 로그 한 칸이고, 좁게 가려서 잃는 것은 개인정보다.
 */
const BANNED = [
  'token', 'password', 'secret', 'cookie', 'authorization',
  'email', 'name', 'body', 'title', 'message',
]

const MASK = '[마스킹]'
/** 이보다 깊은 값은 펼치지 않는다. 작업 반환값처럼 모양을 모르는 것이 들어온다. */
const MAX_DEPTH = 3
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

function banned(key: string): boolean {
  const k = key.toLowerCase()
  return BANNED.some((b) => k.includes(b))
}

/**
 * 오류는 **이름과 코드만** 남긴다. 메시지 본문은 남기지 않는다.
 * Prisma 고유키 충돌 오류의 본문에는 충돌한 행의 값 — 이메일 같은 — 이 들어간다.
 * 코드(`P2002` 등)만 있어도 무엇이 실패했는지는 안다.
 *
 * ```ts
 * log.error({ job: job.name, ms, ...errFields(e) }, '작업 실패')
 * ```
 */
export function errFields(e: unknown): { errType: string; errCode?: string } {
  if (e instanceof Error) {
    const code = (e as { code?: unknown }).code
    const ok = typeof code === 'string' || typeof code === 'number'
    return ok ? { errType: e.name, errCode: String(code) } : { errType: e.name }
  }
  return { errType: typeof e }
}

function clean(v: unknown, depth: number): unknown {
  // 문자열 안에 섞여 들어온 메일 주소. 이름은 모양으로 알아볼 수 없어 열쇠로만 막는다.
  if (typeof v === 'string') return v.replace(EMAIL_RE, MASK)
  if (v === null || typeof v !== 'object') return v
  // 오류를 통째로 넘겨도 본문은 나가지 않는다.
  if (v instanceof Error) return errFields(v)
  if (v instanceof Date) return v.toISOString()
  if (depth >= MAX_DEPTH) return '[생략]'
  if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1))
  const out: Fields = {}
  for (const [k, x] of Object.entries(v)) out[k] = banned(k) ? MASK : clean(x, depth + 1)
  return out
}

/** 한 줄에 넣을 값을 거른다. 테스트가 직접 부른다. */
export function scrub(fields: Fields): Fields {
  return clean(fields, 0) as Fields
}

function emit(level: 'debug' | 'info' | 'warn' | 'error', fields: Fields, msg: string) {
  if (level === 'debug' && process.env.NODE_ENV === 'production') return
  const line = JSON.stringify({ level, msg, ...scrub(fields), at: new Date().toISOString() })
  if (level === 'error' || level === 'warn') console.error(line)
  else console.log(line)
}

export const log = {
  debug: (fields: Fields, msg: string) => emit('debug', fields, msg),
  info: (fields: Fields, msg: string) => emit('info', fields, msg),
  warn: (fields: Fields, msg: string) => emit('warn', fields, msg),
  error: (fields: Fields, msg: string) => emit('error', fields, msg),
}
