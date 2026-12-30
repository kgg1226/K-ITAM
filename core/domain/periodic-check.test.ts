import { describe, expect, it } from 'vitest'
import {
  elapsedMinutes, elapsedText, itemsOutcome, CHECK_VIA_TASK, auditCompletesCheck, isCheckVia,
  CHECK_TASKS, checkCycleOf, checkTargetAfterAbsent, periodStartDay, checkMemoError, checkRowRank, checkTarget, checkTargetSince, checkTargetSinceInstall, firstPeriodSinceInstall, nextPeriod, CHECK_CYCLES, currentPeriod, isCheckDue, isStoredCheckTask, periodDeadline, periodLabel, previousPeriod,
} from './periodic-check'
import { CHANGE_ENUM_WORDS } from './change-words'
import { common } from '@/core/locales/ko'

// 03-flows 26 "대상 기간 · 기한" · "기한 지남" — 한국 날짜(부르는 쪽이 kstToday 로 넘긴다)
describe('정기 점검 — 대상 기간 · 기한(03-flows 26)', () => {
  it('업무 열과 주기 — 매월 셋(서버 OS 업데이트 R-264) · 분기 다섯(반출입 이력 점검 R-194 · 공개 서버 점검 R-271 · 보안시스템 정책 검토 R-266 · 보호설비 점검 R-269 · 보호구역 작업 기록 검토 R-276) · 연 1회 열(구성도 현행화 R-191 · 운영 권한 목록 확인 R-224 · 교육 이수 확인 R-238 · 도입 소프트웨어 재검토 R-239 · 주요 직무자 재검토 R-255 · 재해 복구 테스트 R-256 · 설치 위치 현행화 R-268) · 보조저장매체 실태 점검은 설정(기본 반기, R-193) · 반기 계정 검토(R-197) · 직무 분리 보완 검토(R-270) · 보안 위반 조치 검토(R-277) · 연 1회 사고 대응 모의훈련(R-289), 로그 점검만 log_review', () => {
    expect(CHECK_TASKS).toHaveLength(29)
    const by = (c: string) => CHECK_TASKS.filter((t) => checkCycleOf(t) === c)
    expect(by('MONTHLY')).toEqual(['LOG_REVIEW', 'MONTHLY_EXPORT', 'SERVER_OS_UPDATE'])
    expect(by('QUARTERLY')).toEqual(['RESTORE_REHEARSAL', 'CLOUD_REVIEW', 'CARRY_REVIEW', 'PUBLIC_SERVER_REVIEW', 'SECURITY_SYSTEM_REVIEW', 'PROTECTIVE_EQUIPMENT_REVIEW', 'WORKPLACE_REVIEW', 'INTERNET_CONTROL_REVIEW', 'SITE_WORK_REVIEW'])
    expect(by('HALF')).toEqual(['REMOVABLE_MEDIA_REVIEW', 'ACCOUNT_REVIEW', 'SEGREGATION_REVIEW', 'WIRELESS_REVIEW', 'VIOLATION_REVIEW'])
    expect(by('YEARLY')).toEqual(['ASSET_AUDIT', 'PERMISSION_REVIEW', 'SECRET_ROTATION', 'NETWORK_MAP_REVIEW', 'OPS_ACCESS_REVIEW', 'TRAINING_REVIEW', 'SOFTWARE_REVIEW', 'KEY_ROLE_REVIEW', 'DR_TEST', 'INSTALL_LOCATION_REVIEW', 'VENDOR_SECURITY_REVIEW', 'INCIDENT_DRILL_REVIEW'])
    // 운영 권한 목록 확인(R-224) — 대상 기간은 다른 연 1회 줄과 같은 꼴, 확인 대상 넷은 줄 글자가 아니라 title
    expect(checkTarget(checkCycleOf('OPS_ACCESS_REVIEW'), '2026-12-19', new Set())).toEqual({ period: '2025', deadline: '2025-12-31', overdue: true })
    expect(checkTarget(checkCycleOf('OPS_ACCESS_REVIEW'), '2026-12-19', new Set(['2025']))).toEqual({ period: '2026', deadline: '2026-12-31', overdue: false })
    expect(periodLabel('2026')).toBe('2026')
    expect(common.checks.taskTitle.OPS_ACCESS_REVIEW).toBe('확인 대상 · AWS · GitHub · 서버 접속 · 최고 관리자')
    expect(common.checks.link.OPS_ACCESS_REVIEW).toBe(common.checks.link.PERMISSION_REVIEW)
    // 설정 주기(13-255) — 분기 · 반기 · 연 1회. 다른 업무는 설정과 무관하다
    expect(checkCycleOf('REMOVABLE_MEDIA_REVIEW', 'QUARTER')).toBe('QUARTERLY')
    expect(checkCycleOf('REMOVABLE_MEDIA_REVIEW', 'HALF')).toBe('HALF')
    expect(checkCycleOf('REMOVABLE_MEDIA_REVIEW', 'YEAR')).toBe('YEARLY')
    expect(checkCycleOf('CLOUD_REVIEW', 'YEAR')).toBe('QUARTERLY')
    expect(isStoredCheckTask('LOG_REVIEW')).toBe(false)
    expect(isStoredCheckTask('CLOUD_REVIEW')).toBe(true)
    expect(isStoredCheckTask('NOPE')).toBe(false)
    // 탭의 업무 이름 = 변경 이력의 말(06-glossary "상태값" PeriodicCheckTask) — 로그 점검은 대상 종류 log_review 의 말
    const { LOG_REVIEW, ...stored } = common.checks.task
    expect(stored).toEqual(CHANGE_ENUM_WORDS.PeriodicCheckTask)
    expect(LOG_REVIEW).toBe('로그 점검')
  })

  it('매월 — 지난달분, 1월이면 지난해 12월. 기한은 다음 달 10일(12월분은 이듬해 1월 10일)', () => {
    expect(currentPeriod('MONTHLY', '2026-12-17')).toBe('2026-11')
    expect(currentPeriod('MONTHLY', '2027-01-01')).toBe('2026-12')
    expect(periodDeadline('MONTHLY', '2026-11')).toBe('2026-12-10')
    expect(periodDeadline('MONTHLY', '2026-12')).toBe('2027-01-10')
    expect(previousPeriod('MONTHLY', '2026-01')).toBe('2025-12')
  })

  it('분기 · 반기 · 연 1회 — 이번 기간, 기한은 마지막 날(월말 · 분기 경계 · 12월 31일)', () => {
    expect(currentPeriod('QUARTERLY', '2026-03-31')).toBe('2026-Q1')
    expect(currentPeriod('QUARTERLY', '2026-04-01')).toBe('2026-Q2')
    expect(currentPeriod('QUARTERLY', '2026-12-31')).toBe('2026-Q4')
    expect(periodDeadline('QUARTERLY', '2026-Q1')).toBe('2026-03-31')
    expect(periodDeadline('QUARTERLY', '2026-Q2')).toBe('2026-06-30')
    expect(periodDeadline('QUARTERLY', '2026-Q3')).toBe('2026-09-30')
    expect(periodDeadline('QUARTERLY', '2026-Q4')).toBe('2026-12-31')
    expect(previousPeriod('QUARTERLY', '2026-Q1')).toBe('2025-Q4')
    expect(currentPeriod('HALF', '2026-06-30')).toBe('2026-H1')
    expect(currentPeriod('HALF', '2026-07-01')).toBe('2026-H2')
    expect(periodDeadline('HALF', '2026-H1')).toBe('2026-06-30')
    expect(previousPeriod('HALF', '2026-H1')).toBe('2025-H2')
    // 보조저장매체 실태 점검(R-193) — 반기 기한은 반기 마지막 날, 앞 반기가 미완료면 그 반기가 기한 지남
    expect(periodDeadline('HALF', '2026-H2')).toBe('2026-12-31')
    expect(checkTarget('HALF', '2026-12-17', new Set())).toEqual({ period: '2026-H1', deadline: '2026-06-30', overdue: true })
    expect(checkTarget('HALF', '2026-12-17', new Set(['2026-H1']))).toEqual({ period: '2026-H2', deadline: '2026-12-31', overdue: false })
    expect(currentPeriod('YEARLY', '2026-12-31')).toBe('2026')
    expect(periodDeadline('YEARLY', '2026')).toBe('2026-12-31')
    expect(previousPeriod('YEARLY', '2027')).toBe('2026')
  })

  it('기한 지남 — 분기는 바로 앞 기간이 미완료면 그 기간, 마치면 이번 기간으로 넘어간다', () => {
    const today = '2026-12-17'
    expect(checkTarget('QUARTERLY', today, new Set())).toEqual({ period: '2026-Q3', deadline: '2026-09-30', overdue: true })
    expect(checkTarget('QUARTERLY', today, new Set(['2026-Q3']))).toEqual({ period: '2026-Q4', deadline: '2026-12-31', overdue: false })
    // 두 기간 앞은 묻지 않는다 — 앞 기간이 끝났으면 그 앞이 비어 있어도 이번 기간
    expect(checkTarget('QUARTERLY', today, new Set(['2026-Q3'])).period).toBe('2026-Q4')
    // 연 1회 — 12월 31일까지는 올해, 이듬해 1월 1일부터 지난해가 미완료면 기한 지남
    expect(checkTarget('YEARLY', '2026-12-31', new Set(['2025']))).toEqual({ period: '2026', deadline: '2026-12-31', overdue: false })
    expect(checkTarget('YEARLY', '2027-01-01', new Set(['2025']))).toEqual({ period: '2026', deadline: '2026-12-31', overdue: true })
    expect(checkTarget('YEARLY', '2027-01-01', new Set(['2026'])).overdue).toBe(false)
  })

  it('기한 지남 — 매월은 지난달 하나, 10일까지는 미완료 · 11일부터 기한 지남, 그 앞 달은 묻지 않는다', () => {
    expect(checkTarget('MONTHLY', '2026-12-10', new Set())).toEqual({ period: '2026-11', deadline: '2026-12-10', overdue: false })
    expect(checkTarget('MONTHLY', '2026-12-11', new Set())).toEqual({ period: '2026-11', deadline: '2026-12-10', overdue: true })
    expect(checkTarget('MONTHLY', '2026-12-11', new Set(['2026-11'])).overdue).toBe(false)
    expect(checkTarget('MONTHLY', '2027-01-11', new Set()).period).toBe('2026-12')
  })

  it('화면의 대상 기간 — 2026/11 · 2026 4분기 · 2026 하반기 · 2026', () => {
    expect(periodLabel('2026-11')).toBe('2026/11')
    expect(periodLabel('2026-Q4')).toBe('2026 4분기')
    expect(periodLabel('2026-H2')).toBe('2026 하반기')
    expect(periodLabel('2026')).toBe('2026')
  })

  it('메모 — 이상 있음이면 필수, 500자까지(공백만은 빈 값)', () => {
    expect(checkMemoError('OK', '')).toBeNull()
    expect(checkMemoError('ISSUE', '   ')).toBe('required')
    expect(checkMemoError('ISSUE', '조치함')).toBeNull()
    expect(checkMemoError('OK', 'a'.repeat(501))).toBe('tooLong')
  })
})

describe('기능을 다시 켠 뒤의 줄(03-flows 37 "켜기" · 리뷰 R-287)', () => {
  const none = new Set<string>()
  it('켠 기록이 없으면 그대로', () => {
    expect(checkTargetSince('YEARLY', '2026-03-01', none, null)).toEqual(checkTarget('YEARLY', '2026-03-01', none))
  })
  it('연 1회 — 지난해가 꺼진 동안 끝났으면 올해로 넘어가고 기한 지남이 아니다', () => {
    expect(checkTargetSince('YEARLY', '2026-03-01', none, '2026-02-10')).toMatchObject({ period: '2026', overdue: false })
    // 지난해 안에 켰으면 지난해를 묻는다
    expect(checkTargetSince('YEARLY', '2026-03-01', none, '2025-06-01')).toMatchObject({ period: '2025', overdue: true })
  })
  it('매월 — 지난달이 꺼진 동안 끝났으면 줄이 없다, 다음 달부터 생긴다', () => {
    expect(checkTargetSince('MONTHLY', '2026-03-05', none, '2026-03-02')).toBeNull()
    expect(checkTargetSince('MONTHLY', '2026-04-05', none, '2026-03-02')).toMatchObject({ period: '2026-03' })
  })
})

describe('대시보드 원 · 줄 순서(03-flows 26 · 13-326 · 리뷰 R-278)', () => {
  const row = (deadline: string, over = false, done: unknown = null) => ({ deadline, overdue: over, done })
  it('기한까지 14일 이하인 미완료만 센다 — 15일 남으면 세지 않는다', () => {
    expect(isCheckDue(row('2026-12-31'), '2026-12-17')).toBe(true)
    expect(isCheckDue(row('2026-12-31'), '2026-12-16')).toBe(false)
    expect(isCheckDue(row('2027-01-10'), '2026-12-27')).toBe(true) // 해를 넘는 날수
  })
  it('기한 지남은 늘 세고, 완료는 세지 않는다', () => {
    expect(isCheckDue(row('2026-09-30', true), '2026-12-01')).toBe(true)
    expect(isCheckDue(row('2026-12-31', false, { day: '2026-12-01' }), '2026-12-30')).toBe(false)
  })
  it('기한 지남 → 미완료 → 완료', () => {
    expect([row('x', false, {}), row('x'), row('x', true)].map(checkRowRank)).toEqual([2, 1, 0])
  })
})

describe('다음 기간부터(03-decisions 13-346 ③ · 리뷰 R-278)', () => {
  it('기간 첫날 — 매월 · 분기 · 반기 · 연 1회', () => {
    expect(periodStartDay('MONTHLY', '2026-11')).toBe('2026-11-01')
    expect(periodStartDay('QUARTERLY', '2026-Q3')).toBe('2026-07-01')
    expect(periodStartDay('HALF', '2026-H2')).toBe('2026-07-01')
    expect(periodStartDay('YEARLY', '2026')).toBe('2026-01-01')
  })

  it('없다고 본 날 뒤에 시작한 기간은 그대로, 같은 기간 안이면 줄 없음, 앞 기간이 기한 지남이면 지금 기간으로 넘어간다', () => {
    const none = new Set<string>()
    // 2026-12-17 에 없다고 봄 — 같은 반기(하반기) 안이면 줄 없음
    expect(checkTargetAfterAbsent('HALF', '2026-12-20', none, checkTarget('HALF', '2026-12-20', none), '2026-12-17')).toBeNull()
    // 다음 반기 첫날 — 앞 반기(기한 지남)를 떠안지 않고 2027 상반기
    expect(checkTargetAfterAbsent('HALF', '2027-01-01', none, checkTarget('HALF', '2027-01-01', none), '2026-12-17'))
      .toEqual({ period: '2027-H1', deadline: '2027-06-30', overdue: false })
    // 오래전에 없다고 봄 — 그대로(기한 지남 포함)
    const t = checkTarget('HALF', '2027-01-01', none)
    expect(checkTargetAfterAbsent('HALF', '2027-01-01', none, t, '2026-06-30')).toEqual(t)
    // 매월 — 12월에 없다고 보면 12월분(1월에 점검)은 없고, 1월분(2월에 점검)부터
    expect(checkTargetAfterAbsent('MONTHLY', '2027-01-05', none, checkTarget('MONTHLY', '2027-01-05', none), '2026-12-17')).toBeNull()
    expect(checkTargetAfterAbsent('MONTHLY', '2027-02-05', none, checkTarget('MONTHLY', '2027-02-05', none), '2026-12-17')).toMatchObject({ period: '2027-01' })
  })
})

describe('자산마다 결과 — 보안시스템 정책 검토(13-314 · 리뷰 R-266)', () => {
  it('한 줄이라도 이상 있음이면 전체 이상 있음, 이상 있음 줄은 메모가 있어야 한다', () => {
    expect(itemsOutcome([])).toEqual({ result: 'OK' })
    expect(itemsOutcome([{ assetId: 'a', result: 'OK', memo: '' }, { assetId: 'b', result: 'OK', memo: '' }])).toEqual({ result: 'OK' })
    expect(itemsOutcome([{ assetId: 'a', result: 'OK', memo: '' }, { assetId: 'b', result: 'ISSUE', memo: '규칙 2건' }])).toEqual({ result: 'ISSUE' })
    expect(itemsOutcome([{ assetId: 'a', result: 'ISSUE', memo: '  ' }])).toEqual({ bad: 'a', why: 'required' })
    expect(itemsOutcome([{ assetId: 'a', result: 'OK', memo: 'x'.repeat(10_000) }])).toEqual({ bad: 'a', why: 'tooLong' })
  })
})

describe('사고 대응 모의훈련 걸린 시간(03-flows 26 · 리뷰 R-289)', () => {
  it('신고부터 판정까지 분 — 내림, 거꾸로면 0', () => {
    const at = (s: string) => new Date(`2026-12-25T${s}+09:00`)
    expect(elapsedMinutes(at('09:00:00'), at('12:20:59'))).toBe(200)
    expect(elapsedMinutes(at('09:00:00'), at('09:00:59'))).toBe(0)
    expect(elapsedMinutes(at('10:00:00'), at('09:00:00'))).toBe(0)
  })
  it('"3시간 20분" 꼴 — 1분 미만 · 분만 · 시간만', () => {
    expect(elapsedText(200)).toBe('3시간 20분')
    expect(elapsedText(0)).toBe('1분 미만')
    expect(elapsedText(45)).toBe('45분')
    expect(elapsedText(120)).toBe('2시간')
    expect(elapsedText(1500)).toBe('25시간')
  })
})

// 03-flows 26 "자동 완료"(13-385 · 리뷰 R-317)
describe('정기 점검 — 자동 완료의 출처와 회차 마감 조건', () => {
  it('출처 셋이 각자의 업무 하나에 대응하고, 그 밖의 값은 출처가 아니다', () => {
    expect(CHECK_VIA_TASK).toEqual({ AUDIT: 'ASSET_AUDIT', NETWORK_MAP: 'NETWORK_MAP_REVIEW', TRAINING_IMPORT: 'TRAINING_REVIEW' })
    expect(Object.values(CHECK_VIA_TASK).every(isStoredCheckTask)).toBe(true)
    expect(['AUDIT', 'NETWORK_MAP', 'TRAINING_IMPORT'].every(isCheckVia)).toBe(true)
    expect([null, 'import', 'audit', 'toString', 1].some(isCheckVia)).toBe(false)
  })
  it('회차 마감은 대상 1대 이상 · 미확인 0대일 때만', () => {
    expect([auditCompletesCheck(3, 0), auditCompletesCheck(3, 1), auditCompletesCheck(0, 0)]).toEqual([true, false, false])
  })
  it('화면 title 은 출처마다 하나씩 있다', () => {
    expect(Object.keys(common.checks.auto.title).sort()).toEqual(Object.keys(CHECK_VIA_TASK).sort())
    expect(common.checks.auto.title.AUDIT('2026/12/29')).toBe('실사 회차 마감으로 기록 · 2026/12/29')
  })
})

// 03-flows 26 "설치한 날" — 설치 전 기간을 "기한 지남" 으로 세지 않는다(03-decisions 13-395 · 리뷰 R-341)
describe('정기 점검 — 설치한 날부터(13-395)', () => {
  const none = new Set<string>()

  it('다음 기간 — 해 · 분기 · 반기 · 달의 경계를 넘는다', () => {
    expect(nextPeriod('MONTHLY', '2026-12')).toBe('2027-01')
    expect(nextPeriod('MONTHLY', '2026-03')).toBe('2026-04')
    expect(nextPeriod('QUARTERLY', '2026-Q4')).toBe('2027-Q1')
    expect(nextPeriod('HALF', '2026-H1')).toBe('2026-H2')
    expect(nextPeriod('HALF', '2026-H2')).toBe('2027-H1')
    expect(nextPeriod('YEARLY', '2026')).toBe('2027')
    for (const c of CHECK_CYCLES) expect(previousPeriod(c, nextPeriod(c, currentPeriod(c, '2026-05-15')))).toBe(currentPeriod(c, '2026-05-15'))
  })

  it('첫 대상 기간 — 1월 5일 · 6월 20일 · 12월 30일, 기한까지 14일 이하이면 다음 기간. 매월은 설치한 달의 점검', () => {
    const first = (day: string) => CHECK_CYCLES.map((c) => firstPeriodSinceInstall(c, day))
    expect(first('2026-01-05')).toEqual(['2026-01', '2026-Q1', '2026-H1', '2026'])
    expect(first('2026-06-20')).toEqual(['2026-06', '2026-Q3', '2026-H2', '2026'])
    // 매월도 같은 규칙 — 12월분의 기한(1월 10일)까지 11일이라 1월분부터
    expect(first('2026-12-30')).toEqual(['2027-01', '2027-Q1', '2027-H1', '2027'])
    expect(firstPeriodSinceInstall('MONTHLY', '2026-12-15')).toBe('2026-12')
    // 경계 — 기한까지 정확히 14일이면 다음 기간, 15일이면 그 기간
    expect(firstPeriodSinceInstall('QUARTERLY', '2026-03-17')).toBe('2026-Q2')
    expect(firstPeriodSinceInstall('QUARTERLY', '2026-03-16')).toBe('2026-Q1')
  })

  it('1년의 모든 날짜에 대해 설치 당일의 대시보드 집계가 0건이다', () => {
    for (let t = Date.UTC(2026, 0, 1); t <= Date.UTC(2026, 11, 31); t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10)
      for (const c of CHECK_CYCLES) {
        const row = checkTargetSinceInstall(c, day, none, checkTarget(c, day, none), day)
        if (row) expect(isCheckDue({ done: null, ...row }, day), `${c} ${day} ${row.period}`).toBe(false)
      }
    }
  })

  it('설치 전 기간은 묻지 않는다 — 분기 · 반기 · 연 1회는 첫 기간이 지금이면 지금 기간, 아직이면 줄 없음. 매월은 줄 없음', () => {
    // 2026-12-20 설치 · 그날 — 앞 기간(기한 지남)을 떠안지 않는다
    expect(checkTarget('HALF', '2026-12-20', none).overdue).toBe(true)
    expect(checkTargetSinceInstall('QUARTERLY', '2026-11-01', none, checkTarget('QUARTERLY', '2026-11-01', none), '2026-11-01'))
      .toEqual({ period: '2026-Q4', deadline: '2026-12-31', overdue: false })
    expect(checkTargetSinceInstall('HALF', '2026-12-20', none, checkTarget('HALF', '2026-12-20', none), '2026-12-20')).toBeNull()
    expect(checkTargetSinceInstall('YEARLY', '2026-12-20', none, checkTarget('YEARLY', '2026-12-20', none), '2026-12-20')).toBeNull()
    expect(checkTargetSinceInstall('MONTHLY', '2026-12-20', none, checkTarget('MONTHLY', '2026-12-20', none), '2026-12-20')).toBeNull()
  })

  it('이번 기간의 기록이 이미 있으면(자동 완료) 첫 기간 전이어도 완료 줄', () => {
    const done = new Set(['2026'])
    expect(checkTargetSinceInstall('YEARLY', '2026-12-20', done, checkTarget('YEARLY', '2026-12-20', done), '2026-12-20'))
      .toEqual({ period: '2026', deadline: '2026-12-31', overdue: false })
  })

  it('설치 뒤 첫 대상 기간의 기한이 지나면 "기한 지남"', () => {
    // 6월 20일 설치 → 분기 첫 기간 3분기, 10월 1일에 3분기 미완료면 기한 지남
    expect(checkTargetSinceInstall('QUARTERLY', '2026-10-01', none, checkTarget('QUARTERLY', '2026-10-01', none), '2026-06-20'))
      .toEqual({ period: '2026-Q3', deadline: '2026-09-30', overdue: true })
    // 12월 15일 설치 → 매월 첫 기간 12월, 1월 11일에 미완료면 기한 지남
    expect(checkTargetSinceInstall('MONTHLY', '2027-01-11', none, checkTarget('MONTHLY', '2027-01-11', none), '2026-12-15'))
      .toEqual({ period: '2026-12', deadline: '2027-01-10', overdue: true })
    // 1월 5일 설치 → 연 1회 첫 기간 2026, 2027년 1월 1일에 미완료면 기한 지남
    expect(checkTargetSinceInstall('YEARLY', '2027-01-01', none, checkTarget('YEARLY', '2027-01-01', none), '2026-01-05'))
      .toMatchObject({ period: '2026', overdue: true })
  })

  it('설치한 날이 없으면(로그인 계정 없음) · 2년 전 설치면 기존 판정 그대로. 앞 단계가 null 이면 null', () => {
    const t = checkTarget('HALF', '2026-12-20', none)
    expect(checkTargetSinceInstall('HALF', '2026-12-20', none, t, null)).toEqual(t)
    for (const c of CHECK_CYCLES) {
      const before = checkTarget(c, '2026-12-20', none)
      expect(checkTargetSinceInstall(c, '2026-12-20', none, before, '2024-12-20')).toEqual(before)
    }
    expect(checkTargetSinceInstall('HALF', '2026-12-20', none, null, '2024-12-20')).toBeNull()
  })
})
