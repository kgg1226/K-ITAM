import { describe, expect, it } from 'vitest'
import { NO_PERMS } from '../auth/ctx'
import { SPRAY_DEFAULTS, isSpray, maskAttemptedId, raisedOf, sprayThresholds } from './anomaly'
import { ANOMALY_KINDS, isAnomalyKind, sendsToMessenger } from './kinds'

const snap = (superadmin: boolean, perms: Partial<typeof NO_PERMS> = {}) => ({ superadmin, perms: { ...NO_PERMS, ...perms } })

describe('권한 상승 판정(13-311 ①)', () => {
  it('최고 관리자가 되면 항목 없이 최고 관리자로 적는다', () => {
    expect(raisedOf(snap(false, { asset: 2 }), snap(true))).toEqual({ superadmin: true })
  })
  it('이미 최고 관리자였으면 올라간 것이 없다', () => {
    expect(raisedOf(snap(true), snap(true, { asset: 3 }))).toBeNull()
  })
  it('항목 단계가 오른 것만 적는다 — 내린 항목 · 같은 항목은 빼고, 항목 순서를 따른다', () => {
    expect(raisedOf(snap(false, { asset: 2, cost: 1, export: 1 }), snap(false, { asset: 1, cost: 2, export: 1, login_log: 1 }))).toEqual({
      superadmin: false,
      areas: [{ area: 'cost', from: 1, to: 2 }, { area: 'login_log', from: 0, to: 1 }],
    })
  })
  it('내리기만 했거나 그대로면 null', () => {
    expect(raisedOf(snap(false, { asset: 2 }), snap(false, { asset: 1 }))).toBeNull()
    expect(raisedOf(snap(false, { asset: 2 }), snap(false, { asset: 2 }))).toBeNull()
    expect(raisedOf(snap(true), snap(false, { asset: 3 }))).toBeNull()
  })
  it('전 모습이 없으면 0 에서 오른 것으로 본다', () => {
    expect(raisedOf(undefined, snap(false, { asset: 1 }))).toEqual({ superadmin: false, areas: [{ area: 'asset', from: 0, to: 1 }] })
  })
})

describe('분산 대입 기준값(13-311 ②, 05-operations "설치처 설정값")', () => {
  it('비면 기본값 5곳 · 10회', () => {
    expect(sprayThresholds({})).toEqual(SPRAY_DEFAULTS)
    expect(SPRAY_DEFAULTS).toEqual({ minIps: 5, minFails: 10 })
  })
  it('2 이상 정수만 받는다 — 1 이하 · 숫자가 아님 · 소수는 기본값', () => {
    expect(sprayThresholds({ LOGIN_SPRAY_MIN_IPS: ' 8 ', LOGIN_SPRAY_MIN_FAILS: '30' })).toEqual({ minIps: 8, minFails: 30 })
    for (const v of ['0', '1', '-3', 'abc', '2.5', '']) {
      expect(sprayThresholds({ LOGIN_SPRAY_MIN_IPS: v, LOGIN_SPRAY_MIN_FAILS: v }), v).toEqual(SPRAY_DEFAULTS)
    }
  })
  it('IP 수와 실패 수가 모두 기준 이상일 때만 의심이다', () => {
    expect(isSpray({ ips: 5, fails: 10 }, SPRAY_DEFAULTS)).toBe(true)
    expect(isSpray({ ips: 4, fails: 100 }, SPRAY_DEFAULTS)).toBe(false)
    expect(isSpray({ ips: 9, fails: 9 }, SPRAY_DEFAULTS)).toBe(false)
  })
})

describe('아이디 가리기(13-311 ③)', () => {
  it('앞 두 글자만 남긴다 — 이메일은 @ 앞에서', () => {
    expect(maskAttemptedId('admin@example.com')).toBe('ad***')
    expect(maskAttemptedId('  kim ')).toBe('ki***')
  })
  it('두 글자 이하면 첫 글자만, 비면 별표만', () => {
    expect(maskAttemptedId('ab@example.com')).toBe('a***')
    expect(maskAttemptedId('@example.com')).toBe('***')
  })
})

describe('이상 행위 알림 셋은 메신저로 늘 보낸다(13-311)', () => {
  it('셋이고, 메신저 발송 목록과 관계없이 보낸다', () => {
    expect([...ANOMALY_KINDS]).toEqual(['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'])
    for (const k of ANOMALY_KINDS) expect(sendsToMessenger(k, []), k).toBe(true)
    expect(sendsToMessenger('LOST_REPORTED', [])).toBe(false)
    expect(sendsToMessenger('LOST_REPORTED', ['LOST_REPORTED'])).toBe(true)
    expect(isAnomalyKind('NEW_DEVICE')).toBe(false)
  })
})
