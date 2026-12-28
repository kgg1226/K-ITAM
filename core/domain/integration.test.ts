import { describe, expect, it } from 'vitest'
import { INTEGRATION_FAIL_WARN_DAYS, INTEGRATION_STATES, failingNames, integrationFailing, integrationTag, integrationWarn, type IntegrationStatus } from './integration'
import { ENDPOINT_FAIL_WARN_DAYS } from './endpoint/parse'
import { CLOUD_FAIL_WARN_DAYS } from './cloud/parse'
import { RELEASE_FAIL_WARN_DAYS } from './release'
import { DOMAIN_FAIL_WARN_DAYS } from './domain-check'

const st = (key: string, failDays: number, state: IntegrationStatus['state'] = 'FAILING'): IntegrationStatus => ({ key, state, lastOkAt: null, failDays })

describe('외부 연동 상태 한 틀(13-383 ④ ⑤ · 리뷰 R-314)', () => {
  it('주황 기준은 2일 — 0 · 2일은 아니고 3일부터', () => {
    expect(INTEGRATION_FAIL_WARN_DAYS).toBe(2)
    expect(integrationWarn(0)).toBe(false)
    expect(integrationWarn(2)).toBe(false)
    expect(integrationWarn(3)).toBe(true)
  })

  it('연결마다 두던 기준값은 한 상수를 다시 내보낸다 — 도메인 자동 확인(자산 단위)은 대상이 아니다', () => {
    expect([ENDPOINT_FAIL_WARN_DAYS, CLOUD_FAIL_WARN_DAYS, RELEASE_FAIL_WARN_DAYS]).toEqual([2, 2, 2])
    expect(DOMAIN_FAIL_WARN_DAYS).toBe(7)
  })

  it('오류 표시에는 실패 중이고 2일을 넘은 것만', () => {
    expect(integrationFailing(st('a', 3))).toBe(true)
    expect(integrationFailing(st('a', 2))).toBe(false)
    expect(integrationFailing(st('a', 9, 'CONNECTED'))).toBe(false)
    expect(integrationFailing(st('a', 9, 'DENIED'))).toBe(false)
  })

  it('이름은 실패가 오래된 순서 — 날 수가 같으면 등록 순서', () => {
    const names = failingNames([
      { name: 'PC 보안', status: st('endpoint', 3) },
      { name: '클라우드', status: st('cloud', 1) },
      { name: '메신저', status: st('messenger', 10) },
      { name: '업데이트 확인', status: st('release', 3) },
      { name: '교육', status: st('training', 5, 'CONNECTED') },
    ])
    expect(names).toEqual(['메신저', 'PC 보안', '업데이트 확인'])
  })

  it('줄의 상태 태그 — 상태 여섯 값마다 종류 · 주황(리뷰 R-315 · 리뷰 450)', () => {
    const got = INTEGRATION_STATES.map((state) => [state, integrationTag(st('a', state === 'FAILING' ? 1 : 0, state))])
    expect(got).toEqual([
      ['OFF', { kind: 'OFF', warn: false }],
      ['NOT_SET', { kind: 'NOT_SET', warn: false }],
      ['NO_HISTORY', { kind: 'NO_HISTORY', warn: false }],
      ['CONNECTED', null],
      ['FAILING', { kind: 'FAILING', warn: false }],
      ['DENIED', { kind: 'DENIED', warn: true }],
    ])
    // 실패는 2일까지 회색, 3일부터 주황 — 오류 표시와 같은 기준
    expect(integrationTag(st('a', 2))?.warn).toBe(false)
    expect(integrationTag(st('a', 3))?.warn).toBe(true)
  })
})
