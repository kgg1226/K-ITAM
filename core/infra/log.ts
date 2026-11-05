// 애플리케이션 로그. 아직 pino 를 붙이지 않았다 — 지금은 console 한 겹이고,
// 바꿀 때 이 파일만 고치면 된다(06-tech-choices).
//
// **규칙 9 를 지키는 자리다.** 세션 토큰 원문·비밀번호·이름·이메일을 남기지 않는다.
// 알림 본문에는 사람 이름이 들어갈 수 있으므로 로그에는 **무엇이 실패했는지만** 적는다.

type Fields = Record<string, unknown>

/** 로그에 넣으면 안 되는 열쇠. 실수로 통째로 넘긴 객체를 여기서 거른다. */
const BANNED = ['token', 'sessionToken', 'password', 'passwordHash', 'email', 'name', 'body', 'title']

function scrub(fields: Fields): Fields {
  const out: Fields = {}
  for (const [k, v] of Object.entries(fields)) {
    out[k] = BANNED.some((b) => k.toLowerCase() === b.toLowerCase()) ? '[가림]' : v
  }
  return out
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
