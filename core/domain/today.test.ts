import { describe, expect, it } from 'vitest'
import { reasonsSub, todayWorthShowing, todayZones, zoneFold, type TodayCell, type TodayItem, type TodayLoaded } from './today'

const item = (label: string, count: number, more: Partial<TodayItem> = {}): TodayItem => ({ label, count, sub: '-', href: '/x', ...more })
const ok = (zone: TodayLoaded['zone'], order: number, ...items: TodayItem[]): TodayLoaded => ({ zone, order, ok: true, items })
const labels = (v: ReturnType<typeof todayZones>, zone: 'action' | 'check') =>
  v.zones.find((z) => z.zone === zone)?.cells.map((c) => (c.kind === 'item' ? c.item.label : '!fail'))

describe('오늘 할 일 구역 나누기(13-376 · 13-377 · 13-378 · 리뷰 R-308 · R-309 · R-310)', () => {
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

  it('건수가 있는 항목이 0건보다 앞 — 불러오지 못한 칸도 0건보다 앞(13-378 ①)', () => {
    const v = todayZones([
      ok('action', 10, item('판정 대기', 0)),
      ok('action', 20, item('초기화 필요', 0)),
      { zone: 'action', order: 45, ok: false },
      ok('action', 50, item('정기 점검', 14, { numWarn: true })),
      ok('action', 60, item('보안 업데이트 미적용', 12)),
    ])
    expect(labels(v, 'action')).toEqual(['정기 점검', '!fail', '보안 업데이트 미적용', '판정 대기', '초기화 필요'])
  })

  it('0건 항목을 빼지 않는다 — 접을 뿐이라 펼치면 모두 있다(13-378 ②)', () => {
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

  describe('접기 — 0건 항목은 자리가 남아도, 나머지는 6개를 넘으면(13-376 ⑥ · 13-378 ②)', () => {
    const some = (n: number, count: number): TodayCell[] => Array.from({ length: n }, (_, i) => ({ kind: 'item', item: item(`${count}-${i}`, count) }))

    it('0건이 없고 6개까지면 접지 않는다', () => {
      expect(zoneFold(some(6, 1))).toEqual({ head: some(6, 1), more: 0, zeroOnly: false })
    })
    it('자리가 남아도 0건은 접는다 — 접힌 것이 모두 0건', () => {
      expect(zoneFold([...some(2, 3), ...some(5, 0)])).toEqual({ head: some(2, 3), more: 5, zeroOnly: true })
    })
    it('모두 0건이면 보이는 칸이 없다', () => {
      expect(zoneFold(some(8, 0))).toEqual({ head: [], more: 8, zeroOnly: true })
    })
    it('건수가 있는 항목이 6개를 넘으면 그것도 접는다 — 할 일이 접혀 있으므로 0건만이 아니다', () => {
      expect(zoneFold([...some(8, 1), ...some(3, 0)])).toEqual({ head: some(8, 1).slice(0, 6), more: 5, zeroOnly: false })
    })
    it('불러오지 못한 칸은 접지 않는다', () => {
      expect(zoneFold([{ kind: 'fail' }, ...some(1, 0)])).toEqual({ head: [{ kind: 'fail' }], more: 1, zeroOnly: true })
    })
  })

  it('사유는 둘까지, 넘으면 "외 n"', () => {
    const more = (n: number) => `외 ${n}`
    expect(reasonsSub([], more)).toBeNull()
    expect(reasonsSub(['사람 없음'], more)).toBe('사람 없음')
    expect(reasonsSub(['사람 없음', '이메일 중복'], more)).toBe('사람 없음 · 이메일 중복')
    expect(reasonsSub(['퇴사자 사용', '관리 책임자 퇴사', '연동에 없음'], more)).toBe('퇴사자 사용 · 관리 책임자 퇴사 외 1')
  })

  it('0건이라 사유가 없으면 세는 사유 전체를 같은 규칙으로(13-377 ③)', () => {
    const more = (n: number) => `외 ${n}`
    expect(reasonsSub([], more, ['사람 없음', '이메일 중복'])).toBe('사람 없음 · 이메일 중복')
    expect(reasonsSub([], more, ['퇴사자 사용', '관리 책임자 퇴사', '연동에 없음'])).toBe('퇴사자 사용 · 관리 책임자 퇴사 외 1')
    expect(reasonsSub(['이메일 중복'], more, ['사람 없음', '이메일 중복'])).toBe('이메일 중복')
  })
})

// 시작 순서가 보이는 동안의 오늘 할 일(screens/lifecycle-dashboard "시작 순서", 03-decisions 13-396 · 리뷰 R-342)
describe('시작 순서가 보이는 동안 — 건수가 있는 항목이나 오류 줄이 있을 때만 그린다', () => {
  const item = (count: number): TodayItem => ({ label: '정기 점검', count, sub: '집계 기준', href: '/x' })
  it('0건 항목 · 불러오지 못한 칸만 있으면 그리지 않는다', () => {
    expect(todayWorthShowing(todayZones([
      { zone: 'action', order: 1, ok: true, items: [item(0)] },
      { zone: 'check', order: 2, ok: false },
    ]))).toBe(false)
  })
  it('1건 이상인 항목이 있으면 그린다', () => {
    expect(todayWorthShowing(todayZones([{ zone: 'check', order: 1, ok: true, items: [item(0), item(1)] }]))).toBe(true)
  })
  it('외부 연동 오류 줄이 있으면 그린다', () => {
    expect(todayWorthShowing(todayZones([{ zone: 'error', order: 1, ok: true, items: [{ ...item(1), label: 'PC 보안' }] }]))).toBe(true)
  })
})
