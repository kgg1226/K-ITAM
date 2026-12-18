// 비밀번호 해시 방식(03-decisions 13-269, 리뷰 R-219 · 05-operations "환경과 비밀").
// 로그인(Better Auth)과 시드 · 계정 복구가 모두 lib/password.ts 의 scrypt 를 쓴다. 그 함수를 바꾸거나
// 라이브러리 판을 올려 다른 알고리즘 · 다른 매개변수로 바뀌면 이 시험이 실패한다 — 저장된 해시가 정말 scrypt 인지를
// 같은 솔트로 다시 계산해 맞댄다(형식만 보면 다른 알고리즘이 같은 모양으로 들어와도 통과하므로).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { pbkdf2Sync, scryptSync } from 'node:crypto'
import { hashPassword, verifyPassword } from '@/lib/password'

// 05-operations 에 적은 매개변수. 바꾸면 문서와 함께 바꾼다.
const SCRYPT = { N: 16384, r: 8, p: 1 } as const
const SALT_BYTES = 16
const KEY_BYTES = 64

/** 저장된 해시가 이 비밀번호의 scrypt(위 매개변수) 결과인가 */
function isScryptOf(password: string, stored: string): boolean {
  const m = /^([0-9a-f]+):([0-9a-f]+)$/.exec(stored)
  if (!m) return false
  const salt = Buffer.from(m[1], 'hex')
  const key = Buffer.from(m[2], 'hex')
  if (salt.length !== SALT_BYTES || key.length !== KEY_BYTES) return false
  return scryptSync(password, salt, KEY_BYTES, SCRYPT).equals(key)
}

describe('비밀번호 해시 — scrypt', () => {
  it('로그인이 lib/password 의 해시 · 확인 함수를 쓴다', () => {
    const src = readFileSync('lib/auth.ts', 'utf8')
    expect(src).toMatch(/import \{ hashPassword, verifyPassword \} from '\.\/password'/)
    expect(src).toMatch(/password: \{ hash: hashPassword, verify: verifyPassword \}/)
  })

  it('저장 형식은 솔트 16바이트 : 키 64바이트이고, 같은 솔트로 다시 계산한 scrypt 와 같다', async () => {
    const pw = 'example-Password-123'
    const stored = await hashPassword(pw)
    expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/)
    expect(isScryptOf(pw, stored)).toBe(true)
    expect(await verifyPassword({ hash: stored, password: pw })).toBe(true)
    expect(await verifyPassword({ hash: stored, password: pw + 'x' })).toBe(false)
  })

  it('솔트는 해시마다 다르다', async () => {
    const [a, b] = [await hashPassword('same'), await hashPassword('same')]
    expect(a.split(':')[0]).not.toBe(b.split(':')[0])
  })

  it('다른 알고리즘 · 다른 매개변수로 만든 같은 모양의 해시는 scrypt 로 보지 않는다', () => {
    const pw = 'example-Password-123'
    const salt = Buffer.alloc(SALT_BYTES, 7)
    const asStored = (key: Buffer) => `${salt.toString('hex')}:${key.toString('hex')}`
    expect(isScryptOf(pw, asStored(scryptSync(pw, salt, KEY_BYTES, SCRYPT)))).toBe(true)
    expect(isScryptOf(pw, asStored(pbkdf2Sync(pw, salt, 100_000, KEY_BYTES, 'sha512')))).toBe(false)
    expect(isScryptOf(pw, asStored(scryptSync(pw, salt, KEY_BYTES, { N: 16384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 })))).toBe(false)
    expect(isScryptOf(pw, asStored(scryptSync(pw, salt, 32, SCRYPT)))).toBe(false)
  })
})
