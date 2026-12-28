// 비밀번호 해시 방식(03-decisions 13-269 · 13-271, 리뷰 R-219 · R-221 · 05-operations "환경과 비밀").
// 로그인(Better Auth)과 시드 · 계정 복구가 모두 lib/password.ts 의 scrypt 를 쓴다. 그 함수를 바꾸거나
// 라이브러리 판을 올려 다른 알고리즘 · 다른 매개변수로 바뀌면 이 테스트가 실패한다 — 저장된 해시가 정말 scrypt 인지를
// 해시에 적힌 매개변수 · 같은 솔트로 다시 계산해 맞댄다(형식만 보면 다른 알고리즘이 같은 모양으로 들어와도 통과하므로).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { pbkdf2Sync, scryptSync } from 'node:crypto'
import { HASH_TARGET, MAX_CONCURRENT_HASH, hashPassword, hashingNow, needsRehash, verifyPassword } from '@/lib/password'

// 05-operations 에 적은 목표 매개변수. 바꾸면 문서와 함께 바꾼다.
const SCRYPT = { N: 16384, r: 8, p: 1 } as const
const SALT_BYTES = 16
const KEY_BYTES = 64

type Params = { N: number; r: number; p: number }
const maxmem = ({ N, r }: Params) => 128 * N * r + 2 * 1024 * 1024

/** 저장된 해시(`scrypt$N$r$p$솔트$키`)가 이 비밀번호의 scrypt(적힌 매개변수) 결과인가 */
function isScryptOf(password: string, stored: string): boolean {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([0-9a-f]+)\$([0-9a-f]+)$/.exec(stored)
  if (!m) return false
  const params = { N: Number(m[1]), r: Number(m[2]), p: Number(m[3]) }
  const salt = Buffer.from(m[4]!, 'hex')
  const key = Buffer.from(m[5]!, 'hex')
  if (salt.length !== SALT_BYTES || key.length !== KEY_BYTES) return false
  return scryptSync(password, salt, KEY_BYTES, { ...params, maxmem: maxmem(params) }).equals(key)
}

/** 매개변수 · 솔트 · 키로 저장 형식 문자열을 만든다 */
const asStored = ({ N, r, p }: Params, salt: Buffer, key: Buffer) =>
  ['scrypt', N, r, p, salt.toString('hex'), key.toString('hex')].join('$')

describe('비밀번호 해시 — scrypt', () => {
  it('로그인이 lib/password 의 해시 · 확인 함수를 쓴다', () => {
    const src = readFileSync('lib/auth.ts', 'utf8')
    expect(src).toMatch(/import \{ hashPassword, verifyPassword \} from '\.\/password'/)
    expect(src).toMatch(/password: \{ hash: hashPassword, verify: verifyPassword \}/)
  })

  it('목표 매개변수 · 동시 계산 상한은 문서에 적은 값이다', () => {
    expect(HASH_TARGET).toEqual(SCRYPT)
    expect(MAX_CONCURRENT_HASH).toBe(2)
  })

  it('저장 형식은 scrypt$N$r$p$솔트 16바이트$키 64바이트이고, 같은 솔트로 다시 계산한 scrypt 와 같다', async () => {
    const pw = 'example-Password-123'
    const stored = await hashPassword(pw)
    expect(stored).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/)
    expect(isScryptOf(pw, stored)).toBe(true)
    expect(await verifyPassword({ hash: stored, password: pw })).toBe(true)
    expect(await verifyPassword({ hash: stored, password: pw + 'x' })).toBe(false)
    expect(needsRehash(stored)).toBe(false)
  })

  it('솔트는 해시마다 다르다', async () => {
    const [a, b] = [await hashPassword('same'), await hashPassword('same')]
    expect(a.split('$')[4]).not.toBe(b.split('$')[4])
  })

  it('다른 알고리즘 · 다른 매개변수로 만든 같은 모양의 해시는 scrypt 로 보지 않는다', () => {
    const pw = 'example-Password-123'
    const salt = Buffer.alloc(SALT_BYTES, 7)
    const r16 = { N: 16384, r: 16, p: 1 }
    expect(isScryptOf(pw, asStored(SCRYPT, salt, scryptSync(pw, salt, KEY_BYTES, SCRYPT)))).toBe(true)
    expect(isScryptOf(pw, asStored(SCRYPT, salt, pbkdf2Sync(pw, salt, 100_000, KEY_BYTES, 'sha512')))).toBe(false)
    expect(isScryptOf(pw, asStored(SCRYPT, salt, scryptSync(pw, salt, KEY_BYTES, { ...r16, maxmem: maxmem(r16) })))).toBe(false)
    expect(isScryptOf(pw, asStored(SCRYPT, salt, scryptSync(pw, salt, 32, SCRYPT)))).toBe(false)
  })

  it('해시에 적힌 매개변수로 검증하고, 목표와 다르면 다시 저장 대상이다', async () => {
    const pw = 'example-Password-123'
    const salt = Buffer.alloc(SALT_BYTES, 9)
    const small = { N: 1024, r: 8, p: 1 }
    const stored = asStored(small, salt, scryptSync(pw, salt, KEY_BYTES, small))
    expect(await verifyPassword({ hash: stored, password: pw })).toBe(true)
    expect(await verifyPassword({ hash: stored, password: pw + 'x' })).toBe(false)
    expect(needsRehash(stored)).toBe(true)
  })

  it('예전 형식(솔트:키)은 N=16384 · r=8 · p=1 로 검증하고 다시 저장 대상이다', async () => {
    const pw = 'example-Password-123'
    const salt = Buffer.alloc(SALT_BYTES, 3)
    const legacy = `${salt.toString('hex')}:${scryptSync(pw, salt, KEY_BYTES, SCRYPT).toString('hex')}`
    expect(await verifyPassword({ hash: legacy, password: pw })).toBe(true)
    expect(await verifyPassword({ hash: legacy, password: pw + 'x' })).toBe(false)
    expect(needsRehash(legacy)).toBe(true)
  })

  it('알 수 없는 형식 · 범위를 넘는 매개변수는 거절한다', async () => {
    const pw = 'example-Password-123'
    const salt = Buffer.alloc(SALT_BYTES, 5).toString('hex')
    const key = Buffer.alloc(KEY_BYTES, 5).toString('hex')
    const j = (...xs: (string | number)[]) => xs.join('$')
    for (const bad of [
      '',
      'not-a-hash',
      j('bcrypt', 10, salt, key),
      j('scrypt', 16384, 8, salt, key), // p 빠짐
      j('scrypt', 16383, 8, 1, salt, key), // N 이 2의 거듭제곱이 아님
      j('scrypt', 2 ** 21, 8, 1, salt, key), // N 상한 넘음
      j('scrypt', 16384, 64, 1, salt, key), // r 상한 넘음
      j('scrypt', 16384, 8, 1, salt.slice(2), key), // 솔트 15바이트
      `${salt}:${key.slice(2)}`, // 예전 형식, 키 63바이트
    ]) {
      expect(await verifyPassword({ hash: bad, password: pw }), bad).toBe(false)
    }
  })

  it('해시 계산은 한 번에 상한 수까지만 돌고, 넘은 요청은 기다렸다가 모두 끝난다', async () => {
    let peak = 0
    const timer = setInterval(() => { peak = Math.max(peak, hashingNow()) }, 1)
    try {
      const all = await Promise.all(Array.from({ length: 8 }, (_, i) => hashPassword(`same-${i}`)))
      expect(new Set(all).size).toBe(8)
    } finally {
      clearInterval(timer)
    }
    expect(peak).toBeGreaterThan(0)
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT_HASH)
    expect(hashingNow()).toBe(0)
  })
})
