import { describe, expect, it } from 'vitest'
import { reasonsSub, todayZones, zoneFold, type TodayItem, type TodayLoaded } from './today'

const item = (label: string, count: number, more: Partial<TodayItem> = {}): TodayItem => ({ label, count, sub: '-', href: '/x', ...more })
const ok = (zone: TodayLoaded['zone'], order: number, ...items: TodayItem[]): TodayLoaded => ({ zone, order, ok: true, items })
const labels = (v: ReturnType<typeof todayZones>, zone: 'action' | 'check') =>
  v.zones.find((z) => z.zone === zone)?.cells.map((c) => (c.kind === 'item' ? c.item.label : '!fail'))

describe('오늘 할 일 구역 나누기(13-376 · 13-377 · 리뷰 R-308 · R-309)', () => {
  it('항목을 조치 필요 · 확인 필요로 나누고 등록 순서를 지킨다', () => {
    const v = todayZones([ok('check', 45, item('해외 접속', 2)), ok('action', 20, item('초기화 필요', 1)), ok('action', 10, item('판정 대기', 3))])
    expect(v.zones.map((z) => z.zone)).toEqual(['action', 'check'])
    expect(labels(v, 'action')).toEqual(['판정 대기', '초기화 필요'])
    expect(labels(v, 'check')).toEqual(['해외 접속'])
  })

  it('구역 안에서 기한 지남(주황 숫자)이 먼저, 나머지는 등록 순서 그대로', () => {
    const v = todayZones([
      ok('action', 10, item('판정 대기', 1)),
      ok('action', 20, item('초기화 필요', 1)),
      ok('action', 50, item('정기 점검', 4, { numWarn: true })),
      ok('action', 60, item('주황이지만 0건', 0, { numWarn: true })),
    ])
    expect(labels(v, 'action')).toEqual(['정기 점검', '판정 대기', '초기화 필요', '주황이지만 0건'])
  })

  it('0건 항목도 모두 보인다(13-377 ①) — 모든 항목이 0건인 구역도 그대로', () => {
    const v = todayZones([ok('action', 10, item('판정 대기', 0)), ok('check', 45, item('해외 접속', 0)), ok('check', 60, item('시트 확인 필요', 0))])
    expect(labels(v, 'action')).toEqual(['판정 대기'])
    expect(labels(v, 'check')).toEqual(['해외 접속', '시트 확인 필요'])
  })

  it('권한 없음 · 기능 꺼짐(로더가 항목을 돌려주지 않음)은 보이지 않고, 항목이 없는 구역은 뺀다(13-377 ②)', () => {
    const v = todayZones([ok('action', 10, item('판정 대기', 0)), ok('check', 45), ok('check', 60)])
    expect(v.zones.map((z) => z.zone)).toEqual(['action'])
  })

  it('불러오지 못한 등록은 그 구역에 한 칸 — 나머지는 그대로', () => {
    const v = todayZones([ok('check', 45, item('해외 접속', 1)), { zone: 'check', order: 50, ok: false }, { zone: 'error', order: 55, ok: false }])
    expect(labels(v, 'check')).toEqual(['해외 접속', '!fail'])
    expect(v.errors).toEqual([])
  })

  it('외부 연동 오류는 항목이 아니라 이름만 등록 순서로 모은다', () => {
    const v = todayZones([ok('error', 62, item('교육', 1), item('임직원', 1)), ok('error', 55, item('PC 보안', 3)), ok('check', 45, item('해외 접속', 1))])
    expect(v.errors).toEqual(['PC 보안', '교육', '임직원'])
    expect(labels(v, 'check')).toEqual(['해외 접속'])
  })

  it('외부 연동 오류만 있으면 구역 없이 줄만', () => {
    const v = todayZones([ok('error', 55, item('클라우드', 3))])
    expect(v).toEqual({ zones: [], errors: ['클라우드'] })
  })

  it('한 구역 6개까지, 넘으면 앞 6개와 "+n" 의 n', () => {
    expect(zoneFold([1, 2, 3, 4, 5, 6])).toEqual({ head: [1, 2, 3, 4, 5, 6], more: 0 })
    expect(zoneFold([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({ head: [1, 2, 3, 4, 5, 6], more: 3 })
  })

  it('사유는 둘까지, 넘으면 "외 n"', () => {
    const more = (n: number) => `외 ${n}`
    expect(reasonsSub([], more)).toBeNull()
    expect(reasonsSub(['사람 없음'], more)).toBe('사람 없음')
    expect(reasonsSub(['사람 없음', '이메일 중복'], more)).toBe('사람 없음 · 이메일 중복')
    expect(reasonsSub(['퇴사자 사용', '책임자 퇴사', '연동에 없음'], more)).toBe('퇴사자 사용 · 책임자 퇴사 외 1')
  })

  it('0건이라 사유가 없으면 세는 사유 전체를 같은 규칙으로(13-377 ③)', () => {
    const more = (n: number) => `외 ${n}`
    expect(reasonsSub([], more, ['사람 없음', '이메일 중복'])).toBe('사람 없음 · 이메일 중복')
    expect(reasonsSub([], more, ['퇴사자 사용', '책임자 퇴사', '연동에 없음'])).toBe('퇴사자 사용 · 책임자 퇴사 외 1')
    expect(reasonsSub(['이메일 중복'], more, ['사람 없음', '이메일 중복'])).toBe('이메일 중복')
  })
})
