// 저장 비밀 암호화(리뷰 R-288) — 잠그고 열기, 틀린 키 · 앞 키, 꼴
import { describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { SecretBoxError, canSeal, open, seal, sealedWithCurrent } from './secret-box'

const k = () => randomBytes(32).toString('base64')
const E = (o: Record<string, string>) => o as NodeJS.ProcessEnv

describe('secret-box', () => {
  it('지금 키로 잠그고 연다 — 암호문에 평문이 없다', () => {
    const env = E({ DATA_ENCRYPTION_KEY: k() })
    const s = seal('AKIAEXAMPLE0000000:secret', env)
    expect(s).not.toContain('AKIAEXAMPLE')
    expect(s.split('.')).toHaveLength(5)
    expect(open(s, env)).toBe('AKIAEXAMPLE0000000:secret')
    expect(sealedWithCurrent(s, env)).toBe(true)
  })

  it('다른 키로는 열지 못한다(OPEN), 키가 없으면 NO_KEY', () => {
    const s = seal('x', E({ DATA_ENCRYPTION_KEY: k() }))
    expect(() => open(s, E({ DATA_ENCRYPTION_KEY: k() }))).toThrow(SecretBoxError)
    try { open(s, E({ DATA_ENCRYPTION_KEY: k() })) } catch (e) { expect((e as SecretBoxError).reason).toBe('OPEN') }
    try { open(s, E({})) } catch (e) { expect((e as SecretBoxError).reason).toBe('NO_KEY') }
  })

  it('바꾼 암호문은 열지 못한다(인증 태그)', () => {
    const env = E({ DATA_ENCRYPTION_KEY: k() })
    const p = seal('hello', env).split('.')
    p[4] = Buffer.from('jello').toString('base64url')
    expect(() => open(p.join('.'), env)).toThrow(SecretBoxError)
  })

  it('키 교체 중 — 앞 키로 잠근 것을 연다', () => {
    const old = k()
    const s = seal('v', E({ DATA_ENCRYPTION_KEY: old }))
    const env = E({ DATA_ENCRYPTION_KEY: k(), DATA_ENCRYPTION_KEY_PREVIOUS: old })
    expect(open(s, env)).toBe('v')
    expect(sealedWithCurrent(s, env)).toBe(false)
  })

  it('키 꼴 — 32바이트가 아니면 잠그지 않는다', () => {
    expect(canSeal(E({}))).toBe(false)
    expect(canSeal(E({ DATA_ENCRYPTION_KEY: Buffer.from('short').toString('base64') }))).toBe(false)
    expect(() => seal('x', E({ DATA_ENCRYPTION_KEY: 'c2hvcnQ=' }))).toThrow(SecretBoxError)
  })
})
