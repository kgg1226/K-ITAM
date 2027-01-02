import { describe, expect, it } from 'vitest'
import { CHANGE_PERIODS, RENEW_SOON_DAYS, changePeriod, pressedChangePeriods, quickPeriod, PERIOD_MAX_MONTHS, spanMonths, SOON_NEAR_DAYS, dayOf, daysLeftText, daysRemainText, daysRemainTone, kstDayOf, kstToday, periodProblem, relativeTime, shiftDays, readImportDay, readMonth } from './day'
import { common } from '@/core/locales/ko'

describe('dayOf · kstDayOf — 날짜 칸과 시각 칸을 가른다 (리뷰 01 R-8)', () => {
  it('dayOf 는 날짜 칸(UTC 자정 저장)을 그대로 자른다', () => {
    expect(dayOf(new Date('2026-11-07T00:00:00Z'))).toBe('2026-11-07')
    expect(dayOf(null)).toBeNull()
  })

  it('kstDayOf 는 시각 칸을 한국 날짜로 — 한국 01:00 은 UTC 로는 전날이다', () => {
    const at = new Date('2026-11-06T16:00:00Z') // 한국 2026-11-07 01:00
    expect(kstDayOf(at)).toBe('2026-11-07')
    expect(dayOf(at)).toBe('2026-11-06') // 이 차이가 R-8 이었다
  })

  it('kstDayOf 는 한국 하루의 끝까지 같은 날이다', () => {
    expect(kstDayOf(new Date('2026-11-06T15:00:00Z'))).toBe('2026-11-07') // 한국 00:00
    expect(kstDayOf(new Date('2026-11-07T14:59:59Z'))).toBe('2026-11-07') // 한국 23:59:59
    expect(kstDayOf(null)).toBeNull()
  })

  it('지금 시각의 kstDayOf 는 kstToday 와 같다', () => {
    const now = new Date()
    expect(kstDayOf(now)).toBe(kstToday(now))
  })
})

describe('달 — 월간 내보내기의 기간 (03-flows 15)', () => {
  it('이번 달은 한국 달력이다 — 한국 1일 08:00 은 UTC 로는 전달', async () => {
    const { kstPeriod } = await import('./day')
    expect(kstPeriod(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12') // 한국 12-01 08:30
    expect(kstPeriod(new Date('2026-11-30T14:59:59Z'))).toBe('2026-11') // 한국 11-30 23:59
  })

  it('앞뒤 달은 연도를 넘긴다', async () => {
    const { shiftPeriod } = await import('./day')
    expect(shiftPeriod('2027-01', -1)).toBe('2026-12')
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01')
    expect(shiftPeriod('2026-11', -12)).toBe('2025-11')
  })

  it('달의 시작은 한국 1일 00:00 — UTC 로는 전날 15:00', async () => {
    const { kstMonthStart } = await import('./day')
    expect(kstMonthStart('2026-11').toISOString()).toBe('2026-10-31T15:00:00.000Z')
  })

  it('이력 jsonb 의 날짜 글자를 날짜로', async () => {
    const { dayOfJson } = await import('./day')
    expect(dayOfJson('2027-03-31T00:00:00.000Z')).toBe('2027-03-31')
    expect(dayOfJson(null)).toBeNull()
    expect(dayOfJson('아님')).toBeNull()
    expect(dayOfJson(new Date('2027-03-31T00:00:00Z'))).toBe('2027-03-31')
  })
})

describe('보관 기간의 기준일 · 이틀 주기 (05-operations "보관 기간 정리 작업", 리뷰 01 R-14)', () => {
  it('n년 전 같은 날 — 연도만 바뀐다', async () => {
    const { shiftDayYears } = await import('./day')
    expect(shiftDayYears('2026-11-12', -3)).toBe('2023-11-12')
    expect(shiftDayYears('2026-11-12', -1)).toBe('2025-11-12')
    expect(shiftDayYears('2026-01-01', -1)).toBe('2025-01-01')
    expect(shiftDayYears('2026-12-31', 1)).toBe('2027-12-31')
  })

  it('2월 29일은 28일로 당긴다 — 3월 1일로 굴리면 하루치를 하루 일찍 지운다', async () => {
    const { shiftDayYears } = await import('./day')
    expect(shiftDayYears('2028-02-29', -1)).toBe('2027-02-28')
    expect(shiftDayYears('2028-02-29', -3)).toBe('2025-02-28')
    // 윤년에서 윤년으로는 그대로다.
    expect(shiftDayYears('2028-02-29', -4)).toBe('2024-02-29')
    expect(shiftDayYears('2027-02-28', 1)).toBe('2028-02-28')
  })

  it('그 날의 시작은 한국 00:00 이다 — UTC 로는 전날 15:00', async () => {
    const { kstDayStart, kstDayOf } = await import('./day')
    const start = kstDayStart('2023-11-12')
    expect(start.toISOString()).toBe('2023-11-11T15:00:00.000Z')
    // 시작 시각은 그 날에 속하고, 1ms 앞은 전날이다. 보관 기간 정리는 이 경계 앞만 지운다.
    expect(kstDayOf(start)).toBe('2023-11-12')
    expect(kstDayOf(new Date(start.getTime() - 1))).toBe('2023-11-11')
  })

  it('기간 거르기는 한국 날짜로 자른다 — 시작일 00:00 ~ 종료일 23:59:59.999(KST) (리뷰 R-32)', async () => {
    const { kstDayRange } = await import('./day')
    const r = kstDayRange('2026-11-26', '2026-11-26')!
    expect(r.gte!.toISOString()).toBe('2026-11-25T15:00:00.000Z')
    expect(r.lte!.toISOString()).toBe('2026-11-26T14:59:59.999Z')
    // 한쪽만 고르면 그쪽만 닫는다
    expect(kstDayRange('2026-11-26', '')).toEqual({ gte: new Date('2026-11-25T15:00:00.000Z') })
    expect(kstDayRange(undefined, '2026-12-31')).toEqual({ lte: new Date('2026-12-31T14:59:59.999Z') })
    // 비었거나 없는 날은 경계를 두지 않는다 — 주소창에 적은 글자로 조회가 깨지지 않는다
    expect(kstDayRange()).toBeNull()
    expect(kstDayRange('2026-02-30', 'abc')).toBeNull()
  })

  it('날짜 일련번호는 하루에 1씩 는다 — 달과 해를 넘어도 짝·홀이 번갈아 온다', async () => {
    const { dayIndex } = await import('./day')
    expect(dayIndex('1970-01-01')).toBe(0)
    expect(dayIndex('1970-01-02')).toBe(1)
    // 31일 → 1일, 12월 31일 → 1월 1일, 2월 28일 → 3월 1일. cron 의 날짜 칸으로는 이 셋에서 간격이 깨진다.
    expect(dayIndex('2026-11-01') - dayIndex('2026-10-31')).toBe(1)
    expect(dayIndex('2027-01-01') - dayIndex('2026-12-31')).toBe(1)
    expect(dayIndex('2027-03-01') - dayIndex('2027-02-28')).toBe(1)
    expect(dayIndex('2028-03-01') - dayIndex('2028-02-28')).toBe(2)
  })
})

describe('상대 시각 — 대시보드 "최근 변경"(screens.md "대시보드", 단계 U-7b)', () => {
  const now = new Date('2026-11-24T03:00:00Z') // KST 11-24 12:00
  const ago = (ms: number) => new Date(now.getTime() - ms)
  const MIN = 60_000
  it('1분 안은 "방금", 한 시간 안은 분', () => {
    expect(relativeTime(ago(30_000), now)).toBe('방금')
    expect(relativeTime(ago(10 * MIN), now)).toBe('10분 전')
    expect(relativeTime(ago(59 * MIN), now)).toBe('59분 전')
  })
  it('같은 날(KST)은 시간, 하루 전 날은 "어제" — 자정을 넘으면 몇 시간 전이어도 어제다', () => {
    expect(relativeTime(ago(3 * 60 * MIN), now)).toBe('3시간 전')
    const midnight = new Date('2026-11-23T15:30:00Z') // KST 11-24 00:30
    expect(relativeTime(new Date('2026-11-23T13:00:00Z'), midnight)).toBe('어제') // KST 11-23 22:00, 2시간 30분 전
    expect(relativeTime(new Date('2026-11-23T14:50:00Z'), midnight)).toBe('40분 전')
  })
  it('이레까지는 날수, 그 뒤는 날짜', () => {
    expect(relativeTime(new Date('2026-11-21T03:00:00Z'), now)).toBe('3일 전')
    expect(relativeTime(new Date('2026-11-17T01:00:00Z'), now)).toBe('7일 전')
    expect(relativeTime(new Date('2026-11-16T01:00:00Z'), now)).toBe('2026-11-16')
  })
})

describe('n일 앞뒤 — 로그인 이력 "최근 7일"(03-decisions 13-41)', () => {
  it('오늘 포함 7일의 첫날은 6일 앞이다 — 달 · 해 · 윤년을 넘긴다', () => {
    expect(shiftDays('2026-11-29', -6)).toBe('2026-11-23')
    expect(shiftDays('2026-12-03', -6)).toBe('2026-11-27')
    expect(shiftDays('2027-01-02', -6)).toBe('2026-12-27')
    expect(shiftDays('2028-03-01', -1)).toBe('2028-02-29')
    expect(shiftDays('2026-11-29', 0)).toBe('2026-11-29')
    expect(shiftDays('2026-11-29', 3)).toBe('2026-12-02')
  })
})

describe('남은 날 — 사건의 말을 앞에(03-decisions 13-68 · 13-104, 리뷰 R-49)', () => {
  const { renew, expire, grace } = common.dayEvent
  it('사건 셋 × 1 · 0 · −1 · 큰 수 — "D-n" 이 아니다', () => {
    expect([renew, expire, grace]).toEqual(['갱신', '만료', '유예 마감'])
    for (const e of [renew, expire, grace]) {
      expect(daysLeftText(e, 1)).toBe(`${e} 1일 전`)
      expect(daysLeftText(e, 0)).toBe(`오늘 ${e}`)
      expect(daysLeftText(e, -1)).toBe(`${e} 1일 지남`)
      expect(daysLeftText(e, 400)).toBe(`${e} 400일 전`)
      expect(daysLeftText(e, -400)).toBe(`${e} 400일 지남`)
      expect(daysLeftText(e, null)).toBe('')
    }
    expect(daysLeftText(renew, 31)).toBe('갱신 31일 전')
  })

  it('1년 넘게 지난 것도 날수 그대로 — 다른 말로 바꾸지 않는다(13-409 · 리뷰 R-362)', () => {
    expect(daysLeftText(expire, -366)).toBe('만료 366일 지남')
    expect(daysLeftText(expire, -802, 'bare')).toBe('802일 지남')
    expect(daysLeftText(expire, 400)).toBe('만료 400일 전')
  })

  it('사건의 말을 뺀 꼴(13-224) — 열 이름 · 줄 이름이 사건을 말하는 곳. 1 · 0 · −1 · 큰 수', () => {
    for (const e of [renew, expire, grace]) {
      expect(daysLeftText(e, 1, 'bare')).toBe('1일 전')
      expect(daysLeftText(e, 0, 'bare')).toBe('오늘')
      expect(daysLeftText(e, -1, 'bare')).toBe('1일 지남')
      expect(daysLeftText(e, 400, 'bare')).toBe('400일 전')
      expect(daysLeftText(e, -400, 'bare')).toBe('400일 지남')
      expect(daysLeftText(e, null, 'bare')).toBe('')
    }
    expect(daysLeftText(renew, 31, 'bare')).toBe('31일 전')
    expect(daysLeftText(expire, -366, 'bare')).toBe('366일 지남')
  })

  it('기본 꼴은 사건의 말이 있는 그대로 — 셋째 인자를 주지 않으면 13-104 꼴', () => {
    expect(daysLeftText(renew, 31)).toBe('갱신 31일 전')
    expect(daysLeftText(renew, 31, 'full')).toBe('갱신 31일 전')
    expect(daysLeftText(renew, 0, 'full')).toBe('오늘 갱신')
  })

  it('갱신 임박은 90일(13-103) — D-day 색 단계(60)와 다르다', () => {
    expect(RENEW_SOON_DAYS).toBe(90)
  })
})

describe('곧 만료의 남은 날 — "n일 남음 / n일 지남" 한 꼴, 0 은 "오늘"(03-decisions 13-193 ③)', () => {
  it('경계 — 1일 남음 · 오늘 · 1일 지남', () => {
    expect(daysRemainText(1)).toBe('1일 남음')
    expect(daysRemainText(0)).toBe('오늘')
    expect(daysRemainText(-1)).toBe('1일 지남')
    expect(daysRemainText(35)).toBe('35일 남음')
    expect(daysRemainText(-365)).toBe('365일 지남')
  })
  it('사건의 말(갱신 · 만료)을 붙이지 않는다 — 종류 꼬리표가 말한다', () => {
    for (const d of [-3, 0, 3]) expect(daysRemainText(d)).not.toMatch(/갱신|만료|전$/)
  })
  it('색 — 지남은 위험, 오늘부터 7일 안은 경고, 그 밖은 없음', () => {
    expect(SOON_NEAR_DAYS).toBe(7)
    expect(daysRemainTone(-1)).toBe('past')
    expect(daysRemainTone(0)).toBe('near')
    expect(daysRemainTone(7)).toBe('near')
    expect(daysRemainTone(8)).toBe('')
  })
})

describe('periodProblem — 내보내기 · 변경 이력이 같이 쓰는 기간 규칙(13-229, 리뷰 R-132)', () => {
  it('종료일이 시작일보다 앞서면 reversed, 같은 날 · 맞는 기간은 null, 빈 칸 · 없는 날은 missing', () => {
    expect(periodProblem({ from: '2026-12-31', to: '2026-01-01' })).toBe('reversed')
    expect(periodProblem({ from: '2026-12-10', to: '2026-12-10' })).toBeNull()
    expect(periodProblem({ from: '2026-01-01', to: '2026-12-31' })).toBeNull()
    expect(periodProblem({ from: '2026-12-01' })).toBe('missing')
    expect(periodProblem({ from: '2026-02-30', to: '2026-03-01' })).toBe('missing')
  })
})

describe('periodProblem — 월 칸과 1,200개월 상한(03-decisions 13-425 · 리뷰 R-382)', () => {
  const max = { maxMonths: PERIOD_MAX_MONTHS }
  it('같은 달은 맞는 기간이다', () => {
    expect(periodProblem({ from: '2027-06', to: '2027-06' }, max)).toBeNull()
  })
  it('종료 월이 시작 월보다 앞서면 reversed', () => {
    expect(periodProblem({ from: '2028-01', to: '2027-06' }, max)).toBe('reversed')
  })
  it('1,200개월까지는 맞고 1,201개월은 tooLong — 날짜 칸도 걸친 달 수로 센다', () => {
    expect(spanMonths('2026-01', '2125-12')).toBe(1200)
    expect(periodProblem({ from: '2026-01', to: '2125-12' }, max)).toBeNull()
    expect(periodProblem({ from: '2026-01', to: '2126-01' }, max)).toBe('tooLong')
    expect(periodProblem({ from: '2026-01-31', to: '2126-01-01' }, max)).toBe('tooLong')
    // 상한을 주지 않는 화면(변경 이력 등)은 길이를 보지 않는다
    expect(periodProblem({ from: '2026-01', to: '2126-01' })).toBeNull()
  })
  it('월 칸과 날짜 칸을 섞거나 없는 달이면 missing', () => {
    expect(periodProblem({ from: '2026-01', to: '2026-02-01' })).toBe('missing')
    expect(periodProblem({ from: '2026-13', to: '2027-01' })).toBe('missing')
  })
})

describe('변경 이력의 기간 버튼 넷 — 내보내기와 같은 계산(03-decisions 13-232, R-139)', () => {
  // 한국 날짜 2026-12-11 오후
  const dec = new Date('2026-12-11T05:00:00Z')
  // 한국 날짜 2027-01-01 오전 8시 — UTC 로는 아직 2026-12-31
  const jan1 = new Date('2026-12-31T23:00:00Z')
  // 한국 날짜 2028-03-31 — 지난달은 윤년 2월
  const mar = new Date('2028-03-31T03:00:00Z')

  it('순서는 이번 달 · 지난달 · 올해 · 전체 기간', () => {
    expect(CHANGE_PERIODS).toEqual(['thisMonth', 'lastMonth', 'thisYear', 'all'])
  })

  it('앞의 셋은 내보내기의 quickPeriod 와 같은 값, 전체 기간은 두 칸을 비운다', () => {
    for (const now of [dec, jan1, mar]) {
      for (const k of ['thisMonth', 'lastMonth', 'thisYear'] as const) expect(changePeriod(k, now)).toEqual(quickPeriod(k, now))
      expect(changePeriod('all', now)).toEqual({ from: '', to: '' })
    }
  })

  it('월말 · 연초 · 윤년 경계', () => {
    expect(changePeriod('thisMonth', dec)).toEqual({ from: '2026-12-01', to: '2026-12-11' })
    expect(changePeriod('lastMonth', dec)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(changePeriod('thisYear', dec)).toEqual({ from: '2026-01-01', to: '2026-12-11' })
    expect(changePeriod('lastMonth', jan1)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(changePeriod('thisYear', jan1)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    expect(changePeriod('lastMonth', mar)).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('선택 상태 — 두 날짜 칸과 같은 버튼, 처음(두 칸 없음)은 전체 기간, 직접 고친 기간은 없음', () => {
    expect(pressedChangePeriods({}, dec)).toEqual(['all'])
    expect(pressedChangePeriods({ from: '', to: '' }, dec)).toEqual(['all'])
    expect(pressedChangePeriods({ from: '2026-11-01', to: '2026-11-30' }, dec)).toEqual(['lastMonth'])
    expect(pressedChangePeriods({ from: '2026-12-01', to: '2026-12-11' }, dec)).toEqual(['thisMonth'])
    expect(pressedChangePeriods({ from: '2026-11-01', to: '2026-11-29' }, dec)).toEqual([])
    expect(pressedChangePeriods({ from: '2026-11-01' }, dec)).toEqual([])
    // 1월 1일에는 이번 달과 올해가 같은 기간 — 둘 다 선택(내보내기와 같은 비교)
    expect(pressedChangePeriods({ from: '2027-01-01', to: '2027-01-01' }, jan1)).toEqual(['thisMonth', 'thisYear'])
  })
})

describe('가져오기 날짜 칸 — 03-flows 14 "날짜 형식" · 리뷰 R-355', () => {
  it('세 구분 기호 · 한 자리 월 일 · 0시 시각을 받아 YYYY-MM-DD 로', () => {
    expect(readImportDay('2027-07-02')).toBe('2027-07-02')
    expect(readImportDay('2027/07/02')).toBe('2027-07-02')
    expect(readImportDay(' 2027.07.02 ')).toBe('2027-07-02')
    expect(readImportDay('2027-7-2')).toBe('2027-07-02')
    expect(readImportDay('2027/7/2')).toBe('2027-07-02')
    expect(readImportDay('2027-07-02 00:00')).toBe('2027-07-02')
    expect(readImportDay('2027-07-02 00:00:00')).toBe('2027-07-02')
    expect(readImportDay('2027/7/2 0:00')).toBe('2027-07-02')
  })
  it('0시가 아닌 시각 · 없는 날 · 다른 꼴은 null', () => {
    expect(readImportDay('2027-07-02 09:30')).toBeNull()
    expect(readImportDay('2027-07-02 00:00:01')).toBeNull()
    expect(readImportDay('2027-02-30')).toBeNull()
    expect(readImportDay('02/07/2027')).toBeNull()
    expect(readImportDay('2027-07')).toBeNull()
    expect(readImportDay('')).toBeNull()
  })
})

// 엑셀 · 구글 시트에서 저장한 대장의 날짜 표기(flows/integrity 14 "날짜 형식", 03-decisions 13-455 · 리뷰 R-423,
// docs/survey/csv-roundtrip-survey.md 8절의 인정 17 · 거절 17)
describe('날짜 한 칸의 해석 — 한국어 표기(리뷰 R-423)', () => {
  const ACCEPT = [
    '2026-12-01', '2026/12/1', '2026.12.01', '2026. 12. 1', '2026. 12. 01.', '2026.12.1.', '20261201', '2026년 12월 01일', '2026년 12월 1일',
    '2026년12월1일', '2026년 12월 1일 화요일', '2026. 12. 1. (화)', '2026-12-01 0:00', '2026-12-01 00:00:00', '2026-12-01T00:00:00',
    '2026-12-01 오전 12:00', '2026. 12. 1 오전 12:00:00',
  ]
  const REJECT = [
    '46357', '12월 01일', '26. 12. 1', '26-12-01', '12/1/2026', '2026-02-31', '20261301', '2026-12-01 09:00', '2026-12-01 오후 12:00',
    '2026-12-01 12:00', '2026. 12', '2026년 12월', '202612011', '2026-12-01-', 'Tuesday, December 1, 2026', '#N/A', '2026 12 1',
  ]
  it.each(ACCEPT)('인정 — %s', (v) => expect(readImportDay(v)).toBe('2026-12-01'))
  it.each(REJECT)('거절 — %s', (v) => expect(readImportDay(v)).toBeNull())
  it('월 칸은 일이 없는 같은 표기', () => {
    for (const v of ['2027/07', '2027-7', '202707', '2027. 7', '2027. 07.', '2027년 7월', '2027년7월']) expect(readMonth(v)).toBe('2027-07')
    for (const v of ['2027/13', '27/07', '2027년', '7월', '2027/07/02', '']) expect(readMonth(v)).toBeNull()
  })
})
