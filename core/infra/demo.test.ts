// 시연 모드 판정(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정") — 환경변수를 넘겨 본다. 값은 모두 가짜다.
import { describe, expect, it } from 'vitest'
import { DemoModeRefused, assertDemoPlace, demoAccount, demoEmail, demoOn, onVercel } from './demo'

const FAKE = { DEMO_ADMIN_EMAIL: 'Demo@Example.TEST', DEMO_ADMIN_PASSWORD: 'fake' }

describe('어디서 켤 수 있나 — Vercel(VERCEL=1)에서만', () => {
  it('꺼짐(없음 · 빈 값 · 0)이면 어디서든 그대로 지나간다', () => {
    for (const DEMO_MODE of [undefined, '', '0']) {
      expect(() => assertDemoPlace({ DEMO_MODE })).not.toThrow()
      expect(demoOn({ DEMO_MODE, VERCEL: '1' })).toBe(false)
    }
  })
  it('④ DEMO_MODE=1 인데 VERCEL 이 1 이 아니면(없음 · 0 · 빈 값) 멈추고 이유를 말한다', () => {
    for (const VERCEL of [undefined, '0', '']) {
      expect(() => assertDemoPlace({ DEMO_MODE: '1', VERCEL, ...FAKE })).toThrow(DemoModeRefused)
      expect(demoOn({ DEMO_MODE: '1', VERCEL })).toBe(false)
    }
    expect(() => assertDemoPlace({ DEMO_MODE: '1' })).toThrow(/검증 환경\(Vercel, VERCEL=1\)에서만/)
  })
  it('DEMO_MODE=1 · VERCEL=1 이면 켜진다', () => {
    expect(() => assertDemoPlace({ DEMO_MODE: '1', VERCEL: '1' })).not.toThrow()
    expect(demoOn({ DEMO_MODE: '1', VERCEL: '1' })).toBe(true)
  })
  it('1 · 0 · 빈 값이 아닌 값(true 등)은 잘못 적은 것으로 보아 Vercel 에서도 멈춘다', () => {
    for (const DEMO_MODE of ['true', 'yes', '2']) {
      expect(() => assertDemoPlace({ DEMO_MODE, VERCEL: '1' })).toThrow(/1\(켜짐\) 또는 0/)
      expect(demoOn({ DEMO_MODE, VERCEL: '1' })).toBe(false)
    }
  })
  it('멈추는 문구에 이메일 · 비밀번호 값이 들어가지 않는다(절대 규칙 9)', () => {
    try { assertDemoPlace({ DEMO_MODE: '1', ...FAKE }) } catch (e) {
      expect(String((e as Error).message)).not.toMatch(/Example|fake/i)
    }
  })
})

describe('시연 계정 — 켜져 있고 두 값이 다 있을 때만', () => {
  const on = { DEMO_MODE: '1', VERCEL: '1' }
  it('이메일은 소문자로 · 비밀번호는 그대로 돌려준다', () => {
    expect(demoAccount({ ...on, ...FAKE })).toEqual({ email: 'demo@example.test', password: 'fake' })
    expect(demoEmail({ ...on, ...FAKE })).toBe('demo@example.test')
  })
  it('하나라도 비면 null — 시드는 시연 계정 단계만 건너뛴다', () => {
    expect(demoAccount({ ...on, DEMO_ADMIN_EMAIL: 'demo@example.test' })).toBeNull()
    expect(demoAccount({ ...on, DEMO_ADMIN_PASSWORD: 'fake' })).toBeNull()
    expect(demoAccount({ ...on, DEMO_ADMIN_EMAIL: ' ', DEMO_ADMIN_PASSWORD: 'fake' })).toBeNull()
  })
  it('꺼져 있거나 Vercel 이 아니면 값이 있어도 null — 길이 예외가 생기지 않는다', () => {
    expect(demoEmail({ ...FAKE })).toBeNull()
    expect(demoEmail({ DEMO_MODE: '1', ...FAKE })).toBeNull()
    expect(demoEmail({ VERCEL: '1', ...FAKE })).toBeNull()
  })
})

describe('검증 환경 판정 — VERCEL=1 만(03-decisions 13-79 의 다시 만들기가 본다)', () => {
  it('1 만 Vercel 이고, 없음 · 빈 값 · 0 · 그 밖은 아니다', () => {
    expect(onVercel({ VERCEL: '1' })).toBe(true)
    for (const VERCEL of [undefined, '', '0', 'true']) expect(onVercel({ VERCEL })).toBe(false)
  })
})
