import { describe, expect, it } from 'vitest'
import { osUpdateWindow, parseOsUpdateArgs } from './os-update'

describe('서버 OS 적용 기록 인자(13-312 · 리뷰 R-264)', () => {
  it('성공 · 실패 · 같은 판을 읽는다', () => {
    expect(parseOsUpdateArgs(['--result', 'OK', '--from', '2023.9.20260901', '--to', '2023.9.20261201']))
      .toEqual({ result: 'OK', from: '2023.9.20260901', to: '2023.9.20261201' })
    expect(parseOsUpdateArgs(['--result', 'fail', '--from', '2023.9.20260901', '--to', '2023.9.20261201']))
      .toEqual({ result: 'FAIL', from: '2023.9.20260901', to: '2023.9.20261201' })
    // 이미 최신 — 그 달 확인을 한 기록
    expect(parseOsUpdateArgs(['--to', '2023.9.1', '--from', '2023.9.1', '--result', 'OK'])).toEqual({ result: 'OK', from: '2023.9.1', to: '2023.9.1' })
  })

  it('셸 · 글에 넣으면 위험한 판 · 모르는 인자 · 빈 값은 거절한다', () => {
    for (const bad of ['', '2023;rm -rf /', '$(id)', '2023 9', '.2023', 'a'.repeat(65), '판'])
      expect(parseOsUpdateArgs(['--result', 'OK', '--from', bad || '--x', '--to', '2023.9.1']), bad).toHaveProperty('error')
    expect(parseOsUpdateArgs(['--result', 'MAYBE', '--from', '1', '--to', '2'])).toHaveProperty('error')
    expect(parseOsUpdateArgs(['--result', 'OK', '--from', '1'])).toHaveProperty('error')
    expect(parseOsUpdateArgs(['--result', 'OK', '--from', '1', '--to', '2', '--host', 'x'])).toHaveProperty('error')
    expect(parseOsUpdateArgs(['--result'])).toHaveProperty('error')
  })
})

describe('정기 점검 줄이 볼 적용 기록 범위 — 그 달 1일부터 기한일(다음 달 10일)까지, 한국 시각', () => {
  it('11월분은 11/01 00:00 KST 부터 12/11 00:00 KST 앞까지', () => {
    const w = osUpdateWindow('2026-11')
    expect(w.gte.toISOString()).toBe('2026-10-31T15:00:00.000Z')
    expect(w.lt.toISOString()).toBe('2026-12-10T15:00:00.000Z')
  })

  it('12월분은 해를 넘겨 1월 10일까지', () => {
    const w = osUpdateWindow('2026-12')
    expect(w.gte.toISOString()).toBe('2026-11-30T15:00:00.000Z')
    expect(w.lt.toISOString()).toBe('2027-01-10T15:00:00.000Z')
  })
})
