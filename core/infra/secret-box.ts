// 저장하는 비밀 값의 암호화(03-decisions 13-342 ④ · 리뷰 R-288). 새 라이브러리 없이 Node 내장 `crypto` 의 AES-256-GCM.
//
// - 암호화 키는 설치처 설정값 `DATA_ENCRYPTION_KEY`(base64 32바이트, 05-operations "설치처 설정값") — 설치 때 배포가 만든다.
//   DB 백업에는 암호문만 들어가고 키는 `.env`(권한 600)와 오프라인 사본에만 있다.
// - 암호문 꼴: `v1.<키 지문 8자>.<iv base64url>.<태그 base64url>.<본문 base64url>`. 키 지문은 키의 SHA-256 앞 8자 —
//   키를 바꾸는 동안(`rotate-secret.sh data-key`) 앞 키 `DATA_ENCRYPTION_KEY_PREVIOUS` 로 연 뒤 새 키로 다시 잠근다.
// - 평문 · 키 · 암호문은 로그 · 오류 메시지에 남기지 않는다(절대 규칙 9). 오류는 까닭 없는 `SecretBoxError` 하나다.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const VERSION = 'v1'
const IV_BYTES = 12

export class SecretBoxError extends Error {
  constructor(readonly reason: 'NO_KEY' | 'BAD_KEY' | 'OPEN') { super('저장한 비밀 값을 잠그거나 열지 못했다') }
}

/** 설정값 → 32바이트 키. 비었으면 null, 꼴이 틀리면 `BAD_KEY` */
export function keyOf(raw: string | undefined | null): Buffer | null {
  const v = (raw ?? '').trim()
  if (!v) return null
  const buf = Buffer.from(v, 'base64')
  if (buf.length !== 32) throw new SecretBoxError('BAD_KEY')
  return buf
}

const fingerprint = (key: Buffer): string => createHash('sha256').update(key).digest('hex').slice(0, 8)
const b64 = (b: Buffer): string => b.toString('base64url')

/** 지금 키 · 앞 키. 테스트가 `env` 를 바꿔 넘긴다 */
function keys(env: NodeJS.ProcessEnv): { now: Buffer | null; previous: Buffer | null } {
  return { now: keyOf(env.DATA_ENCRYPTION_KEY), previous: keyOf(env.DATA_ENCRYPTION_KEY_PREVIOUS) }
}

/** 키가 있어 잠글 수 있는가 — 없으면 화면이 [접근 키 입력]을 막는다(screens 외부 연동) */
export function canSeal(env: NodeJS.ProcessEnv = process.env): boolean {
  try { return keys(env).now !== null } catch { return false }
}

/** 평문 → 암호문. 지금 키가 없으면 `NO_KEY` */
export function seal(plain: string, env: NodeJS.ProcessEnv = process.env): string {
  const key = keys(env).now
  if (!key) throw new SecretBoxError('NO_KEY')
  const iv = randomBytes(IV_BYTES)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return [VERSION, fingerprint(key), b64(iv), b64(c.getAuthTag()), b64(body)].join('.')
}

/** 암호문 → 평문. 지문이 맞는 키(지금 · 앞)로 연다. 키가 맞지 않거나 바뀌었으면 `OPEN` */
export function open(sealed: string, env: NodeJS.ProcessEnv = process.env): string {
  const parts = sealed.split('.')
  if (parts.length !== 5 || parts[0] !== VERSION) throw new SecretBoxError('OPEN')
  const [, fp, iv, tag, body] = parts as [string, string, string, string, string]
  const { now, previous } = keys(env)
  const key = [now, previous].find((k): k is Buffer => k !== null && fingerprint(k) === fp)
  if (!key) throw new SecretBoxError(now ? 'OPEN' : 'NO_KEY')
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')
  } catch {
    throw new SecretBoxError('OPEN')
  }
}

/** 지금 키로 잠긴 것인가 — 키 교체 명령이 다시 잠글 줄을 고른다 */
export function sealedWithCurrent(sealed: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const now = keys(env).now
  return now !== null && sealed.split('.')[1] === fingerprint(now)
}
