import { describe, expect, it } from 'vitest'
import { ACTION_FROM } from '@/core/domain/asset/rules'
import { ko } from './locales/ko'
import { SITE_WORK_CONTENT_MAX, SITE_WORK_KINDS, SITE_WORK_VENDOR_MAX, siteWorkCounts, siteWorkProblem, vendorSuggestions } from './rules'
import { isWeakAttr, sameLocationName, weakAttrKeys, weakTitleOf, wirelessCountsOf } from './rules'
import { ko as lifecycleKo } from './locales/ko'
import { warrantyDayClass, BULK_STATUS_ACTIONS, DISPOSE_REASON_MAX, actionsFor, assetFilterOf, assetListEmptyText, assetQueryOf, assetSentenceRows, assetListKeep, ASSET_FORM_KEYS, ASSET_LINK_KEYS, ASSET_QUERY_KEYS, ciaSourceText, dayClass, daysLeftText, daysUntil, disposeMismatch, eolPrefill, isHeld, leaveAssetsOf, topGroups, yearWindow, warrantyTimeline, labeledPoints, classBars, lifeBand, lifeAxis, lifeAxisStart, lifeSpanText, lifeElapsedPct, lifeMarkText, lifeMissingWords, loanDueState, loanProblem, carryProblem, carryInProblem, carryTag, drCounts, isCoreAsset, latestTest, recoveryGoalText, recoveryMinutesOf, recoveryOver, recoveryBackupOver, recoveryPlanProblem, recoveryStale, recoveryTestProblem, recoveryTookText, shiftDayMonths, quarterEndOf, isInspectDue, inspectOverdueDays, type LifeChange, type LifeState } from './rules'
import { kstToday } from '@/core/domain/day'

// 한국 시각으로 11월 5일 오후 6시. UTC 로 세면 아직 11월 5일 오전이다.
const today = new Date('2026-11-05T09:00:00Z')

describe('날짜', () => {
  it('남은 날을 센다', () => {
    expect(daysUntil('2026-11-10', today)).toBe(5)
    expect(daysUntil('2026-11-05', today)).toBe(0)
    expect(daysUntil('2026-11-01', today)).toBe(-4)
    expect(daysUntil(null, today)).toBeNull()
  })

  it('양식이 아닌 값은 센 척하지 않는다', () => {
    expect(daysUntil('2026-11', today)).toBeNull()
    expect(daysUntil('어제', today)).toBeNull()
  })

  it('한국 시각 기준으로 센다', () => {
    // UTC 로는 11월 5일, 한국으로는 11월 6일인 시각.
    const night = new Date('2026-11-05T16:00:00Z')
    expect(daysUntil('2026-11-06', night)).toBe(0)
    expect(daysUntil('2026-11-06', today)).toBe(1)
  })

  it('D-day 를 네 단계로 가른다', () => {
    expect(dayClass(61)).toBe('d0')
    expect(dayClass(60)).toBe('d1')
    expect(dayClass(31)).toBe('d1')
    expect(dayClass(30)).toBe('d2')
    expect(dayClass(16)).toBe('d2')
    expect(dayClass(15)).toBe('d3')
    expect(dayClass(-1)).toBe('d3')
    expect(dayClass(null)).toBe('')
  })

  it('남은 날은 사건의 말을 앞에 — 지난 건은 "n일 지남", 1년 넘게 지나도 날수 그대로(13-104 · 13-409)', () => {
    expect(daysLeftText('만료', 12)).toBe('만료 12일 전')
    expect(daysLeftText('만료', 0)).toBe('오늘 만료')
    expect(daysLeftText('만료', -3)).toBe('만료 3일 지남')
    expect(daysLeftText('만료', -400)).toBe('만료 400일 지남')
    expect(daysLeftText('만료', null)).toBe('')
  })
})

describe('보유 판정', () => {
  it('폐기만 보유에서 빠진다', () => {
    expect(isHeld('IN_USE')).toBe(true)
    expect(isHeld('IN_STOCK')).toBe(true)
    expect(isHeld('DISPOSED')).toBe(false)
  })
})

describe('화면에 띄울 동작', () => {
  it('재고에서는 배정·수리·폐기', () => {
    expect(actionsFor('IN_STOCK', false)).toEqual(['ASSIGN', 'REPAIR_IN', 'DISPOSE'])
  })

  it('사용 중에서는 폐기가 없다', () => {
    expect(actionsFor('IN_USE', true)).not.toContain('DISPOSE')
  })

  it('수리 중에는 사용자가 없어도 꺼낼 길을 준다', () => {
    // 전이표에 REPAIR → WIPE_REQUIRED 이 있다. 빈 배열을 주면 화면에서 자산이 갇힌다.
    expect(actionsFor('REPAIR', true)).toEqual(['REPAIR_OUT'])
    expect(actionsFor('REPAIR', false)).toEqual(['REPAIR_OUT'])
  })

  it('사고가 난 자산은 배정하지 않는다', () => {
    // 분실로 확정한 자산은 폐기만(13-461 · 리뷰 R-428)
    expect(actionsFor('IN_STOCK', false, 'LOST')).toEqual(['DISPOSE'])
    expect(actionsFor('IN_USE', true, 'LOST')).toEqual(['DISPOSE'])
    expect(actionsFor('IN_STOCK', false, 'SUSPECT_LOST')).not.toContain('ASSIGN')
    expect(actionsFor('IN_STOCK', false, 'NONE')).toContain('ASSIGN')
  })

  it('폐기에서는 할 수 있는 것이 없다', () => {
    expect(actionsFor('DISPOSED', false)).toEqual([])
  })
})

describe('등급 출처 문구 (리뷰 R-33)', () => {
  it('직접 지정 · 직무 이름 · 이름 숨김 · 재고 넷으로 가른다', () => {
    expect(ciaSourceText({ ciaSource: 'MANUAL', ciaFrom: null })).toBe('직접 지정')
    expect(ciaSourceText({ ciaSource: 'INHERITED', ciaFrom: { jobName: '개발' } })).toBe('직무 개발에서 물려받음')
    expect(ciaSourceText({ ciaSource: 'INHERITED', ciaFrom: { jobName: null } })).toBe('직무에서 물려받음')
    // 등록 기본값(INHERITED)인데 물려준 직무가 없다 — 예전에는 여기서도 "직무에서 물려받음" 이었다
    expect(ciaSourceText({ ciaSource: 'INHERITED', ciaFrom: null })).toBe('재고 — 기본 등급')
  })
})

describe('일괄 상태 변경의 동작(03-decisions 13-10)', () => {
  it('회수 접수 · 초기화 완료 · 수리 입고 · 수리 완료 넷 — 폐기 없음', () => {
    expect([...BULK_STATUS_ACTIONS]).toEqual(['RETURN', 'WIPE_DONE', 'REPAIR_IN', 'REPAIR_OUT'])
    expect(BULK_STATUS_ACTIONS).not.toContain('DISPOSE')
  })
  it('넷 모두 시작할 수 있는 상태가 있는 동작이다(ACTION_FROM) — api 가 건마다 그 표로 막는다', () => {
    for (const a of BULK_STATUS_ACTIONS) expect(ACTION_FROM[a].length).toBeGreaterThan(0)
  })
})

describe('폐기 확인(disposeMismatch, R-35) — 화면과 service 가 같은 판정을 쓴다', () => {
  const asset = { assetNo: 'NB-2026-0007', serial: 'C02XK1' }
  const ok = { assetNo: 'NB-2026-0007', serial: 'C02XK1', reason: '노후' }

  it('다 맞으면 null — 대소문자 · 앞뒤 빈칸은 따지지 않는다', () => {
    expect(disposeMismatch(asset, ok)).toBeNull()
    expect(disposeMismatch(asset, { assetNo: ' nb-2026-0007 ', serial: 'c02xk1 ', reason: ' 노후 ' })).toBeNull()
  })
  it('자산번호 · 시리얼 · 사유 차례로 막는 까닭을 낸다', () => {
    expect(disposeMismatch(asset, { ...ok, assetNo: 'NB-2026-0008' })).toBe('자산번호가 맞지 않습니다.')
    expect(disposeMismatch(asset, { ...ok, assetNo: '' })).toBe('자산번호가 맞지 않습니다.')
    expect(disposeMismatch(asset, { ...ok, serial: 'C02XK2' })).toBe('시리얼이 맞지 않습니다.')
    expect(disposeMismatch(asset, { ...ok, serial: null })).toBe('시리얼이 맞지 않습니다.')
    expect(disposeMismatch(asset, { ...ok, reason: '  ' })).toBe('폐기 사유를 입력하십시오.')
    expect(disposeMismatch(asset, { ...ok, reason: '가'.repeat(DISPOSE_REASON_MAX + 1) })).toContain(`${DISPOSE_REASON_MAX}자`)
    expect(disposeMismatch(asset, { ...ok, reason: '가'.repeat(DISPOSE_REASON_MAX) })).toBeNull()
  })
  it('시리얼이 없는 자산은 자산번호만 본다', () => {
    expect(disposeMismatch({ assetNo: 'MN-1', serial: null }, { assetNo: 'MN-1', reason: '파손' })).toBeNull()
  })
})

describe('하드웨어 자산 카드 — 대분류별 대수 앞 셋 + 기타(03-decisions 13-102)', () => {
  it('많은 순 앞 셋, 나머지는 합 — 같은 이름은 합치고 0 대는 뺀다', () => {
    const r = topGroups([
      { name: '노트북', count: 40 }, { name: '모니터', count: 38 }, { name: '노트북', count: 32 },
      { name: '태블릿', count: 10 }, { name: '분류 없음', count: 8 }, { name: '복합기', count: 0 },
    ])
    expect(r.top).toEqual([{ name: '노트북', count: 72 }, { name: '모니터', count: 38 }, { name: '태블릿', count: 10 }])
    expect(r.rest).toBe(8)
  })

  it('대수가 같으면 이름 순 · 셋 이하면 기타가 0', () => {
    expect(topGroups([{ name: '모니터', count: 5 }, { name: '노트북', count: 5 }])).toEqual({
      top: [{ name: '노트북', count: 5 }, { name: '모니터', count: 5 }], rest: 0,
    })
    expect(topGroups([])).toEqual({ top: [], rest: 0 })
  })
})

describe('퇴사 정리 상자의 회수할 자산(03-decisions 13-161 · 리뷰 R-68)', () => {
  const rows = [
    { id: 'use', opStatus: 'IN_USE' as const, repairAfterReturn: false, incidentStatus: 'NONE' as const },
    { id: 'repair', opStatus: 'REPAIR' as const, repairAfterReturn: false, incidentStatus: 'NONE' as const },
    { id: 'wipe', opStatus: 'WIPE_REQUIRED' as const, repairAfterReturn: false, incidentStatus: 'NONE' as const },
    { id: 'stock', opStatus: 'IN_STOCK' as const, repairAfterReturn: false, incidentStatus: 'NONE' as const },
    { id: 'gone', opStatus: 'DISPOSED' as const, repairAfterReturn: false, incidentStatus: 'NONE' as const },
  ]

  it('퇴사를 막는 것(사용 중 · 수리 중)만 남고, 회수 접수한 자산(초기화 필요) · 재고 · 폐기는 빠진다(13-155)', () => {
    expect(leaveAssetsOf(rows).map((r) => r.id)).toEqual(['use', 'repair'])
    expect(leaveAssetsOf([])).toEqual([])
    // 회수 접수한 뒤 수리 입고한 기기도 빠진다(13-435 · 리뷰 R-394)
    expect(leaveAssetsOf([{ id: 'returned', opStatus: 'REPAIR' as const, repairAfterReturn: true, incidentStatus: 'NONE' as const }])).toEqual([])
  })

  it('분실로 확정한 자산은 퇴사를 막지 않고 동작 없이 맨 아래에 온다(13-461 · 리뷰 R-428)', () => {
    const out = leaveAssetsOf([
      { id: 'lost', opStatus: 'IN_USE' as const, repairAfterReturn: false, incidentStatus: 'LOST' as const },
      { id: 'use', opStatus: 'IN_USE' as const, repairAfterReturn: false, incidentStatus: 'SUSPECT_LOST' as const },
      { id: 'lostWipe', opStatus: 'WIPE_REQUIRED' as const, repairAfterReturn: false, incidentStatus: 'LOST' as const },
    ])
    expect(out.map((r) => [r.id, r.send])).toEqual([['use', { action: 'RETURN' }], ['lost', null]])
  })

  it('"회수 접수" 가 보낼 동작 — 사용 중은 회수 접수, 수리 중은 수리 완료 · 회수(초기화 필요로) — 둘 다 전이표가 받는 동작이다', () => {
    const [use, repair] = leaveAssetsOf(rows)
    expect(use!.send).toEqual({ action: 'RETURN' })
    expect(repair!.send).toEqual({ action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' })
    expect(ACTION_FROM.RETURN).toContain('IN_USE')
    expect(ACTION_FROM.RETURN).not.toContain('REPAIR')
    expect(ACTION_FROM.REPAIR_OUT).toContain('REPAIR')
  })
})

describe('자산 목록이 빈 때의 말(03-decisions 13-174 ⑥ · 리뷰 R-89 가) — 읽는 사람이 할 수 있는 일만', () => {
  it('거르기 · 검색이 걸려 0건이면 등록 권한과 상관없이 "조건에 맞는 자산이 없습니다."', () => {
    expect(assetListEmptyText({ filtered: true, canRegister: true })).toBe('조건에 맞는 자산이 없습니다.')
    expect(assetListEmptyText({ filtered: true, canRegister: false })).toBe('조건에 맞는 자산이 없습니다.')
  })
  it('자산이 정말 없고 등록할 수 있으면 등록 단추를 가리킨다', () => {
    expect(assetListEmptyText({ filtered: false, canRegister: true })).toBe('등록된 자산이 없습니다. [자산 등록] 으로 시작하십시오.')
  })
  it('등록할 수 없으면 없는 단추를 가리키지 않는다 — "등록된 자산이 없습니다." 만', () => {
    const text = assetListEmptyText({ filtered: false, canRegister: false })
    expect(text).toBe('등록된 자산이 없습니다.')
    expect(text).not.toContain('자산 등록')
  })
})

describe('자산 목록 주소의 거르기 — 자산 목록 화면과 내보내기가 같은 함수(03-decisions 13-183)', () => {
  const ID = '11111111-1111-4111-8111-111111111111'
  const choices = { classes: [{ id: 'c1', name: '노트북' }], people: [{ id: 'p1', name: '김가람' }], orgs: [], canRegister: false }

  it('아는 값만 받는다 — 모르는 상태 · 고를 수 없는 id · 틀린 날짜 창 · 권한 없는 거르기는 버린다', () => {
    const f = assetFilterOf({
      status: ['IN_STOCK', 'NOPE'], statusOp: 'and', classId: ['c1', 'c9'], holderId: 'p9', warranty: 'soon', eol: 'past',
      managerLeft: '1', managerId: 'not-a-uuid', q: '  노트 ',
    }, choices)
    expect(f.statuses).toEqual(['IN_STOCK'])
    expect(f.statusOp).toBe('and')
    expect(f.filter).toMatchObject({ classIds: ['c1'], holderIds: [], warranty: undefined, eol: 'past', managerLeft: undefined, managerId: undefined, q: '노트' })
  })

  it('예전 주소의 opStatus 는 status 와 같은 뜻', () => {
    expect(assetFilterOf({ opStatus: 'WIPE_REQUIRED' }, choices).statuses).toEqual(['WIPE_REQUIRED'])
  })

  it('다시 주소 값으로 — 받은 값만 · 빈 줄은 빠진다. AND 는 고른 버튼이 있을 때만', () => {
    expect(assetQueryOf(assetFilterOf({ status: 'IN_STOCK', statusOp: 'and', managerId: ID, auditUnchecked: '1' }, choices)))
      .toEqual({ status: ['IN_STOCK'], statusOp: ['and'], managerId: [ID], auditUnchecked: ['1'] })
    expect(assetQueryOf(assetFilterOf({ statusOp: 'and', holderId: 'p9' }, choices))).toEqual({})
  })
})

describe('내용연수 만료 "올해" · "내년"(03-decisions 13-199 ①) — 한국 시간 달력 해', () => {
  it('12/31 은 그해, 1/1 은 새해 — 한국 시각으로 센 오늘을 쓴다', () => {
    expect(yearWindow('thisYear', '2026-12-31')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(yearWindow('nextYear', '2026-12-31')).toEqual({ from: '2027-01-01', to: '2027-12-31' })
    expect(yearWindow('thisYear', '2027-01-01')).toEqual({ from: '2027-01-01', to: '2027-12-31' })
    // UTC 로는 아직 12/31 15:00 이지만 한국은 1/1 00:00 — 새해다
    expect(yearWindow('thisYear', kstToday(new Date('2026-12-31T15:00:00.000Z')))).toEqual({ from: '2027-01-01', to: '2027-12-31' })
    expect(yearWindow('thisYear', kstToday(new Date('2026-12-31T14:59:59.000Z')))).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })

  it('주소 값 — 내용연수 만료에만 받고, 무상 수리 만료는 받지 않는다 · 결과 문장은 "올해" · "내년"', () => {
    const choices = { classes: [], people: [], orgs: [], canRegister: false }
    expect(assetFilterOf({ eol: 'thisYear' }, choices).filter.eol).toBe('thisYear')
    expect(assetFilterOf({ eol: 'nextYear' }, choices).filter.eol).toBe('nextYear')
    expect(assetFilterOf({ warranty: 'thisYear' }, choices).filter.warranty).toBeUndefined()
    expect(assetQueryOf(assetFilterOf({ eol: 'nextYear' }, choices))).toEqual({ eol: ['nextYear'] })
    const rows = assetSentenceRows(assetFilterOf({ eol: 'thisYear' }, choices), choices, null)
    expect(rows.find((r) => r.labels.includes('올해'))?.subject).toBe('내용연수 만료가')
  })
})

describe('자산 등록 칸의 내용연수 만료 미리 채움(03-decisions 13-198)', () => {
  it('분류 · 취득일이 모두 있으면 취득일 + 분류 연수', () => {
    expect(eolPrefill({ acquiredOn: '2026-03-10', years: 4, touched: false })).toBe('2030-03-10')
  })
  it('사람이 고친 뒤에는 다시 채우지 않는다', () => {
    expect(eolPrefill({ acquiredOn: '2026-03-10', years: 4, touched: true })).toBeNull()
  })
  it('취득일이 없거나(칸이 없는 사람 포함) 분류 연수가 없으면 채우지 않는다', () => {
    expect(eolPrefill({ acquiredOn: '', years: 4, touched: false })).toBeNull()
    expect(eolPrefill({ acquiredOn: '2026-03-10', years: null, touched: false })).toBeNull()
  })
})

describe('자산 목록 인포그래픽형 카드(13-234 · R-152)', () => {
  const now = new Date('2026-12-12T03:00:00Z') // 한국 시간 2026-12-12 정오
  it('무상 수리 만료 — 같은 날짜는 점 하나로 합치고, 1년 밖은 양 끝 수로 센다', () => {
    const t = warrantyTimeline([
      { id: 'a', assetNo: 'NB-2', date: '2026-12-29' },
      { id: 'b', assetNo: 'NB-1', date: '2026-12-29' },
      { id: 'c', assetNo: 'MO-1', date: '2026-11-24' },
      { id: 'd', assetNo: 'NB-9', date: '2028-01-01' },
      { id: 'e', assetNo: 'NB-0', date: '2025-06-01' },
    ], now)
    expect(t.points.map((p) => [p.date, p.days, p.assets.map((a) => a.assetNo)])).toEqual([
      ['2026-11-24', -18, ['MO-1']],
      ['2026-12-29', 17, ['NB-1', 'NB-2']],
    ])
    expect([t.beforeSpan, t.afterSpan]).toEqual([1, 1])
  })
  it('글자를 붙일 점 — 오늘에 가까운 순 앞 n 개, 같은 거리면 앞으로 만료될 쪽(13-409)', () => {
    const pts = [-10, 10, 3, 200, -400].map((days, i) => ({ date: `d${i}`, days, assets: [] }))
    expect([...labeledPoints(pts, undefined, 3).keys()].sort()).toEqual(['d0', 'd1', 'd2'])
    expect([...labeledPoints(pts.slice(0, 2), undefined, 1).keys()]).toEqual(['d1'])
    // 줄은 고른 점의 날짜 순으로 위 · 아래 번갈아
    expect([...labeledPoints(pts, undefined, 3)].sort()).toEqual([['d0', 'up'], ['d1', 'up'], ['d2', 'down']])
  })
  it('글자를 붙일 점 — 같은 줄의 글자와 가로로 겹치는 점은 건너뜀 (R-162)', () => {
    const pts = [1, 2, 3].map((days) => ({ date: `d${days}`, days, assets: [] }))
    // 점 하나 = 1, 글자 폭 10 — 셋 모두 서로 겹친다
    const span = (p: { days: number }) => ({ from: p.days, to: p.days + 10 })
    // 줄이 다르면 둘(위 · 아래), 셋째는 어느 줄에 가도 겹쳐 건너뛴다
    expect([...labeledPoints(pts, span)]).toEqual([['d1', 'up'], ['d2', 'down']])
    // 줄이 하나뿐인 셈(상한 1)이면 가장 가까운 하나만
    expect([...labeledPoints(pts, span, 1)]).toEqual([['d1', 'up']])
    // 넷째가 멀리 있으면 그 점은 붙는다 — 건너뛴 점 다음도 계속 본다
    const far = [...pts, { date: 'd40', days: 40, assets: [] }]
    expect([...labeledPoints(far, span)]).toEqual([['d1', 'up'], ['d2', 'down'], ['d40', 'up']])
    // 같은 거리면 앞으로 만료될 점이 먼저 — 이미 만료된 무상 수리는 할 일이 없다(13-409 · 리뷰 R-362)
    const both = [{ date: 'm2', days: -2, assets: [] }, { date: 'p2', days: 2, assets: [] }, { date: 'p3', days: 3, assets: [] }]
    const wide = (p: { days: number }) => ({ from: p.days, to: p.days + 10 })
    expect([...labeledPoints(both, wide).keys()]).toEqual(['m2', 'p2'])
    expect([...labeledPoints(both.slice(0, 2), undefined, 1).keys()]).toEqual(['p2'])
  })
  it('분류 막대 — 대수 순 앞 여섯, 나머지는 "그 외" 의 종류 수 · 대수, 0 대는 뺀다', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ classId: `c${i}`, name: `분류${i}`, count: i }))
    const b = classBars(rows)
    expect(b.top.map((r) => r.count)).toEqual([7, 6, 5, 4, 3, 2])
    expect(b.rest).toEqual({ kinds: 1, count: 1 })
  })
})

describe('lifeBand — 자산 상세 라이프사이클 상태 구간(13-252 · 리뷰 R-190)', () => {
  const now = new Date('2026-12-17T03:00:00Z') // KST 2026-12-17 12:00
  const st = (status: LifeState['status'], holder: string | null = null, lost = false): LifeState => ({ status, holder, lost })
  let n = 0
  const ch = (at: string, before: LifeState | null, after: LifeState, seq?: number): LifeChange => ({ at, seq: String(seq ?? ++n), before, after })

  it('이력이 없으면 지금 모양 하나로 시작일부터 오늘까지', () => {
    const b = lifeBand('2026-01-01', st('IN_STOCK'), [], now)
    expect(b.spans).toEqual([{ status: 'IN_STOCK', holder: null, from: '2026-01-01', to: '2026-12-17' }])
    expect(b.end).toBeNull()
    expect(b.totals).toEqual([{ status: 'IN_STOCK', days: 350 }])
  })

  it('배정 → 회수(초기화 필요) → 초기화 → 재고 — 사용 중에만 사용자, 범례는 긴 순', () => {
    const b = lifeBand('2024-03-04', st('IN_STOCK'), [
      ch('2024-03-10T01:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1')),
      ch('2026-10-01T01:00:00Z', st('IN_USE', 'p1'), st('WIPE_REQUIRED')),
      ch('2026-10-11T01:00:00Z', st('WIPE_REQUIRED'), st('IN_STOCK')),
    ], now)
    expect(b.spans.map((p) => [p.status, p.holder, p.from, p.to])).toEqual([
      ['IN_STOCK', null, '2024-03-04', '2024-03-10'],
      ['IN_USE', 'p1', '2024-03-10', '2026-10-01'],
      ['WIPE_REQUIRED', null, '2026-10-01', '2026-10-11'],
      ['IN_STOCK', null, '2026-10-11', '2026-12-17'],
    ])
    expect(b.totals.map((t) => t.status)).toEqual(['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED'])
    expect(b.totals.find((t) => t.status === 'IN_STOCK')!.days).toBe(6 + 67)
  })

  it('수리 중 · 사용자가 바뀌면 구간을 나누고, 상태가 그대로인 이력(수정 · 첨부)은 나누지 않는다', () => {
    const b = lifeBand('2025-01-01', st('IN_USE', 'p2'), [
      ch('2025-01-02T00:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1')),
      ch('2025-03-01T00:00:00Z', st('IN_USE', 'p1'), st('IN_USE', 'p1')),
      ch('2025-05-01T00:00:00Z', st('IN_USE', 'p1'), st('REPAIR')),
      ch('2025-06-01T00:00:00Z', st('REPAIR'), st('IN_USE', 'p1')),
      ch('2025-09-01T00:00:00Z', st('IN_USE', 'p1'), st('IN_USE', 'p2')),
    ], now)
    expect(b.spans.map((p) => `${p.status}:${p.holder ?? '-'}`)).toEqual(['IN_STOCK:-', 'IN_USE:p1', 'REPAIR:-', 'IN_USE:p1', 'IN_USE:p2'])
  })

  it('같은 시각의 여러 이력은 seq 순 — 늦게 적힌 것이 이긴다', () => {
    const b = lifeBand('2026-01-01', st('IN_STOCK'), [
      ch('2026-06-01T00:00:00Z', st('IN_USE', 'p1'), st('IN_STOCK'), 21),
      ch('2026-06-01T00:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1'), 20),
    ], now)
    expect(b.spans.map((p) => p.status)).toEqual(['IN_STOCK', 'IN_USE', 'IN_STOCK'])
    expect(b.spans[1]!.from).toBe(b.spans[1]!.to)
  })

  it('앞 이력이 지워졌으면 첫 구간은 시작일부터 남은 가장 이른 이력의 before — 빈 곳이 없다', () => {
    const b = lifeBand('2021-09-01', st('IN_STOCK'), [ch('2025-01-05T00:00:00Z', st('IN_USE', 'p9'), st('IN_STOCK'))], now)
    expect(b.spans[0]).toEqual({ status: 'IN_USE', holder: 'p9', from: '2021-09-01', to: '2025-01-05' })
  })

  it('등록 이력(before 없음)은 after 로 시작하고, 시작일보다 이른 이력은 시작일에 붙인다(취득일 없음 → 등록일)', () => {
    const b = lifeBand('2026-11-20', st('IN_USE', 'p1'), [
      ch('2026-11-20T00:00:00Z', null, st('IN_STOCK')),
      ch('2026-11-24T00:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1')),
    ], now)
    expect(b.spans.map((p) => [p.status, p.from, p.to])).toEqual([['IN_STOCK', '2026-11-20', '2026-11-24'], ['IN_USE', '2026-11-24', '2026-12-17']])
    const early = lifeBand('2026-05-01', st('IN_STOCK'), [ch('2026-03-01T00:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1'))], now)
    expect(early.spans[0]).toMatchObject({ status: 'IN_USE', from: '2026-05-01' })
  })

  it('폐기 · 분실 확정은 띠 끝 — 그 날 뒤 구간이 없다. 분실을 되돌리면 끝이 아니다', () => {
    const d = lifeBand('2024-01-01', st('DISPOSED'), [
      ch('2024-01-02T00:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1')),
      ch('2025-06-01T00:00:00Z', st('IN_USE', 'p1'), st('IN_STOCK')),
      ch('2025-07-01T00:00:00Z', st('IN_STOCK'), st('DISPOSED')),
    ], now)
    expect(d.end).toEqual({ kind: 'DISPOSED', day: '2025-07-01' })
    expect(d.spans.at(-1)!.to).toBe('2025-07-01')
    const lost = lifeBand('2024-01-01', st('IN_USE', 'p1'), [
      ch('2024-01-02T00:00:00Z', st('IN_STOCK'), st('IN_USE', 'p1')),
      ch('2025-06-01T00:00:00Z', st('IN_USE', 'p1'), st('IN_USE', 'p1', true)),
      ch('2025-08-01T00:00:00Z', st('IN_USE', 'p1', true), st('IN_USE', 'p1')),
    ], now)
    expect(lost.end).toBeNull()
    expect(lost.spans.map((p) => [p.from, p.to])).toEqual([['2024-01-01', '2024-01-02'], ['2024-01-02', '2025-06-01'], ['2025-08-01', '2026-12-17']])
  })
})

describe('lifeAxis — 라이프사이클 축(13-252 ② · 리뷰 R-190)', () => {
  const now = new Date('2026-12-17T03:00:00Z')
  const band = lifeBand('2024-03-04', { status: 'IN_USE', holder: 'p1', lost: false }, [], now)

  it('오른쪽 끝은 끝나는 날 가운데 가장 늦은 날, 값이 없는 날은 놓지 않고 이른 순', () => {
    const a = lifeAxis('2024-03-04', band, [
      { key: 'eol', label: '내용연수 만료', day: '2028-03-03' },
      { key: 'warranty', label: '무상 수리 만료', day: '2027-03-03' },
      { key: 'eos', label: '보안 지원 종료', day: null },
    ], now)
    expect(a.to).toBe('2028-03-03')
    expect(a.marks.map((m) => m.key)).toEqual(['warranty', 'eol'])
    expect(a.marks.at(-1)!.pos).toBe(100)
    expect(a.spans[0]!.left).toBe(0)
    expect(a.ticks.map((t) => t.year)).toEqual([2025, 2026, 2027, 2028])
    expect(a.todayPos).toBeGreaterThan(60)
  })

  it('모두 지났으면 축 끝은 오늘이고 지난 날은 남은 날수가 음수다', () => {
    const a = lifeAxis('2021-09-01', band, [{ key: 'warranty', label: 'w', day: '2024-09-01' }], now)
    expect(a.to).toBe('2026-12-17')
    expect(a.todayPos).toBe(100)
    expect(a.marks[0]!.days).toBeLessThan(0)
  })

  it('가까운 ◆ 글자는 아래 줄로 — 좁은 화면이 더 많이 내린다', () => {
    const a = lifeAxis('2024-01-01', band, [
      { key: 'a', label: 'a', day: '2027-01-01' }, { key: 'b', label: 'b', day: '2027-04-01' }, { key: 'c', label: 'c', day: '2028-12-31' },
    ], now)
    expect(a.marks.map((m) => m.row.wide)).toEqual([0, 1, 0])
    expect(a.marks.map((m) => m.row.narrow)).toEqual([0, 1, 0])
  })

  it('폐기 · 분실이면 ◆ · 오늘 선 없이 띠 끝 날까지', () => {
    const d = lifeBand('2024-01-01', { status: 'DISPOSED', holder: null, lost: false }, [
      { at: '2025-07-01T00:00:00Z', seq: '1', before: { status: 'IN_STOCK', holder: null, lost: false }, after: { status: 'DISPOSED', holder: null, lost: false } },
    ], now)
    const a = lifeAxis('2024-01-01', d, [{ key: 'warranty', label: 'w', day: '2027-01-01' }], now)
    expect(a.marks).toEqual([])
    expect(a.todayPos).toBeNull()
    expect(a.to).toBe('2025-07-01')
    expect(a.bandEnd).toBe(100)
  })
})

describe('lifeMarkText — ◆ 아래 기간은 일 단위만 (R-205, 13-263 ①)', () => {
  it('지남 · 전 · 오늘 — 개월 · 년으로 바꾸지 않는다', () => {
    expect(lifeMarkText(-30)).toBe('30일 지남')
    expect(lifeMarkText(45)).toBe('45일 전')
    expect(lifeMarkText(912)).toBe('912일 전')
    expect(lifeMarkText(0)).toBe('오늘')
  })
})

describe('lifeMissingWords — 머리 오른쪽 빠진 값 (R-205, 13-263 ②)', () => {
  it('분류 년수가 없어도 자산 내용연수 만료일이 있으면 "내용연수" 를 적지 않는다', () => {
    expect(lifeMissingWords({ acquiredShown: true, acquired: '2024-03-10', usefulLifeYears: null, eolUntil: '2029-03-10' })).toEqual([])
  })
  it('년수도 만료일도 없으면 "내용연수" — 말은 "없음"', () => {
    expect(lifeMissingWords({ acquiredShown: true, acquired: '2024-03-10', usefulLifeYears: null, eolUntil: null })).toEqual(['내용연수'])
    expect(ko.lifeMissing).toBe('없음')
  })
  it('취득일은 보이는 사람에게만 — 숨김이면 적지 않는다', () => {
    expect(lifeMissingWords({ acquiredShown: true, acquired: null, usefulLifeYears: 5, eolUntil: null })).toEqual(['취득일'])
    expect(lifeMissingWords({ acquiredShown: false, acquired: null, usefulLifeYears: 5, eolUntil: null })).toEqual([])
  })
})

describe('lifeSpanText · lifeElapsedPct — 범례 글 · 경과 %', () => {
  it('년 · 개월 · 일', () => {
    expect(lifeSpanText(365 * 2 + 30 * 7)).toBe('2년 7개월')
    expect(lifeSpanText(365)).toBe('1년')
    expect(lifeSpanText(31)).toBe('1개월')
    expect(lifeSpanText(10)).toBe('10일')
    expect(lifeSpanText(0)).toBe('0일')
  })
  it('취득일 · 내용연수가 있어야 계산한다', () => {
    const now = new Date('2026-12-17T03:00:00Z')
    expect(lifeElapsedPct('2024-03-04', 4, now)).toBe(70)
    expect(lifeElapsedPct(null, 4, now)).toBeNull()
    expect(lifeElapsedPct('2024-03-04', null, now)).toBeNull()
  })
  // 미래 취득일(시작일이 미래인 구매 계약) — 축은 등록일부터, 경과는 생략(13-427 ③ · R-384)
  it('미래 취득일은 경과를 생략하고 축을 등록일부터 시작한다', () => {
    const now = new Date('2026-12-31T16:00:00Z') // KST 2027-01-01 01:00
    expect(lifeElapsedPct('2027-06-01', 5, now)).toBeNull()
    expect(lifeElapsedPct('2027-01-01', 5, now)).toBe(0)
    expect(lifeAxisStart('2027-06-01', '2026-11-03', now)).toBe('2026-11-03')
    expect(lifeAxisStart('2027-01-01', '2026-11-03', now)).toBe('2027-01-01')
    expect(lifeAxisStart(null, '2026-11-03', now)).toBe('2026-11-03')
    // 수정 전에는 미래 취득일이 시작이라 길이 0일 구간(2027-06-01 ~ 2027-06-01)이 생겼다
    const band = lifeBand(lifeAxisStart('2027-06-01', '2026-11-03', now), { status: 'IN_USE', lost: false, holder: null }, [], now)
    expect(band.spans).toEqual([{ status: 'IN_USE', holder: null, from: '2026-11-03', to: '2027-01-01' }])
  })
})

// 보조저장매체 대여 칸(03-flows 28, 리뷰 R-193) — 화면과 service 가 같은 판정
describe('대여 칸 확인 · 메타 줄', () => {
  const ok = { approverId: 'p9', reason: '외부 교육', dueAt: '2026-12-31' }
  it('배정 — 승인자 · 사유 · 반납 예정일(오늘 뒤) 셋 다 필수', () => {
    expect(loanProblem(ok, '2026-12-17')).toBeNull()
    expect(loanProblem({ ...ok, approverId: '' }, '2026-12-17')?.field).toBe('approverId')
    expect(loanProblem({ ...ok, reason: '  ' }, '2026-12-17')?.field).toBe('reason')
    expect(loanProblem({ ...ok, reason: 'x'.repeat(201) }, '2026-12-17')?.message).toBe(ko.loanReasonTooLong(200))
    expect(loanProblem({ ...ok, dueAt: '' }, '2026-12-17')?.message).toBe(ko.loanDueMissing)
    expect(loanProblem({ ...ok, dueAt: '2026-02-30' }, '2026-12-17')?.message).toBe(ko.loanDueMissing)
    expect(loanProblem({ ...ok, dueAt: '2026-12-17' }, '2026-12-17')?.message).toBe(ko.loanDueAfterToday)
  })
  it('연장 — 승인자 없이, 새 날짜가 지금 예정일 · 오늘보다 뒤가 아니면 "지금 예정일보다 뒤여야 합니다"', () => {
    expect(loanProblem({ reason: '연장', dueAt: '2027-01-31' }, '2026-12-17', '2026-12-31')).toBeNull()
    expect(loanProblem({ reason: '연장', dueAt: '2026-12-31' }, '2026-12-17', '2026-12-31')?.message).toBe('지금 예정일보다 뒤여야 합니다')
    expect(loanProblem({ reason: '', dueAt: '2027-01-31' }, '2026-12-17', '2026-12-31')?.field).toBe('reason')
  })
  it('메타 줄 — 30일 안이면 남음, 지났으면 지남(주황), 그 밖은 날짜만', () => {
    expect(loanDueState('2027-03-31', '2026-12-17')).toEqual({ days: 104, tone: '' })
    expect(loanDueState('2027-01-16', '2026-12-17')).toEqual({ days: 30, tone: 'soon' })
    expect(loanDueState('2026-12-17', '2026-12-17')).toEqual({ days: 0, tone: 'soon' })
    expect(loanDueState('2026-12-10', '2026-12-17')).toEqual({ days: -7, tone: 'past' })
  })
  it('관리대장 거르기 — ?media=1 을 받고 그대로 돌려준다', () => {
    const f = assetFilterOf({ media: '1' }, { classes: [], people: [], orgs: [], canRegister: false })
    expect(f.filter.media).toBe(true)
    expect(assetQueryOf(f)).toEqual({ media: ['1'] })
  })
})

describe('기기 반출입 칸 판정(03-flows 29, 리뷰 R-194) — 화면과 service 가 같은 판정', () => {
  const today = '2026-12-17'
  const ok = { outAt: '2026-12-17', reason: 'REPAIR', memo: '', approverId: 'p9', dueAt: '2026-12-31' }

  it('반출일 → 사유 → 메모(기타면 필수) → 승인자 → 반입 예정일 순으로 첫 문제를 알린다', () => {
    expect(carryProblem(ok, today)).toBeNull()
    expect(carryProblem({ ...ok, outAt: '' }, today)).toEqual({ field: 'outAt', message: ko.carryOutMissing })
    expect(carryProblem({ ...ok, outAt: '2026-12-18' }, today)).toEqual({ field: 'outAt', message: ko.carryNotFuture })
    expect(carryProblem({ ...ok, reason: 'LOST' }, today)?.field).toBe('reason')
    expect(carryProblem({ ...ok, reason: 'OTHER' }, today)).toEqual({ field: 'memo', message: ko.carryMemoMissing })
    expect(carryProblem({ ...ok, reason: 'OTHER', memo: '전시회 대여' }, today)).toBeNull()
    expect(carryProblem({ ...ok, memo: 'ㄱ'.repeat(201) }, today)?.field).toBe('memo')
    expect(carryProblem({ ...ok, approverId: '' }, today)?.field).toBe('approverId')
    // 반입 예정일 = 반출일은 받는다(같은 날 반입, 13-261), 앞서면 거절
    expect(carryProblem({ ...ok, dueAt: '2026-12-17' }, today)).toBeNull()
    expect(carryProblem({ ...ok, dueAt: '2026-12-16' }, today)).toEqual({ field: 'dueAt', message: ko.carryBeforeOut })
    expect(carryProblem({ ...ok, dueAt: '' }, today)).toEqual({ field: 'dueAt', message: ko.carryDueMissing })
  })

  it('반입일 — 반출일과 같거나 뒤(13-261), 오늘 또는 앞', () => {
    expect(carryInProblem('2026-12-17', '2026-12-10', today)).toBeNull()
    expect(carryInProblem('2026-12-10', '2026-12-10', today)).toBeNull()
    expect(carryInProblem('2026-12-09', '2026-12-10', today)).toBe(ko.carryBeforeOut)
    expect(carryInProblem('2026-12-18', '2026-12-10', today)).toBe(ko.carryNotFuture)
    expect(carryInProblem('', '2026-12-10', today)).toBe(ko.carryInMissing)
  })

  it('태그 — 반입 예정일이 오늘이면 "반출 중", 지났으면 "반입 지연"', () => {
    expect(carryTag(null, today)).toBeNull()
    expect(carryTag('2026-12-17', today)).toBe('OUT')
    expect(carryTag('2026-12-16', today)).toBe('LATE')
  })

  it('반출 거르기 — ?carry=1 을 받고 그대로 돌려주며 결과 문장에 "반출 중"', () => {
    const c = { classes: [], people: [], orgs: [], canRegister: false }
    const f = assetFilterOf({ carry: '1' }, c)
    expect(f.filter.carry).toBe(true)
    expect(assetQueryOf(f)).toEqual({ carry: ['1'] })
    expect(assetSentenceRows(f, c, null).flatMap((r) => r.labels)).toContain(ko.filterCarry)
  })
})

describe('핵심 자산 복구 계획(03-flows 40 · 13-302 · 리뷰 R-256)', () => {
  it('핵심 자산 — 가용성 3 · 폐기 아님', () => {
    expect(isCoreAsset({ ciaA: 3, opStatus: 'IN_USE' })).toBe(true)
    expect(isCoreAsset({ ciaA: 3, opStatus: 'DISPOSED' })).toBe(false)
    expect(isCoreAsset({ ciaA: 2, opStatus: 'IN_USE' })).toBe(false)
  })

  it('복구 목표 한 줄 — 데이터 값이 비었거나 해당 없음이면 시간만', () => {
    expect(recoveryGoalText('H4', 'D1')).toBe('4시간 · 데이터 1일')
    expect(recoveryGoalText('W1', null)).toBe('1주')
    expect(recoveryGoalText('D3', 'NONE')).toBe('3일')
  })

  it('걸린 시간 글자 · 목표 밖 · 1년 지남(365일 넘게)', () => {
    expect(recoveryTookText(310)).toBe('5시간 10분')
    expect(recoveryTookText(180)).toBe('3시간')
    expect(recoveryTookText(40)).toBe('40분')
    expect(recoveryOver(240, 'H4')).toBe(false)
    expect(recoveryOver(250, 'H4')).toBe(true)
    expect(recoveryStale('2025-12-23', '2026-12-23')).toBe(false)
    expect(recoveryStale('2025-12-22', '2026-12-23')).toBe(true)
  })

  it('계획 창 — 목표 시간 필수, 대체 수단 200자', () => {
    expect(recoveryPlanProblem({ rto: '' })?.field).toBe('rto')
    expect(recoveryPlanProblem({ rto: 'X9' })?.field).toBe('rto')
    expect(recoveryPlanProblem({ rto: 'D1', rpo: 'Q' })?.field).toBe('rpo')
    expect(recoveryPlanProblem({ rto: 'D1', alternative: 'a'.repeat(201) })?.field).toBe('alternative')
    expect(recoveryPlanProblem({ rto: 'D1', rpo: 'NONE', alternative: '대체 서버 수동 전환' })).toBeNull()
  })

  it('테스트 창 — 오늘 또는 앞 · 0~72시간 10분 단위 · 목표 밖이면 개선 사항 필수', () => {
    const today = '2026-12-23'
    expect(recoveryTestProblem({ testedOn: '2026-12-24', hours: 1, minutes: 0 }, today, 'H4')?.field).toBe('testedOn')
    expect(recoveryTestProblem({ testedOn: '', hours: 1, minutes: 0 }, today, 'H4')?.field).toBe('testedOn')
    expect(recoveryTestProblem({ testedOn: today, hours: 73, minutes: 0 }, today, 'H4')?.field).toBe('took')
    expect(recoveryTestProblem({ testedOn: today, hours: 72, minutes: 10 }, today, 'W1')?.field).toBe('took')
    expect(recoveryTestProblem({ testedOn: today, hours: 1, minutes: 15 }, today, 'H4')?.field).toBe('took')
    expect(recoveryTestProblem({ testedOn: today, hours: Number.NaN, minutes: 0 }, today, 'H4')?.field).toBe('took')
    expect(recoveryTestProblem({ testedOn: today, hours: 5, minutes: 10 }, today, 'H4')?.field).toBe('note')
    expect(recoveryTestProblem({ testedOn: today, hours: 5, minutes: 10, note: '전환 절차 보완' }, today, 'H4')).toBeNull()
    expect(recoveryTestProblem({ testedOn: today, hours: 4, minutes: 0 }, today, 'H4')).toBeNull()
    expect(recoveryMinutesOf(72, 0)).toBe(4320)
  })

  it('재해 복구 테스트 건수 — 가장 늦은 테스트로 1년 지남 · 목표 밖을 센다', () => {
    const today = '2026-12-23'
    expect(drCounts([
      { rto: null, tests: [] },
      { rto: 'H4', tests: [] },
      { rto: 'H4', tests: [{ testedOn: '2024-01-01', minutes: 100 }, { testedOn: '2026-06-01', minutes: 300 }] },
      { rto: 'D1', tests: [{ testedOn: '2025-01-01', minutes: 60 }] },
      { rto: null, tests: [{ testedOn: '2026-01-01', minutes: 9000 }] },
    ], today)).toEqual({ core: 5, none: 2, untested: 2, stale: 1, over: 1 })
    expect(latestTest([{ testedOn: '2026-01-02' }, { testedOn: '2026-01-01' }])?.testedOn).toBe('2026-01-02')
  })
})

describe('자산 목록 "복구 계획" 선택 칸(03-flows 40 · 리뷰 R-256)', () => {
  const choices = { classes: [], people: [], orgs: [], canRegister: true }
  it('칸이 있을 때만 받는다 — 기능 꺼짐 · 핵심 자산 0대면 질의를 무시한다', () => {
    expect(assetFilterOf({ recovery: 'stale' }, { ...choices, recovery: true }).filter.recovery).toBe('stale')
    expect(assetFilterOf({ recovery: 'stale' }, choices).filter.recovery).toBeUndefined()
    expect(assetFilterOf({ recovery: 'bogus' }, { ...choices, recovery: true }).filter.recovery).toBeUndefined()
  })
  it('주소 · 결과 문장에 같은 이름', () => {
    const f = assetFilterOf({ recovery: 'none' }, { ...choices, recovery: true })
    expect(assetQueryOf(f)).toEqual({ recovery: ['none'] })
    expect(assetSentenceRows(f, { ...choices, recovery: true }, null).flatMap((r) => r.labels)).toEqual(['복구 계획 없음'])
  })
})

describe('마지막 백업 — 데이터 손실 허용 넘김(리뷰 R-291)', () => {
  const now = new Date('2026-12-23T09:00:00Z')
  it('지난 시간 > 허용이면 참 — 1시간 · 1일 · 1주', () => {
    expect(recoveryBackupOver('H1', '2026-12-23T07:59:00Z', now)).toBe(true)
    expect(recoveryBackupOver('H1', '2026-12-23T08:00:00Z', now)).toBe(false)
    expect(recoveryBackupOver('D1', '2026-12-22T08:59:59Z', now)).toBe(true)
    expect(recoveryBackupOver('D1', '2026-12-22T09:00:00Z', now)).toBe(false)
    expect(recoveryBackupOver('W1', '2026-12-16T08:00:00Z', now)).toBe(true)
  })
  it('허용이 비었거나 해당 없음이면 색 없음', () => {
    expect(recoveryBackupOver(null, '2020-01-01T00:00:00Z', now)).toBe(false)
    expect(recoveryBackupOver('NONE', '2020-01-01T00:00:00Z', now)).toBe(false)
  })
})

describe('보호설비 점검 주기(03-flows 26 "보호설비 점검 줄", 13-317 · 리뷰 R-269)', () => {
  it('n개월 뒤 — 그 달에 없는 날은 마지막 날, 해를 넘긴다', () => {
    expect(shiftDayMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(shiftDayMonths('2026-11-15', 3)).toBe('2027-02-15')
    expect(shiftDayMonths('2026-06-12', 6)).toBe('2026-12-12')
    expect(shiftDayMonths('2024-02-29', 12)).toBe('2025-02-28')
  })

  it('분기의 마지막 날', () => {
    expect(quarterEndOf('2026-12-24')).toBe('2026-12-31')
    expect(quarterEndOf('2026-01-01')).toBe('2026-03-31')
    expect(quarterEndOf('2026-05-10')).toBe('2026-06-30')
  })

  it('주기가 돌아옴 — 주기를 모르면 아님, 마지막 점검일이 비면 돌아옴, 다음 점검일이 이번 분기 끝 이하이면 돌아옴', () => {
    const today = '2026-12-24'
    expect(isInspectDue({}, today)).toBe(false)
    expect(isInspectDue({ inspect_cycle: '매주' }, today)).toBe(false)
    expect(isInspectDue({ inspect_cycle: '반기' }, today)).toBe(true)
    expect(isInspectDue({ inspect_cycle: '반기', last_inspected: '2026-06-12' }, today)).toBe(true)
    // 다음 점검일 2026-12-31 — 분기 마지막 날과 같으면 돌아옴
    expect(isInspectDue({ inspect_cycle: '분기', last_inspected: '2026-09-30' }, today)).toBe(true)
    // 다음 점검일 2027-01-01 — 다음 분기
    expect(isInspectDue({ inspect_cycle: '분기', last_inspected: '2026-10-01' }, today)).toBe(false)
    expect(isInspectDue({ inspect_cycle: '연 1회', last_inspected: '2026-03-02' }, today)).toBe(false)
  })

  it('n일 지남 — 오늘이 다음 점검일을 넘은 날수, 넘지 않았거나 값이 없으면 null', () => {
    expect(inspectOverdueDays({ inspect_cycle: '반기', last_inspected: '2026-06-12' }, '2026-12-20')).toBe(8)
    expect(inspectOverdueDays({ inspect_cycle: '반기', last_inspected: '2026-06-12' }, '2026-12-12')).toBeNull()
    expect(inspectOverdueDays({ inspect_cycle: '반기' }, '2026-12-20')).toBeNull()
    expect(inspectOverdueDays({ last_inspected: '2026-01-01' }, '2026-12-20')).toBeNull()
  })
})

describe('설치 위치의 같은 이름(03-decisions 13-353 ① · 13-355, 리뷰 R-299)', () => {
  it('같음 · 대소문자만 다름 · 앞뒤 공백만 다름은 같고, 가운데 글자가 다르면 다르다', () => {
    expect(sameLocationName('IDC-A', 'IDC-A')).toBe(true)
    expect(sameLocationName('IDC-A', 'idc-a')).toBe(true)
    expect(sameLocationName('  IDC-A ', 'IDC-A')).toBe(true)
    expect(sameLocationName('2층 서버실', '2층서버실')).toBe(false)
    expect(sameLocationName('IDC-A', 'IDC-B')).toBe(false)
  })

  it('거절 문구는 저장된 이름을 따옴표 안에 그대로, 조사는 끝 글자로', () => {
    expect(lifecycleKo.location.duplicateOf('IDC-A')).toBe("'IDC-A' 와 같은 이름입니다")
    expect(lifecycleKo.location.duplicateOf('2층 서버실')).toBe("'2층 서버실' 과 같은 이름입니다")
    expect(lifecycleKo.location.duplicateOf('본사 서버')).toBe("'본사 서버' 와 같은 이름입니다")
    expect(lifecycleKo.location.mergeTitle('2층 서버실')).toBe("'2층 서버실' 과 합침")
  })
})

// 무선 AP 약한 설정(03-flows 26 · 13-320 · 리뷰 R-272)
describe('무선 AP 약한 설정', () => {
  it('WPA · WEP · 없음 · 관리자 비밀번호 기본값이 약하다 — 빈 값은 약하지 않다', () => {
    for (const v of ['WPA', 'WEP', '없음']) expect(isWeakAttr('wifi_encryption', v)).toBe(true)
    for (const v of ['WPA3', 'WPA2-Enterprise', 'WPA2-Personal', '', null]) expect(isWeakAttr('wifi_encryption', v)).toBe(false)
    expect(isWeakAttr('admin_pw', '기본값')).toBe(true)
    expect(isWeakAttr('admin_pw', '변경함')).toBe(false)
    expect(isWeakAttr('ap_use', '외부인')).toBe(false)
    expect(weakAttrKeys({})).toEqual([])
    expect(weakAttrKeys(null)).toEqual([])
  })
  it('title 은 약한 값을 " · " 로 잇고, 약한 값이 없으면 null', () => {
    expect(weakTitleOf({ wifi_encryption: 'WEP', admin_pw: '기본값' })).toBe('암호화 WEP · 관리자 비밀번호 기본값')
    expect(weakTitleOf({ wifi_encryption: 'WPA3', admin_pw: '기본값' })).toBe('관리자 비밀번호 기본값')
    expect(weakTitleOf({ wifi_encryption: 'WPA3', admin_pw: '변경함' })).toBeNull()
  })
  it('건수 — 용도가 비면 합계에만', () => {
    expect(wirelessCountsOf([
      { ap_use: '업무', wifi_encryption: 'WPA3' },
      { ap_use: '업무', wifi_encryption: 'WEP' },
      { ap_use: '외부인', admin_pw: '기본값' },
      { wifi_encryption: '없음' },
    ])).toEqual({ aps: 4, weak: 3, workAps: 2, workWeak: 1, guestAps: 1, guestWeak: 1 })
    expect(wirelessCountsOf([])).toEqual({ aps: 0, weak: 0, workAps: 0, workWeak: 0, guestAps: 0, guestWeak: 0 })
  })
  it('"표시: 약한 설정" 은 값이 열렸을 때만 받는다', () => {
    const c = { classes: [], people: [], orgs: [], canRegister: false }
    expect(assetFilterOf({ mark: 'weak' }, { ...c, weak: true }).filter.mark).toBe('weak')
    expect(assetFilterOf({ mark: 'weak' }, { ...c, weak: false }).filter.mark).toBeUndefined()
    expect(assetFilterOf({ mark: 'public' }, { ...c, weak: true }).filter.mark).toBeUndefined()
  })
  // 인터넷 접속 통제(03-flows 26 · 13-322 · R-274) — 기능 · 기준 · 사용자 보임이 모두일 때만 칸에 값이 있다
  it('"표시: 인터넷 통제" 는 값이 열렸을 때만 받는다', () => {
    const c = { classes: [], people: [], orgs: [], canRegister: false }
    expect(assetFilterOf({ mark: 'internet' }, { ...c, internet: true }).filter.mark).toBe('internet')
    expect(assetFilterOf({ mark: 'internet' }, { ...c, internet: false }).filter.mark).toBeUndefined()
    expect(assetFilterOf({ mark: 'internet' }, { ...c, weak: true, mark: true }).filter.mark).toBeUndefined()
    expect(assetFilterOf({ mark: 'weak' }, { ...c, internet: true }).filter.mark).toBeUndefined()
  })
})

describe('서버 · 네트워크 작업 기록(03-flows 45 · 리뷰 R-276)', () => {
  const ok = { workedOn: '2026-12-20', kind: 'PART', workerType: 'VENDOR', vendor: '  예시 서버 정비  ', approverId: 'p-boss' }
  it('칸이 다 차면 문제없다 — 업체 이름은 앞뒤 공백을 빼고 본다', () => {
    expect(siteWorkProblem(ok, '2026-12-24', 'p-me')).toBeNull()
    expect(siteWorkProblem({ ...ok, workerType: 'PERSON', workerId: 'p-worker', vendor: null }, '2026-12-24', 'p-me')).toBeNull()
  })
  it('작업일 — 빈 값 · 없는 날 · 미래는 받지 않는다(오늘은 받는다)', () => {
    expect(siteWorkProblem({ ...ok, workedOn: '' }, '2026-12-24', null)?.field).toBe('workedOn')
    expect(siteWorkProblem({ ...ok, workedOn: '2026-02-30' }, '2026-12-24', null)?.field).toBe('workedOn')
    expect(siteWorkProblem({ ...ok, workedOn: '2026-12-25' }, '2026-12-24', null)?.message).toBe('미래 날짜 불가')
    expect(siteWorkProblem({ ...ok, workedOn: '2026-12-24' }, '2026-12-24', null)).toBeNull()
  })
  it('작업 종류 · 작업자 — 모르는 종류, 비운 임직원, 공백뿐인 업체 이름, 101자 업체 이름은 거절', () => {
    expect(siteWorkProblem({ ...ok, kind: 'MOVE' }, '2026-12-24', null)?.field).toBe('kind')
    expect(siteWorkProblem({ ...ok, workerType: 'PERSON', workerId: '' }, '2026-12-24', null)?.field).toBe('worker')
    expect(siteWorkProblem({ ...ok, vendor: '   ' }, '2026-12-24', null)?.field).toBe('worker')
    expect(siteWorkProblem({ ...ok, vendor: 'a'.repeat(SITE_WORK_VENDOR_MAX + 1) }, '2026-12-24', null)?.field).toBe('worker')
    expect(siteWorkProblem({ ...ok, workerType: 'X' }, '2026-12-24', null)?.field).toBe('worker')
  })
  it('승인자 — 비우면 거절, 기록하는 본인 · 작업자로 고른 임직원도 거절', () => {
    expect(siteWorkProblem({ ...ok, approverId: '' }, '2026-12-24', 'p-me')?.field).toBe('approver')
    expect(siteWorkProblem({ ...ok, approverId: 'p-me' }, '2026-12-24', 'p-me')?.message).toBe('승인자는 기록하는 본인 · 작업자 외의 사람이어야 합니다.')
    expect(siteWorkProblem({ ...ok, workerType: 'PERSON', workerId: 'p-boss' }, '2026-12-24', 'p-me')?.field).toBe('approver')
    // 업체 작업이면 작업자 칸의 임직원 id 는 보지 않는다
    expect(siteWorkProblem({ ...ok, workerId: 'p-boss' }, '2026-12-24', 'p-me')).toBeNull()
  })
  it('내용은 200자까지', () => {
    expect(siteWorkProblem({ ...ok, content: 'a'.repeat(SITE_WORK_CONTENT_MAX) }, '2026-12-24', null)).toBeNull()
    expect(siteWorkProblem({ ...ok, content: 'a'.repeat(SITE_WORK_CONTENT_MAX + 1) }, '2026-12-24', null)?.field).toBe('content')
  })
  it('건수 — 종류별 · 외부 업체 몫, 0건 종류도 칸이 있다', () => {
    const c = siteWorkCounts([{ kind: 'PART', vendor: true }, { kind: 'PART', vendor: false }, { kind: 'INSPECT', vendor: true }])
    expect(c.works).toBe(3)
    expect(c.vendor).toBe(2)
    expect(c.byKind.PART).toEqual({ count: 2, vendor: 1 })
    expect(c.byKind.CONFIG).toEqual({ count: 0, vendor: 0 })
    expect(Object.keys(c.byKind)).toEqual([...SITE_WORK_KINDS])
  })
  it('업체 이름 제안 — 공백 정리 · 같은 이름 하나 · 빈 값 뺌 · 가나다순', () => {
    expect(vendorSuggestions(['나라 정비', ' 가람 시스템 ', null], ['가람 시스템', '', undefined, '나라 정비'])).toEqual(['가람 시스템', '나라 정비'])
  })
})

describe('무상 수리 만료의 표기와 색(03-decisions 13-409 · 리뷰 R-362)', () => {
  it('1일 · 366일 뒤 · 당일 · 15일 전 — 문구는 한 가지, 이미 만료된 것만 회색', () => {
    const rows = [[1, '1일 전', 'd3'], [366, '366일 전', 'd0'], [0, '오늘', 'd3'], [-15, '15일 지남', 'd0'], [-802, '802일 지남', 'd0']] as const
    for (const [days, text, tone] of rows) {
      expect(daysLeftText('만료', days, 'bare')).toBe(text)
      expect(warrantyDayClass(days)).toBe(tone)
    }
    expect(warrantyDayClass(45)).toBe('d1')
    expect(warrantyDayClass(20)).toBe('d2')
    expect(warrantyDayClass(null)).toBe('')
    // 공통 dayClass 는 지난 날짜를 그대로 붉은색으로 둔다(계약 갱신 · 내용연수)
    expect(dayClass(-15)).toBe('d3')
  })
})

/**
 * 목록의 필터 유지(03-decisions 13-439 · 리뷰 R-400, docs/design/mockup/filter-keep-0101 2 · 3절) — 주소로 받는 모든 조건이 페이지 이동 ·
 * 필터 버튼 · 정보 카드(`keep` + `status`)와 필터 폼(`hidden` + 폼 칸)의 값에 든다. `ASSET_QUERY_KEYS` 에 조건을 더하고 여기서 빠뜨리면 실패한다.
 */
describe('assetListKeep', () => {
  const P = '11111111-1111-4111-8111-111111111111'
  const choices = {
    classes: [{ id: 'c1', name: '노트북' }], people: [{ id: P, name: '한가람' }], orgs: [{ id: 'o1', path: '개발팀' }], canRegister: true,
    recovery: true, mark: true, weak: true, internet: true, shared: true, locations: [{ id: 'l1', name: '본관 3층' }],
  }
  // 키마다 받는 값 하나 — `opStatus` 는 `status` 의 옛 이름이라 `status` 로 돌아온다
  const full: Record<(typeof ASSET_QUERY_KEYS)[number], string> = {
    classId: 'c1', status: 'IN_USE', statusOp: 'and', opStatus: 'IN_USE', holderId: P, orgId: 'o1', warranty: 'month', eol: 'thisYear',
    auditUnchecked: '1', managerLeft: '1', managerId: P, attrEmpty: 'def-1', q: '노트북', media: '1', carry: '1', security: 'fail',
    cloud: 'missing', domain: 'fail', recovery: 'none', mark: 'candidate', location: 'l1', due: 'warranty', osDetail: 'none', exceptLost: '1',
  }
  const keyOf = (k: string) => (k === 'opStatus' ? 'status' : k)

  it('모든 조건이 페이지 이동 · 필터 버튼 · 정보 카드의 값에 든다', () => {
    const { keep, status } = assetListKeep(assetFilterOf(full, choices))
    for (const k of ASSET_QUERY_KEYS) expect({ ...keep, ...status }, k).toHaveProperty(keyOf(k))
  })

  it('필터 폼 — 칸이 없는 조건은 숨은 칸에, 칸이 있는 조건은 숨은 칸에 싣지 않는다', () => {
    const { hidden } = assetListKeep(assetFilterOf(full, choices))
    for (const k of ASSET_QUERY_KEYS) {
      const form = (ASSET_FORM_KEYS as readonly string[]).includes(keyOf(k))
      expect(keyOf(k) in hidden, k).toBe(!form)
    }
  })

  it('조건 하나씩 — 그 조건만 걸어도 유지된다(반출 중 · 보조저장매체 · 표시가 빠지던 결함)', () => {
    for (const k of ASSET_QUERY_KEYS) {
      if (k === 'statusOp') continue
      const { keep, status } = assetListKeep(assetFilterOf({ [k]: full[k] }, choices))
      expect({ ...keep, ...status }, k).toHaveProperty(keyOf(k))
    }
  })

  it('"필터 해제" — 선택 칸에 없는 조건만 모두 빼고, 없으면 null', () => {
    const { cleared } = assetListKeep(assetFilterOf(full, choices))
    for (const k of ASSET_LINK_KEYS) expect(cleared, k).not.toHaveProperty(k)
    for (const k of ['classId', 'q', 'attrEmpty', 'mark', 'location']) expect(cleared, k).toHaveProperty(k)
    expect(assetListKeep(assetFilterOf({ classId: 'c1', q: 'x' }, choices)).cleared).toBeNull()
    expect(assetListKeep(assetFilterOf({ carry: '1', classId: 'c1' }, choices)).cleared).toEqual({ classId: ['c1'] })
  })
})
