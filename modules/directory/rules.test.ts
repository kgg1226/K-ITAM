import { describe, expect, it } from 'vitest'
import { toResponse } from '@/core/http/respond'
import type { PersonStatus } from './dto'
import {
  CRITERIA_MAX, DEFAULT_CRITERIA, canChangeStatus, canMarkLeft, checkCriteria, criteriaOf, isCia, isDefaultCriteria, isGrade, isUpgrade,
  RETAIN_MONTHS, defaultRetainUntil, earliestRetainDay, isRetainTooEarly,
  keepEditOpen, regradeOutcome, retainUntilFrom, showRegradeLine, statusDenied,
} from './rules'

describe('등급', () => {
  it('1~3 만 등급이다', () => {
    expect(isGrade(1)).toBe(true)
    expect(isGrade(3)).toBe(true)
    expect(isGrade(0)).toBe(false)
    expect(isGrade(4)).toBe(false)
    expect(isGrade('2')).toBe(false)
  })

  it('세 축이 모두 등급이어야 CIA 다', () => {
    expect(isCia({ c: 1, i: 2, a: 3 })).toBe(true)
    expect(isCia({ c: 1, i: 2, a: 9 })).toBe(false)
  })

  it('합이 커지면 올라가는 방향이다', () => {
    expect(isUpgrade({ c: 1, i: 1, a: 1 }, { c: 3, i: 1, a: 1 })).toBe(true)
    expect(isUpgrade({ c: 3, i: 3, a: 3 }, { c: 1, i: 1, a: 1 })).toBe(false)
  })
})

describe('퇴사', () => {
  it('보유 자산이 있으면 퇴사로 바꿀 수 없다', () => {
    expect(canMarkLeft(0)).toBe(true)
    expect(canMarkLeft(1)).toBe(false)
  })

  it('퇴사에서 되돌아오는 길은 없다', () => {
    expect(canChangeStatus('ACTIVE', 'ON_LEAVE')).toBe(true)
    expect(canChangeStatus('ON_LEAVE', 'ACTIVE')).toBe(true)
    expect(canChangeStatus('LEFT', 'ACTIVE')).toBe(false)
    expect(canChangeStatus('ACTIVE', 'ACTIVE')).toBe(false)
  })

  it('파기 예정일은 퇴사일에 보유기간을 더한 날이다', () => {
    expect(retainUntilFrom(new Date('2026-03-31T00:00:00Z'), 12)).toBe('2027-03-31')
    // 1월 31일 + 1개월이 3월로 굴러가지 않는다
    expect(retainUntilFrom(new Date('2026-01-31T00:00:00Z'), 1)).toBe('2026-02-28')
  })

  it('퇴사 칸이 채워 여는 날 · 서버 기본값은 오늘 + 12개월 하나다(03-decisions 13-172 ②, R-79)', () => {
    expect(RETAIN_MONTHS).toBe(12)
    expect(defaultRetainUntil('2026-12-03')).toBe('2027-12-03')
    // 윤일에 퇴사하면 다음 해 2월의 마지막 날 — 3월로 굴러가지 않는다
    expect(defaultRetainUntil('2028-02-29')).toBe('2029-02-28')
  })

  it('파기 예정일의 가장 이른 날은 내일이다 — 달 · 해가 바뀌어도', () => {
    expect(earliestRetainDay('2026-12-03')).toBe('2026-12-04')
    expect(earliestRetainDay('2026-11-30')).toBe('2026-12-01')
    expect(earliestRetainDay('2026-12-31')).toBe('2027-01-01')
  })

  it('내일보다 이른 날 · 오늘은 거부하고 내일은 받는다(R-79)', () => {
    const today = '2026-12-03'
    expect(isRetainTooEarly('2020-01-01', today)).toBe(true)
    expect(isRetainTooEarly('2026-12-02', today)).toBe(true)
    expect(isRetainTooEarly('2026-12-03', today)).toBe(true)
    expect(isRetainTooEarly('2026-12-04', today)).toBe(false)
    expect(isRetainTooEarly(defaultRetainUntil(today), today)).toBe(false)
    // 해가 바뀌는 날 — 12월 31일의 내일은 1월 1일
    expect(isRetainTooEarly('2026-12-31', '2026-12-31')).toBe(true)
    expect(isRetainTooEarly('2027-01-01', '2026-12-31')).toBe(false)
  })
})

describe('CIA 점수 기준 문구(03-decisions 7-7, 단계 U-8)', () => {
  it('저장값이 비거나 모양이 어긋나면 칸마다 기본 문구로 채운다', () => {
    expect(criteriaOf(null)).toEqual(DEFAULT_CRITERIA)
    const one = criteriaOf({ a: { '3': ' 결제 불가 ', '2': '', x: 'y' }, c: 'oops' })
    expect(one.a['3']).toBe('결제 불가')
    expect(one.a['2']).toBe(DEFAULT_CRITERIA.a['2'])
    expect(one.c).toEqual(DEFAULT_CRITERIA.c)
  })
  it('빈 칸 · 120자 넘는 칸은 그 칸 이름과 함께 막는다', () => {
    const empty = { ...DEFAULT_CRITERIA, i: { ...DEFAULT_CRITERIA.i, '1': '  ' } }
    expect(checkCriteria(empty)).toBe('I 무결성 · 1점 (낮음) 칸이 비었습니다.')
    const long = { ...DEFAULT_CRITERIA, c: { ...DEFAULT_CRITERIA.c, meaning: 'ㄱ'.repeat(CRITERIA_MAX + 1) } }
    expect(checkCriteria(long)).toBe(`C 기밀성 · 뜻 칸은 ${CRITERIA_MAX}자까지입니다.`)
    expect(checkCriteria({ ...DEFAULT_CRITERIA, c: { ...DEFAULT_CRITERIA.c, meaning: 'ㄱ'.repeat(CRITERIA_MAX) } })).toBeNull()
  })
  it('기본 문구와 같으면 기본으로 본다', () => {
    expect(isDefaultCriteria(DEFAULT_CRITERIA)).toBe(true)
    expect(isDefaultCriteria({ ...DEFAULT_CRITERIA, a: { ...DEFAULT_CRITERIA.a, '3': '다름' } })).toBe(false)
  })
})

describe('임직원 상태를 바꿀 수 없을 때의 문장(리뷰 50) — 화면의 말, 영문 상태 코드 없음', () => {
  const ALL: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']
  const text = async (from: PersonStatus, to: PersonStatus) => {
    const res = toResponse(statusDenied(from, to))
    expect(res.status).toBe(409)
    return ((await res.json()) as { message: string }).message
  }

  it('막히는 모든 짝이 409 이고, 문장에 영문 대문자 코드([A-Z_]{3,})가 없다', async () => {
    let seen = 0
    for (const from of ALL) {
      for (const to of ALL) {
        if (canChangeStatus(from, to)) continue
        seen++
        const m = await text(from, to)
        expect(m, `${from}→${to}`).not.toMatch(/[A-Z_]{3,}/)
        expect(m).toMatch(/[가-힣]/)
      }
    }
    expect(seen).toBe(5) // 같은 상태 셋 + 퇴사에서 나가는 둘
  })

  it('그 상태로 바꿀 수 있는 상태와 지금 상태를 말한다 — 퇴사는 "퇴사 되돌리기" 를 가리킨다', async () => {
    expect(await text('ON_LEAVE', 'ON_LEAVE')).toBe('재직인 사람만 휴직으로 바꿀 수 있습니다. 지금 상태는 휴직입니다.')
    expect(await text('ACTIVE', 'ACTIVE')).toBe('휴직인 사람만 재직으로 돌릴 수 있습니다. 지금 상태는 재직입니다.')
    expect(await text('LEFT', 'ACTIVE')).toContain('퇴사 되돌리기')
  })
})

// 사람 등급 이어 갱신 줄(03-decisions 13-158, 리뷰 102) — 줄이 보이려면 버전 충돌로 건너뛴 자산이 있어야 해 e2e 로 만들기 어렵다.
// 화면 조각이 기대는 판정을 여기서 본다
describe('사람 등급 이어 갱신 줄(13-158)', () => {
  it('저장 응답 — 건너뛴 것이 있을 때만 남은 수를 다시 센다', () => {
    expect(regradeOutcome({ regraded: 3, skipped: 2 })).toEqual({ regraded: 3, checkPending: true })
    expect(regradeOutcome({ regraded: 3, skipped: 0 })).toEqual({ regraded: 3, checkPending: false })
    expect(regradeOutcome({})).toEqual({ regraded: 0, checkPending: false })
  })

  it('고친 것이나 남은 것이 있으면 정보 수정 칸을 닫지 않는다', () => {
    expect(keepEditOpen(0, 0)).toBe(false)
    expect(keepEditOpen(4, 0)).toBe(true)
    expect(keepEditOpen(0, 2)).toBe(true)
  })

  it('상세의 줄 — 이어 갱신할 수 있는 사람에게, 남은 것이 있을 때만', () => {
    expect(showRegradeLine(true, 5)).toBe(true)
    expect(showRegradeLine(true, 0)).toBe(false)
    expect(showRegradeLine(true, null)).toBe(false)
    expect(showRegradeLine(true, undefined)).toBe(false)
    expect(showRegradeLine(false, 5)).toBe(false)
  })
})
