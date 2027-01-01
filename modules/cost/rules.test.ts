import { describe, expect, it } from 'vitest'
// 아래 "대시보드 비용" 묶음은 03-flows 13 · 05-questions U7-1 ~ U7-5 · 단계 U-7 완료 조건을 본다.
import {
  accrualMonths, accrualsOffMonths, terminationBar, addMonths, allocateSoftware, applyTermination, autoContractMonths, baseMonthly, chainOf, changeFromPrevious, changeText, makesLoop, renewable, renewDateOf, renewTerm, sharesTarget, FX_MAX_AGE_DAYS, fxAged, fxBlockReason, fxLookupDay, type ContractFacts, changePct, monthTrend, idleSeatCover, idleSeatKrw, idleSeats, type IdleCoverTarget, coveredAt, coversMonth, extendsAt, extensionMonths, foreignAt, lastDayOf, leaveAccountCosts, leasedAssets, maxContractMonths, minorToText, monthlyAt, monthOf, monthsBetween, monthShareRows, nextSoftwareStart, nextTwelve, OUTSIDE_NOTE, partlyCoveredAt, percentOf, perHead, pickPlanRenewals, type PlanFacts, purchaseOf, type SeatFacts, sharesAt, softwareMark, softwareOver, softwarePart, type SoftwareShare, sortTeams, teamTableRows, byPayPart, payPartOf, planPayPart, teamPayParts, splitAcrossTargets, splitByMonth, splitPeople, splitRemaining, subtreeOf, summarizeHardware, textToMinor, toKrw, topAndRest, uncoveredPart, validContractMonths, windowLabel, yearChange,
} from './rules'
import {
  bookMissing as hwMissing, bookTotals as hwTotals, depreciationAt as hwMonth, disposalLossIn as hwLoss, hardwareBook as hwBook,
  replacementEstimate as hwRepl, summarizeHardware as hwSummary, type Purchase as HwPurchase,
} from './rules'
import { jobShares, termProgress, topShares } from './rules'
import { ko } from './locales/ko'
import { showDate } from '@/core/ui/date'
import { CONTRACT_TERM_MONTHS, termEndDay } from '@/core/domain/contract-term'
import type { IncidentStatus, OpStatus } from '@/core/domain/asset/types'

describe('기간의 달 목록', () => {
  it('시작·종료 달을 모두 넣는다', () => {
    expect(monthsBetween('2026-01-01', '2026-12-31').length).toBe(12)
    expect(monthsBetween('2026-01-01', '2026-12-31')[0]).toBe('2026-01')
    expect(monthsBetween('2026-01-01', '2026-12-31')[11]).toBe('2026-12')
  })

  it('하루만 걸친 달도 한 달로 센다', () => {
    // 일할 계산은 하지 않는다 — 03-flows 12.
    expect(monthsBetween('2026-01-31', '2026-02-01')).toEqual(['2026-01', '2026-02'])
  })

  it('해를 넘긴다', () => {
    expect(monthsBetween('2026-11-01', '2027-02-28'))
      .toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })

  it('거꾸로이거나 양식이 아니면 빈 목록', () => {
    expect(monthsBetween('2026-12-01', '2026-01-01')).toEqual([])
    expect(monthsBetween('2026-12', '2026-01-01')).toEqual([])
  })

  it('달만 잘라낸다', () => {
    expect(monthOf('2026-06-30')).toBe('2026-06')
  })
})

describe('달별 금액', () => {
  const months = monthsBetween('2026-01-01', '2026-12-31')

  it('연간은 나누고 나머지는 마지막 달에 몰아준다', () => {
    const got = splitByMonth('ANNUAL', '3960000', months)
    expect(got.length).toBe(12)
    expect(got[0]).toBe(330000n)
    expect(got.reduce((a, b) => a + b, 0n)).toBe(3960000n)
  })

  it('나누어떨어지지 않아도 합계가 정확히 맞는다', () => {
    const got = splitByMonth('ANNUAL', '1000000', months)
    expect(got[0]).toBe(83333n)
    expect(got[11]).toBe(83337n)
    // 1원씩 어긋나면 회계와 맞출 수 없다.
    expect(got.reduce((a, b) => a + b, 0n)).toBe(1000000n)
  })

  it('월간은 그 금액을 달마다 넣는다', () => {
    const got = splitByMonth('MONTHLY', '330000', months)
    expect(got.every((v) => v === 330000n)).toBe(true)
    expect(got.reduce((a, b) => a + b, 0n)).toBe(3960000n)
  })

  it('일회성도 기간으로 나눈다 — 화면에서 갈라 본다', () => {
    const got = splitByMonth('ONETIME', '3000000', months)
    expect(got[0]).toBe(250000n)
    expect(got.reduce((a, b) => a + b, 0n)).toBe(3000000n)
  })

  it('달이 없으면 빈 목록', () => {
    expect(splitByMonth('ANNUAL', '1000', [])).toEqual([])
  })
})

describe('중도 해지', () => {
  const months = monthsBetween('2026-01-01', '2026-12-31')
  const amounts = splitByMonth('ANNUAL', '3960000', months)

  it('해지 달 다음 달부터 0 이 된다', () => {
    const got = applyTermination(months, amounts, '2026-06-30')
    expect(got.slice(0, 6).every((v) => v === 330000n)).toBe(true)
    expect(got.slice(6).every((v) => v === 0n)).toBe(true)
    // 실제 지출 396만과 달라지는 것이 정상이다 — 두 숫자는 다른 질문에 답한다.
    expect(got.reduce((a, b) => a + b, 0n)).toBe(1980000n)
  })

  it('해지 달 중간이어도 그 달까지는 그대로 둔다', () => {
    const got = applyTermination(months, amounts, '2026-06-15')
    expect(got[5]).toBe(330000n)
    expect(got[6]).toBe(0n)
  })

  it('해지일이 없으면 그대로', () => {
    expect(applyTermination(months, amounts, null)).toEqual(amounts)
  })
})

describe('해지 창 열두 달 막대(리뷰 R-305)', () => {
  const months = accrualMonths('2027-01-01', 12)
  const states = (cells: { state: string }[]) => cells.map((c) => c.state).join(' ')

  it('결제 달 ✓ · 해지 달까지 유지 · 다음 달부터 0', () => {
    const cells = terminationBar(months, ['2027-01', '2027-02'], '2027-06-15')
    expect(cells).toHaveLength(12)
    expect(states(cells)).toBe('paid paid keep keep keep keep zero zero zero zero zero zero')
    expect(cells[5]!.period).toBe('2027-06')
    expect(cells[6]!.period).toBe('2027-07')
  })

  it('해지 뒤 달에 결제가 붙어 있으면 0 이 되지 않고 남는다', () => {
    expect(states(terminationBar(months, ['2027-09'], '2027-06-30'))).toBe('keep keep keep keep keep keep zero zero paid zero zero zero')
  })

  it('해지일이 비거나 날짜가 아니면 모두 유지', () => {
    expect(states(terminationBar(months, [], null))).toBe(Array(12).fill('keep').join(' '))
    expect(states(terminationBar(months, [], '2027-06'))).toBe(Array(12).fill('keep').join(' '))
  })

  it('12개월보다 긴 계약은 해지 달이 여섯째 칸에 오게 자르고, 처음 · 끝에서는 끝에 붙인다', () => {
    const long = accrualMonths('2026-01-01', 36)
    const mid = terminationBar(long, [], '2027-06-10')
    expect(mid.map((c) => c.period)[0]).toBe('2027-01')
    expect(mid[5]!.period).toBe('2027-06')
    expect(mid[6]!.state).toBe('zero')
    expect(terminationBar(long, [], '2026-02-01')[0]!.period).toBe('2026-01')
    expect(terminationBar(long, [], '2028-11-01').at(-1)!.period).toBe('2028-12')
    expect(terminationBar(long, [], '2030-01-01').at(-1)!.period).toBe('2028-12')
  })

  it('짧은 계약은 그 달 수만큼', () => {
    expect(terminationBar(accrualMonths('2027-01-01', 3), [], '2027-01-31').map((c) => c.state)).toEqual(['keep', 'zero', 'zero'])
  })
})

describe('원화 환산', () => {
  it('환율이 없으면 그대로 둔다', () => {
    expect(toKrw('3960000', null)).toBe('3960000')
  })

  it('외화는 환율을 곱해 원 단위로 반올림한다', () => {
    // USD 2,700 × 1,466.666667 = 3,960,000.0009 → 3,960,000
    expect(toKrw('2700', '1466.666667')).toBe('3960000')
  })

  it('반올림이 올라간다', () => {
    expect(toKrw('1', '1400.5')).toBe('1401')
    expect(toKrw('1', '1400.4')).toBe('1400')
  })

  it('소수점 금액도 센다', () => {
    expect(toKrw('100.50', '1400')).toBe('140700')
  })
})

describe('splitRemaining', () => {
  const months12 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)

  it('남긴 달의 금액을 총액에서 빼고 나머지에 쪼갠다', () => {
    // 396만원 계약의 1월에 33만원이 붙은 채 120만원으로 고친 경우.
    // 빼지 않으면 합계가 143만원이 됐다 (4-C 리뷰 치명 1).
    const out = splitRemaining('ANNUAL', '1200000', months12, new Set(['2026-01']), 330000n)
    expect(out[0]).toBeNull()
    const sum = out.reduce<bigint>((a, v) => a + (v ?? 0n), 0n)
    expect(sum).toBe(870000n)
    expect(sum + 330000n).toBe(1200000n)
  })

  it('나머지는 남은 달 중 마지막에 몰린다', () => {
    const out = splitRemaining('ANNUAL', '1200000', months12, new Set(['2026-01']), 330000n)
    expect(out[1]).toBe(79090n)
    expect(out[11]).toBe(79100n)
  })

  it('남긴 몫이 총액을 넘으면 남은 달은 0 이다', () => {
    const out = splitRemaining('ANNUAL', '300000', months12, new Set(['2026-01']), 500000n)
    expect(out.filter((v) => v !== null).every((v) => v === 0n)).toBe(true)
  })

  it('월납은 남긴 달이 있어도 나머지 달 금액이 그대로다', () => {
    const out = splitRemaining('MONTHLY', '100000', months12, new Set(['2026-03']), 100000n)
    expect(out[2]).toBeNull()
    expect(out[0]).toBe(100000n)
    expect(out[11]).toBe(100000n)
  })

  it('남긴 달이 없으면 splitByMonth 와 같다', () => {
    const a = splitRemaining('ANNUAL', '3960000', months12, new Set(), 0n)
    const b = splitByMonth('ANNUAL', '3960000', months12)
    expect(a).toEqual(b)
  })

  it('모든 달이 남으면 새로 만들 행이 없다', () => {
    const out = splitRemaining('ANNUAL', '1200000', months12, new Set(months12), 1200000n)
    expect(out.every((v) => v === null)).toBe(true)
  })
})

describe('roundToWon 부호', () => {
  it('-0.5 를 -1 로 내린다', () => {
    // BigInt('-0') 이 0n 이라 1 로 뒤집히던 자리 (4-C 리뷰 낮음 24)
    expect(toKrw('-0.5', null)).toBe('-1')
  })
  it('-100.5 는 -101', () => {
    expect(toKrw('-100.5', null)).toBe('-101')
  })
})

describe('플랜별 갱신일 — 플랜 계약, 없으면 소프트웨어 계약(03-flows 13)', () => {
  const plans = [{ id: 'p-full', name: '풀' }, { id: 'p-view', name: '뷰어' }, { id: 'p-dev', name: '데브' }]
  const days = (d: string) => (d === '2026-03-01' ? 10 : d === '2026-06-30' ? 130 : 999)

  it('플랜을 가리키는 계약이 있으면 그것, 없으면 소프트웨어 전체의 계약을 따른다', () => {
    const r = pickPlanRenewals(plans, [
      { planId: null, renewOn: '2026-06-30', live: true },
      { planId: 'p-full', renewOn: '2026-03-01', live: true },
    ], days)
    expect(r.map((x) => [x.planName, x.renewOn, x.from, x.renewDays])).toEqual([
      ['풀', '2026-03-01', 'PLAN', 10],
      ['뷰어', '2026-06-30', 'SOFTWARE', 130],
      ['데브', '2026-06-30', 'SOFTWARE', 130],
    ])
  })

  it('여럿이면 가장 이른 것 — 끝난 계약(해지·보관)은 보지 않는다', () => {
    const r = pickPlanRenewals(plans.slice(0, 1), [
      { planId: 'p-full', renewOn: '2026-01-01', live: false },
      { planId: 'p-full', renewOn: '2026-09-01', live: true },
      { planId: 'p-full', renewOn: '2026-06-30', live: true },
    ], days)
    expect(r[0]!.renewOn).toBe('2026-06-30')
  })

  it('플랜 계약이 끝났으면 소프트웨어 계약으로 돌아간다. 둘 다 없으면 없음', () => {
    expect(pickPlanRenewals(plans.slice(0, 1), [
      { planId: 'p-full', renewOn: '2026-03-01', live: false },
      { planId: null, renewOn: '2026-06-30', live: true },
    ], days)[0]!.from).toBe('SOFTWARE')
    expect(pickPlanRenewals(plans.slice(0, 1), [], days)[0]).toEqual({
      planId: 'p-full', planName: '풀', renewOn: null, renewDays: null, from: null,
    })
  })

  it('다른 플랜의 계약은 따르지 않는다', () => {
    const r = pickPlanRenewals(plans.slice(0, 2), [{ planId: 'p-full', renewOn: '2026-03-01', live: true }], days)
    expect(r[1]).toMatchObject({ planName: '뷰어', renewOn: null, from: null })
  })
})

// ══ 대시보드 비용 (단계 U-7) ══════════════════

/** 저장소가 만드는 것과 같은 월 환산을 붙인 계약. */
function contract(p: Partial<ContractFacts> & Pick<ContractFacts, 'id' | 'targets'>): ContractFacts {
  const base = {
    cycle: 'ANNUAL' as const, amountKrw: 1_200_000n, currency: 'KRW', amountMinor: 0n,
    startDay: '2026-01-01', endDay: '2026-12-31', autoRenew: false, terminatedDay: null, archived: false,
  }
  const c = { ...base, ...p, months: p.months ?? autoContractMonths(p.startDay ?? base.startDay, p.endDay ?? base.endDay) }
  const months = accrualMonths(c.startDay, c.months)
  const split = splitByMonth(c.cycle, c.amountKrw.toString(), months)
  const accruals = p.accruals ?? new Map(months.map((m, i) => [m, split[i]!]))
  return { ...c, amountMinor: p.amountMinor ?? c.amountKrw, accruals }
}
const sw = (softwareId: string, planId: string | null = null) => ({ assetId: null, softwareId, planId })
const hw = (assetId: string) => ({ assetId, softwareId: null, planId: null })

/** 완료 조건의 식. 사람 몫 + 미사용 + 공통 계약 = 합계. */
function balanced(a: ReturnType<typeof allocateSoftware>) {
  const people = [...a.byPerson.values()].reduce((s, x) => s + x, 0n)
  return people + a.unused + a.common
}

// 라벨의 날짜는 화면 날짜 표기 yyyy/mm/dd(design-system "날짜", 03-decisions 9-5, 리뷰 49) — 시안의 YY.MM.DD 가 아니다
describe('기간과 라벨 — 이번 달 1일부터 12개월', () => {
  it('2026-11 이면 해를 넘겨 2026/11/01~2027/10/31 이다', () => {
    const w = nextTwelve('2026-11')
    expect(w).toHaveLength(12)
    expect(w[0]).toBe('2026-11')
    expect(w[11]).toBe('2027-10')
    expect(windowLabel(w)).toBe('2026/11/01~2027/10/31')
    expect(windowLabel(nextTwelve('2026-12'))).toBe('2026/12/01~2027/11/30')
  })
  it('1월에 시작하면 그해 12월 31일까지, 2월에 끝나면 윤년은 29일 · 평년은 28일', () => {
    expect(windowLabel(nextTwelve('2027-01'))).toBe('2027/01/01~2027/12/31')
    expect(windowLabel(nextTwelve('2027-03'))).toBe('2027/03/01~2028/02/29')
    expect(windowLabel(nextTwelve('2026-03'))).toBe('2026/03/01~2027/02/28')
    expect(windowLabel(nextTwelve('2100-03'))).toBe('2100/03/01~2101/02/28')
    expect(windowLabel(nextTwelve('2099-03'))).toBe('2099/03/01~2100/02/28')
    expect(windowLabel(nextTwelve('1999-03'))).toBe('1999/03/01~2000/02/29')
    expect(lastDayOf('2026-02')).toBe('2026-02-28')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
  })
  it('화면 라벨 글자 그대로 — 연 비용 · 교체 예상가 · 머리의 기준 달', () => {
    expect(ko.dash.year(windowLabel(nextTwelve('2026-11')))).toBe('연 비용 (2026/11/01~2027/10/31 예상금액)')
    expect(ko.dash.replacement(windowLabel(nextTwelve('2027-03')))).toBe('교체 예상가 (2027/03/01~2028/02/29)')
    expect(ko.dash.basis(showDate('2026-11'))).toBe('2026/11 기준')
    expect(ko.dash.basis(showDate('2027-01'))).toBe('2027/01 기준')
    // 외화 문구의 최근 고시일도 같은 꼴(화면은 `showDate(f.date)` 로 넘긴다)
    expect(ko.dash.fxRef(showDate('2026-11-27'), '$', '1,385.2')).toBe('최근 고시 2026/11/27 · $1 = ₩1,385.2')
    // YY.MM.DD · YYYY년 M월 꼴이 어디에도 없다
    for (const s of [ko.dash.year(windowLabel(nextTwelve('2026-11'))), ko.dash.basis(showDate('2026-11'))]) {
      expect(s).not.toMatch(/(?<![\d/])\d{2}\.\d{2}\.\d{2}|\d{4}년/)
    }
  })
})

describe('여러 대상을 덮는 계약 — 대상 수로 똑같이, 나머지는 첫 대상(U7-3 (가))', () => {
  it('100원을 셋이 나누면 34 · 33 · 33', () => {
    expect(splitAcrossTargets(100n, ['a', 'b', 'c']).map((x) => x.amount)).toEqual([34n, 33n, 33n])
    expect(splitAcrossTargets(100n, [])).toEqual([])
  })
  it('자산과 소프트웨어가 섞인 계약은 두 숫자에 나뉘어 들어가고 두 번 세지 않는다', () => {
    const c = contract({ id: 'c', cycle: 'MONTHLY', amountKrw: 300_001n, startDay: '2026-11-01', endDay: '2026-11-30', targets: [sw('s1'), hw('a1'), hw('a2')] })
    const m = sharesAt([c], '2026-11')
    expect(m.software).toBe(100_001n)
    expect(m.assetLease).toBe(200_000n)
    expect(m.software + m.assetLease).toBe(300_001n)
  })
  it('일회성 계약은 월 환산에서 빼고 따로 센다(U7-3 (ㄱ)) — 자산 몫은 임대비에도 넣지 않는다', () => {
    const one = contract({ id: 'o', cycle: 'ONETIME', amountKrw: 1_200_000n, targets: [sw('s1'), hw('a1')] })
    const m = sharesAt([one], '2026-03')
    expect(m.software).toBe(0n)
    expect(m.softwareOneTime).toBe(50_000n)
    expect(m.assetLease).toBe(0n)
    // 카드 아래 "일회성 계약 ₩N(n건)" — 그달 몫을 낸 계약만 센다. 자산만 덮는 일회성 · 기간 밖은 세지 않는다
    const hwOnly = contract({ id: 'h', cycle: 'ONETIME', amountKrw: 600_000n, targets: [hw('a2')] })
    const later = contract({ id: 'l', cycle: 'ONETIME', amountKrw: 600_000n, startDay: '2026-06-01', endDay: '2026-11-30', targets: [sw('s2')] })
    expect(m.softwareOneTimeCount).toBe(1)
    expect(sharesAt([one, hwOnly, later], '2026-03').softwareOneTimeCount).toBe(1)
    expect(sharesAt([one, hwOnly, later], '2026-07').softwareOneTimeCount).toBe(2)
  })
})

// 월간 비용 나눠 보기(03-flows 13, 03-decisions 13-211 · 13-215, 리뷰 R-117)
describe('월간 비용 나눠 보기 — 월 결제 + 연 결제 월분 = 지금의 월간 비용', () => {
  it('주기로 가른다 — 월간은 월 결제, 연간 · 일회성은 연 결제 월분, 플랜 단가 줄은 덮는 계약의 주기(없으면 월 결제)', () => {
    expect(payPartOf({ cycle: 'MONTHLY' })).toBe('MONTHLY')
    expect(payPartOf({ cycle: 'ANNUAL' })).toBe('ANNUAL')
    expect(payPartOf({ cycle: 'ONETIME' })).toBe('ANNUAL')
    expect(payPartOf({ cycle: 'MONTHLY', kind: 'PLAN', payPart: 'ANNUAL' })).toBe('ANNUAL')
    expect(payPartOf({ cycle: 'MONTHLY', kind: 'PLAN' })).toBe('MONTHLY')
    // 13-182 판정 그대로 — 덮는 계약 없음 · 월 결제는 월 결제, 연 결제는 연 결제 월분, 일회성뿐(null)도 연 결제 월분
    expect(planPayPart({ cycle: 'MONTHLY', renewOn: null })).toBe('MONTHLY')
    expect(planPayPart({ cycle: 'ANNUAL', renewOn: '2027-01-01' })).toBe('ANNUAL')
    expect(planPayPart(null)).toBe('ANNUAL')
  })

  it('달마다 두 묶음의 소프트웨어 몫 합 = 전체 소프트웨어 몫(원 단위까지) — 나머지 달 · 해지 · 플랜 단가 줄 · 자산 몫이 섞여도', () => {
    const contracts: ContractFacts[] = [
      contract({ id: 'y', cycle: 'ANNUAL', amountKrw: 1_000_001n, startDay: '2026-01-01', endDay: '2026-12-31', targets: [sw('s1'), hw('a1')] }),
      contract({ id: 'm', cycle: 'MONTHLY', amountKrw: 33_333n, startDay: '2026-03-01', endDay: '2027-02-28', targets: [sw('s2')] }),
      contract({ id: 'o', cycle: 'ONETIME', amountKrw: 600_000n, startDay: '2026-01-01', endDay: '2026-12-31', targets: [sw('s1')] }),
      { ...contract({ id: 'p', cycle: 'MONTHLY', amountKrw: 0n, targets: [sw('s3', 'pl')] }), kind: 'PLAN', payPart: 'ANNUAL', accruals: new Map([['2026-11', 70_000n]]) },
      { ...contract({ id: 'q', cycle: 'MONTHLY', amountKrw: 0n, targets: [sw('s4', 'pq')] }), kind: 'PLAN', accruals: new Map([['2026-11', 9_999n]]) },
    ]
    const pay = byPayPart(contracts)
    expect(pay.MONTHLY.map((c) => c.id)).toEqual(['m', 'q'])
    expect(pay.ANNUAL.map((c) => c.id)).toEqual(['y', 'o', 'p'])
    for (const period of ['2026-01', '2026-06', '2026-11', '2026-12']) {
      const all = sharesAt(contracts, period).software
      expect(sharesAt(pay.MONTHLY, period).software + sharesAt(pay.ANNUAL, period).software, period).toBe(all)
    }
    // 2026-11 — 월 결제 33,333 + 9,999 · 연 결제 월분 83,333(자산 몫과 나눈 소프트웨어 몫) + 70,000. 일회성은 지금처럼 월간 비용 밖
    expect(sharesAt(pay.MONTHLY, '2026-11').software).toBe(33_333n + 9_999n)
    expect(sharesAt(pay.ANNUAL, '2026-11').software).toBe(sharesAt([contracts[0]!], '2026-11').software + 70_000n)
    expect(sharesAt(pay.ANNUAL, '2026-11').softwareOneTime).toBe(50_000n)
  })

  it('팀 막대의 두 칸 — 월 결제 몫이 팀 몫을 넘으면 팀 몫까지, 두 칸의 합은 늘 팀 몫', () => {
    expect(teamPayParts(100_000n, 30_000n)).toEqual({ monthlyKrw: '30000', annualKrw: '70000' })
    expect(teamPayParts(100_000n, 120_000n)).toEqual({ monthlyKrw: '100000', annualKrw: '0' })
    expect(teamPayParts(0n, 0n)).toEqual({ monthlyKrw: '0', annualKrw: '0' })
  })
})

describe('그달 금액 — 이어 붙이기 · 지난 갱신 · 해지(U7-5 (가))', () => {
  // 1,000,000원 · 12개월 → 83,333 × 11 + 마지막 달 83,337(나머지)
  const annual = (p: Partial<ContractFacts> = {}) =>
    contract({ id: 'a', amountKrw: 1_000_000n, startDay: '2026-01-01', endDay: '2026-12-31', targets: [sw('s1')], ...p })

  it('저장된 월 환산이 있으면 그 값 — 마지막 달의 나머지 · 손 보정 그대로', () => {
    const c = annual({ autoRenew: true })
    expect(monthlyAt(c, '2026-12')).toBe(83_337n)
    const fixed = annual({ accruals: new Map([['2026-12', 90_000n]]) })
    expect(monthlyAt(fixed, '2026-12')).toBe(90_000n)
  })
  it('자동 갱신이면 끝난 뒤의 달에 **기본 월액**(나머지 · 보정 전)을 이어 붙인다', () => {
    const c = annual({ autoRenew: true, accruals: new Map([['2026-12', 90_000n]]) })
    expect(baseMonthly(c)).toBe(83_333n)
    expect(monthlyAt(c, '2027-01')).toBe(83_333n)
    expect(monthlyAt(c, '2027-10')).toBe(83_333n)
  })
  it('자동 갱신이 아니면 끝난 뒤는 0, 계약 기간 안에 해지한 계약은 이어 붙이지 않는다', () => {
    expect(monthlyAt(annual(), '2027-01')).toBe(0n)
    expect(monthlyAt(annual({ autoRenew: true, terminatedDay: '2026-06-30' }), '2027-01')).toBe(0n)
  })
  // 13-433 · docs/flows/cost.md "자동 갱신 계약의 연장"
  it('보관해도 연장한다 — 보관은 비용을 변경하지 않는다(13-433 ②)', () => {
    expect(monthlyAt(annual({ autoRenew: true, archived: true }), '2027-01')).toBe(83_333n)
  })
  it('연장 중에 해지하면 해지 월까지 연장하고 다음 달부터 0(13-433 ②)', () => {
    const c = annual({ autoRenew: true, terminatedDay: '2027-03-15' })
    expect(monthlyAt(c, '2027-01')).toBe(83_333n)
    expect(monthlyAt(c, '2027-03')).toBe(83_333n)
    expect(monthlyAt(c, '2027-04')).toBe(0n)
    expect(coversMonth(c, '2027-03')).toBe(true)
    expect(coversMonth(c, '2027-04')).toBe(false)
  })
  it('갱신 계약이 있으면 그 시작 월 전달까지만 연장한다(13-433 ①)', () => {
    const c = annual({ autoRenew: true, renewalFrom: '2027-03' })
    expect(monthlyAt(c, '2027-02')).toBe(83_333n)
    expect(monthlyAt(c, '2027-03')).toBe(0n)
    expect(coversMonth(c, '2027-03')).toBe(false)
    // 공백 없이 바로 이어지는 갱신 계약이면 연장하지 않는다
    expect(monthlyAt(annual({ autoRenew: true, renewalFrom: '2027-01' }), '2027-01')).toBe(0n)
  })
  it('일회성은 자동 갱신을 선택해도 연장하지 않는다(13-433 ③)', () => {
    const c = annual({ autoRenew: true, cycle: 'ONETIME' })
    expect(extendsAt(c, '2027-01')).toBe(false)
    expect(sharesAt([c], '2027-01').softwareOneTime).toBe(0n)
  })
  it('연장분 달 목록 — 저장된 행이 있는 달은 빼고 기본 월액(13-433 ④)', () => {
    const c = annual({ autoRenew: true, renewalFrom: '2027-03', accruals: new Map([['2027-01', 90_000n]]) })
    expect(extensionMonths(c, ['2026-12', '2027-01', '2027-02', '2027-03'])).toEqual([{ period: '2027-02', amountKrw: 83_333n }])
  })
  it('갱신일이 이미 지난 자동 갱신 계약도 이번 달부터 이어 붙어 월 환산이 0 으로 떨어지지 않는다', () => {
    const late = annual({ autoRenew: true, startDay: '2025-01-01', endDay: '2025-12-31' })
    expect(sharesAt([late], '2026-11').software).toBe(83_333n)
  })
  it('연 비용 — 12개월 합에 끝나는 자동 갱신 계약의 기본 월액이 들어간다', () => {
    const ends = contract({ id: 'e', amountKrw: 1_200_000n, startDay: '2026-03-01', endDay: '2027-02-28', autoRenew: true, targets: [sw('s1')] })
    const monthly = contract({ id: 'm', cycle: 'MONTHLY', amountKrw: 10_000n, startDay: '2026-11-01', endDay: '2027-04-30', targets: [sw('s2')] })
    // 26.11 ~ 27.02 저장분 100,000 × 4, 27.03 ~ 27.10 기본 월액 100,000 × 8 / 월간 10,000 × 6, 그 뒤 0
    expect(softwareOver([ends, monthly], nextTwelve('2026-11'))).toBe(1_200_000n + 60_000n)
  })
})

describe('시트로 나누기 — 사람 몫 + 미사용 + 공통 계약 = 월 환산(U7-2 (가))', () => {
  const people = (planId: string, n: number, from = 0): SeatFacts[] =>
    Array.from({ length: n }, (_, i) => ({ planId, personId: `p${from + i}`, shared: false }))

  it('상한 10시트 · 8시트 사용 — 1시트 100,000원, 미사용 2시트 200,000원', () => {
    const a = allocateSoftware([{ id: 'x', seatTotal: 10 }], people('x', 8), [{ planId: null, amount: 1_000_000n }])
    expect(a.byPerson.get('p0')).toBe(100_000n)
    expect(a.unused).toBe(200_000n)
    expect(a.unusedSeats).toBe(2)
    expect(a.common).toBe(0n)
    expect(balanced(a)).toBe(a.total)
  })
  it('시트를 넘겨 쓰면(33석에 34) 사용 시트로 나눠 미사용이 음수가 되지 않는다', () => {
    const a = allocateSoftware([{ id: 'x', seatTotal: 33 }], people('x', 34), [{ planId: null, amount: 330_000n }])
    expect(a.unused).toBe(0n)
    expect(a.unusedSeats).toBe(0)
    expect(a.seatOver).toBe(1)
    expect(a.byPerson.get('p33')).toBe(9_705n) // 330,000 ÷ 34
    expect(a.common).toBe(330_000n - 9_705n * 34n)
    expect(balanced(a)).toBe(a.total)
  })
  it('상한 없는 플랜만 있으면 사람에게 나누지 않고 공통 계약 — 시트 소비를 켠 계정이 있어도 넘치지 않는다', () => {
    const a = allocateSoftware([{ id: 'u', seatTotal: null }], people('u', 5), [{ planId: null, amount: 960_000n }])
    expect(a.usageBased).toBe(true)
    expect(a.byPerson.size).toBe(0)
    expect(a.common).toBe(960_000n)
    expect(balanced(a)).toBe(a.total)
  })
  it('전체 계약은 플랜 계약이 없는 상한 있는 플랜에만, 시트 비율로 나눈다', () => {
    const plans: PlanFacts[] = [{ id: 'biz', seatTotal: 10 }, { id: 'ent', seatTotal: 5 }, { id: 'free', seatTotal: null }]
    const seats = [...people('biz', 10), ...people('ent', 5, 10), ...people('free', 3, 20)]
    const shares: SoftwareShare[] = [{ planId: 'ent', amount: 500_000n }, { planId: null, amount: 1_000_000n }]
    const a = allocateSoftware(plans, seats, shares)
    expect(a.byPerson.get('p0')).toBe(100_000n) // biz 가 전체 계약 100만원을 모두 받음
    expect(a.byPerson.get('p10')).toBe(100_000n) // ent 는 자기 계약만
    expect(a.byPerson.has('p20')).toBe(false) // 상한 없는 플랜의 사람은 몫이 없다
    expect(a.seatCap).toBe(15)
    expect(balanced(a)).toBe(a.total)
  })
  it('받을 플랜이 없는 전체 계약 · 공용 계정 · 상한 0 · 사용 0 은 공통 계약으로 간다', () => {
    const onlyContracted = allocateSoftware([{ id: 'x', seatTotal: 3 }], people('x', 3), [
      { planId: 'x', amount: 300_000n }, { planId: null, amount: 77_777n },
    ])
    expect(onlyContracted.common).toBe(77_777n)
    expect(balanced(onlyContracted)).toBe(onlyContracted.total)

    const shared = allocateSoftware([{ id: 'x', seatTotal: 2 }], [{ planId: 'x', personId: null, shared: true }, { planId: 'x', personId: 'p1', shared: true }], [{ planId: null, amount: 200_000n }])
    expect(shared.byPerson.size).toBe(0)
    expect(shared.common).toBe(200_000n)

    const zero = allocateSoftware([{ id: 'x', seatTotal: 0 }], [], [{ planId: null, amount: 50_000n }])
    expect(zero.common).toBe(50_000n)
    expect(zero.unusedSeats).toBe(0)
    expect(balanced(zero)).toBe(zero.total)
  })
  it('나누어 떨어지지 않는 금액도 원 단위까지 맞는다 — 나머지는 공통 계약', () => {
    const a = allocateSoftware([{ id: 'x', seatTotal: 7 }, { id: 'y', seatTotal: 3 }], [...people('x', 4), ...people('y', 2, 4)], [{ planId: null, amount: 1_000_003n }])
    expect(balanced(a)).toBe(1_000_003n)
    expect(a.common).toBeGreaterThan(0n)
  })
  it('무작위 300가지 — 식이 늘 맞고 어느 몫도 음수가 아니다', () => {
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n }
    for (let k = 0; k < 300; k += 1) {
      const plans: PlanFacts[] = Array.from({ length: 1 + rnd(4) }, (_, i) => ({ id: `q${i}`, seatTotal: rnd(4) === 0 ? null : rnd(12) }))
      const seats: SeatFacts[] = []
      for (const p of plans) for (let i = 0; i < rnd(15); i += 1) seats.push({ planId: p.id, personId: rnd(6) === 0 ? null : `p${rnd(30)}`, shared: rnd(8) === 0 })
      const shares: SoftwareShare[] = Array.from({ length: 1 + rnd(3) }, () => ({
        planId: rnd(2) === 0 ? null : rnd(5) === 0 ? 'none' : plans[rnd(plans.length)]!.id,
        amount: BigInt(rnd(5_000_000)),
      }))
      const a = allocateSoftware(plans, seats, shares)
      expect(balanced(a), `경우 ${k}`).toBe(a.total)
      for (const v of [a.unused, a.common, ...a.byPerson.values()]) expect(v >= 0n, `경우 ${k}`).toBe(true)
    }
  })
})

describe('여러 소프트웨어 · 외화 계약 — 카드 전체의 합도 원 단위까지 맞는다', () => {
  // Skyvault 사용량 기준(USD) · Talkbase 플랜 계약 · 섞인 계약
  const usd = contract({
    id: 'skyvault', cycle: 'MONTHLY', currency: 'USD', amountMinor: 69_300n,
    amountKrw: BigInt(toKrw('693.00', '1385.000000')), startDay: '2026-11-01', endDay: '2027-10-31', targets: [sw('skyvault')],
  })
  const talkbase = contract({ id: 'sl', amountKrw: 5_940_000n, startDay: '2026-04-01', endDay: '2027-03-31', targets: [sw('talkbase', 'pro')] })
  const mixed = contract({ id: 'mx', cycle: 'MONTHLY', amountKrw: 100_000n, startDay: '2026-11-01', endDay: '2026-11-30', targets: [sw('talkbase'), sw('skyvault'), hw('a1')] })
  const plans: Record<string, PlanFacts[]> = { skyvault: [{ id: 'skyvault-u', seatTotal: null }], talkbase: [{ id: 'pro', seatTotal: 33 }] }
  const seats: Record<string, SeatFacts[]> = {
    skyvault: [], talkbase: Array.from({ length: 31 }, (_, i) => ({ planId: 'pro', personId: `p${i}`, shared: false })),
  }

  it('외화 계약은 계약의 환율로 원화가 되고, 사람 몫 + 미사용 + 공통 계약 = 월 환산', () => {
    const m = sharesAt([usd, talkbase, mixed], '2026-11')
    expect(m.software).toBe(959_805n + 495_000n + 33_334n + 33_333n)
    let sum = 0n
    for (const [id, shares] of m.bySoftware) sum += balanced(allocateSoftware(plans[id]!, seats[id]!, shares))
    expect(sum).toBe(m.software)
  })
  it('소프트웨어 줄의 외화 금액은 그달 월 환산의 원래 통화 금액(U7-4 (ㄴ)) — $693.00', () => {
    const m = sharesAt([usd, talkbase, mixed], '2026-11')
    expect(m.foreign.get('skyvault')).toEqual(new Map([['USD', 69_300n]]))
    expect(m.foreign.has('talkbase')).toBe(false)
    expect(minorToText(m.foreign.get('skyvault')!.get('USD')!)).toBe('693.00')
    // 연간 외화 계약은 금액 ÷ 기간 달 수
    const yearly = contract({ id: 'f', currency: 'USD', amountMinor: 270_000n, amountKrw: 3_739_500n, targets: [sw('sketchline')] })
    expect(foreignAt(yearly, '2026-05')).toBe(22_500n)
    expect(foreignAt(yearly, '2027-05')).toBe(0n) // 그달 세는 금액이 없으면 적지 않는다
  })
})

describe('팀 · 직무로 묶기 — 직속 조직, 퇴사자는 따로(U7-1)', () => {
  it('퇴사자 몫은 "퇴사자 (회수 대기)" 에, 디렉터리에 없는 사람은 조직 없음에 — 합은 그대로', () => {
    const byPerson = new Map([['p1', 100n], ['p2', 50n], ['p3', 30n], ['p4', 7n]])
    const people = new Map([
      ['p1', { orgId: 'dev', jobRoleId: 'eng', left: false }],
      ['p2', { orgId: 'dev', jobRoleId: null, left: false }],
      ['p3', { orgId: 'biz', jobRoleId: 'eng', left: true }],
    ])
    const team = splitPeople(byPerson, people, (p) => p.orgId)
    expect(team.groups.get('dev')).toEqual({ amount: 150n, people: 2 })
    expect(team.groups.get(null)).toEqual({ amount: 7n, people: 1 })
    expect(team.left).toEqual({ amount: 30n, people: 1 })
    const job = splitPeople(byPerson, people, (p) => p.jobRoleId)
    expect(job.groups.get(null)).toEqual({ amount: 57n, people: 2 })
    const total = [...team.groups.values()].reduce((s, g) => s + g.amount, 0n) + team.left.amount
    expect(total).toBe(187n)
  })
  it('조직 화면은 하위 조직을 포함해 더한다', () => {
    const orgs = [{ id: 'all', parentId: null }, { id: 'prod', parentId: 'all' }, { id: 'dev', parentId: 'prod' }, { id: 'ops', parentId: 'all' }]
    expect([...subtreeOf('prod', orgs)].sort()).toEqual(['dev', 'prod'])
    expect(subtreeOf('all', orgs).size).toBe(4)
  })
  it('1인당 평균은 원 단위 내림, 사람이 없으면 없다', () => {
    expect(perHead(1_486_000n, 11)).toBe(135_090n)
    expect(perHead(1n, 0)).toBeNull()
  })
})

describe('하드웨어 — 구매가 · 구매가 없음 · 교체 예정(7-3, U7-5)', () => {
  const tenLaptops = contract({
    id: 'buy', cycle: 'ONETIME', amountKrw: 28_900_003n, startDay: '2026-02-03', endDay: '2029-02-02',
    targets: Array.from({ length: 10 }, (_, i) => hw(`n${i}`)),
  })

  it('같은 자산에 계약 연동과 개별 구매가가 함께 있으면 계약 값만 쓴다 — 나머지는 첫 자산', () => {
    const assets = [
      { id: 'n0', purchasePrice: 1_000n, purchasedAt: '2026-01-01' },
      { id: 'n1', purchasePrice: null, purchasedAt: null },
      { id: 'm1', purchasePrice: 1_200_000n, purchasedAt: '2025-06-01' },
      { id: 'z1', purchasePrice: null, purchasedAt: null },
    ]
    const p = purchaseOf(assets, [tenLaptops])
    expect(p.get('n0')).toMatchObject({ source: 'CONTRACT', amount: 2_890_003n, day: '2026-02-03', contracts: [{ id: 'buy', assets: 10 }] })
    expect(p.get('n1')).toMatchObject({ source: 'CONTRACT', amount: 2_890_000n })
    expect(p.get('m1')).toEqual({ source: 'MANUAL', amount: 1_200_000n, day: '2025-06-01' })
    expect(p.has('z1')).toBe(false)
  })
  it('자산 · 소프트웨어가 섞인 구매 계약은 대상 수(셋)로 나눈 몫만 자산에 간다', () => {
    const c = contract({ id: 'mix', cycle: 'ONETIME', amountKrw: 900n, targets: [sw('s'), hw('a'), hw('b')] })
    const p = purchaseOf([{ id: 'a', purchasePrice: null, purchasedAt: null }, { id: 'b', purchasePrice: null, purchasedAt: null }], [c])
    expect(p.get('a')!.amount + p.get('b')!.amount).toBe(600n)
  })
  it('보유 합계 · 구매가 없음(임대 대상 제외) · 교체 예정(지난 것 포함, 따로 셈)', () => {
    const window = nextTwelve('2026-11')
    const held = [
      { id: 'n0', eolUntil: '2027-10-31' }, // 기간 끝 날 — 교체 예정
      { id: 'n1', eolUntil: '2027-11-01' }, // 기간 밖
      { id: 'old', eolUntil: '2026-03-31' }, // 이미 지남 — 교체 예정 + 지남
      { id: 'lease', eolUntil: null }, // 임대 — 구매가 없음에 세지 않음
      { id: 'none', eolUntil: null }, // 구매가 없음
    ].map((h) => ({ ...h, opStatus: 'IN_USE' as const, incidentStatus: 'NONE' as const }))
    const prices = purchaseOf(
      [...held.map((h) => ({ id: h.id, purchasePrice: null, purchasedAt: null })), { id: 'old', purchasePrice: 500_000n, purchasedAt: null }],
      [tenLaptops],
    )
    prices.set('old', { source: 'MANUAL', amount: 500_000n, day: null })
    const rent = contract({ id: 'rent', cycle: 'MONTHLY', amountKrw: 50_000n, startDay: '2026-01-01', endDay: '2027-12-31', targets: [hw('lease')] })
    const ended = contract({ id: 'gone', cycle: 'MONTHLY', amountKrw: 50_000n, terminatedDay: '2026-05-31', targets: [hw('none')] })
    const s = summarizeHardware(held, prices, leasedAssets([rent, ended, tenLaptops]), window)
    expect(s.heldCount).toBe(5)
    expect(s.heldPrice).toBe(2_890_003n + 2_890_000n + 500_000n)
    expect(s.noPriceCount).toBe(1)
    expect(s.pricedCount).toBe(3)
    expect(s.replacementCount).toBe(2)
    expect(s.replacementPrice).toBe(2_890_003n + 500_000n)
    expect(s.replacementOverdue).toBe(1)
    expect(sharesAt([rent], '2026-11').assetLease).toBe(50_000n)
  })
})

describe('나눠 보기의 작은 규칙', () => {
  it('앞의 여섯 줄과 "그 외" — 여섯 줄 이하면 나머지가 없다', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ amount: BigInt(9 - i) }))
    const t = topAndRest(rows, 6)
    expect(t.top).toHaveLength(6)
    expect(t.rest).toEqual({ amount: 6n, count: 3 })
    expect(topAndRest(rows.slice(0, 6), 6).rest).toBeNull()
    expect(topAndRest(rows.slice(0, 7), 6).rest).toEqual({ amount: 3n, count: 1 })
  })
  it('비율은 소수 첫째 자리, 합계 0 이면 0', () => {
    expect(percentOf(1_180_000n, 4_812_000n)).toBe(24.5)
    expect(percentOf(1n, 0n)).toBe(0)
  })
  it('보조 단위 ↔ 소수 문자열', () => {
    expect(textToMinor('693')).toBe(69_300n)
    expect(textToMinor('693.5')).toBe(69_350n)
    expect(textToMinor('-0.07')).toBe(-7n)
    expect(minorToText(22_500n)).toBe('225.00')
    expect(minorToText(-7n)).toBe('-0.07')
  })
})

// 목록 필터 버튼(03-decisions 13-3 · 13-5) — 갱신 임박 · 계약 버튼
describe('필터 버튼 — 갱신 임박 · 계약', () => {
  it('갱신 임박은 90일 안이거나 이미 지난 갱신 — 갱신 목록과 같은 창, 해지 · 보관(null)은 빠진다(03-decisions 13-103)', async () => {
    const { renewSoon, RENEW_SOON_DAYS } = await import('./rules')
    expect(RENEW_SOON_DAYS).toBe(90)
    expect(renewSoon(90)).toBe(true)
    expect(renewSoon(91)).toBe(false)
    expect(renewSoon(61)).toBe(true)
    expect(renewSoon(0)).toBe(true)
    expect(renewSoon(-10)).toBe(true)
    expect(renewSoon(null)).toBe(false)
  })

  it('보관은 다른 버튼에 들지 않고, 해지는 진행 중이 아니며, 90일 안 갱신은 진행 중의 일부다', async () => {
    const { contractButtons } = await import('./rules')
    expect(contractButtons({ archivedAt: '2026-01-01', terminatedAt: '2025-12-01', renewDays: null, renewed: false })).toEqual(['archived'])
    expect(contractButtons({ archivedAt: null, terminatedAt: '2026-01-01', renewDays: null, renewed: false })).toEqual(['terminated'])
    expect(contractButtons({ archivedAt: null, terminatedAt: null, renewDays: 30, renewed: false })).toEqual(['live', 'renew'])
    expect(contractButtons({ archivedAt: null, terminatedAt: null, renewDays: 200, renewed: false })).toEqual(['live'])
  })

  it('계약별 막대의 상태 — 30일 안 빨강 · 90일 안 주황 · 종료 후 연장 없음 · 해지는 종료(03-decisions 13-414, 리뷰 R-369)', async () => {
    const { contractBarState, RENEW_URGENT_DAYS } = await import('./rules')
    expect(RENEW_URGENT_DAYS).toBe(30)
    const today = '2026-12-31'
    const at = (o: Partial<Parameters<typeof contractBarState>[0]>) =>
      contractBarState({ cycle: 'ANNUAL', endDate: '2027-12-31', autoRenew: false, terminatedAt: null, renewed: false, renewDays: 200, ...o }, today)
    // 경계 — 91일은 진행 중, 90 · 31일은 90일 안, 30일 · 당일 · 갱신일만 지난 것은 30일 안
    expect([91, 90, 31, 30, 0, -3].map((renewDays) => at({ renewDays }))).toEqual(['live', 'soon', 'soon', 'urgent', 'urgent', 'urgent'])
    // 종료일 당일은 아직 종료가 아니고, 다음 날부터 종료
    expect(at({ endDate: today, renewDays: 0 })).toBe('urgent')
    expect(at({ endDate: '2026-12-30', renewDays: -1 })).toBe('ended')
    // 갱신일을 따로 적은 계약도 종료일로 종료를 정한다
    expect(at({ endDate: '2026-12-30', renewDays: -40 })).toBe('ended')
    // 자동 갱신은 비용이 이어지므로 종료가 아니라 지난 갱신
    expect(at({ endDate: '2026-12-30', renewDays: -1, autoRenew: true })).toBe('urgent')
    // 이미 갱신한 계약은 종료일이 지나도 진행 중
    expect(at({ endDate: '2026-12-30', renewDays: null, renewed: true })).toBe('live')
    // 일회성 — 종료 전에는 진행 중, 지나면 종료(자동 갱신 표시가 있어도)
    expect(at({ cycle: 'ONETIME', renewDays: null })).toBe('live')
    expect(at({ cycle: 'ONETIME', endDate: '2026-12-30', renewDays: null, autoRenew: true })).toBe('ended')
    // 해지는 날짜 · 뒤 계약과 관계없이 종료
    expect(at({ terminatedAt: '2026-12-01', renewDays: null })).toBe('ended')
    expect(at({ terminatedAt: '2026-12-01', renewDays: null, renewed: true })).toBe('ended')
  })

  it('뒤 계약이 있는 계약은 갱신을 처리한 것 — 진행 중이지만 90일 안 갱신에 들지 않는다(13-169 ②, 리뷰 R-73)', async () => {
    const { contractButtons } = await import('./rules')
    expect(contractButtons({ archivedAt: null, terminatedAt: null, renewDays: 30, renewed: true })).toEqual(['live'])
    expect(contractButtons({ archivedAt: null, terminatedAt: null, renewDays: -10, renewed: true })).toEqual(['live'])
    expect(contractButtons({ archivedAt: '2026-01-01', terminatedAt: null, renewDays: null, renewed: true })).toEqual(['archived'])
  })

  it('필터 · 카드의 날 수는 갱신 임박 상수와 같다 — "90일 안 갱신" · 계약 갱신 카드 · 갱신 임박 카드 "90일 안 n건"', async () => {
    const { RENEW_SOON_DAYS } = await import('./rules')
    expect(ko.filterRenewWithin).toBe(`${RENEW_SOON_DAYS}일 안 갱신`)
    // 계약 갱신 카드(13-193 ④) — 제목에 날 수가 없고, 아래 한 줄이 "90일 안 n건 · 지난 갱신 n건"
    expect(ko.dash.cardRenew).toBe('계약 갱신')
    expect(ko.dash.cardRenewSoon(RENEW_SOON_DAYS, 2)).toBe('90일 안 2건')
    expect(ko.dash.cardRenewPast(1)).toBe('지난 갱신 1건')
    // 소프트웨어 목록 90일 안 갱신 카드(13-236) — 제목은 필터와 같은 "90일 안 갱신", 보조 줄은 대시보드와 같은 꼴
    expect(ko.infoRenewSoon(RENEW_SOON_DAYS, 3)).toBe('90일 안 3건')
    expect(ko.infoRenewPast(1)).toBe('지난 갱신 1건')
  })
})

// ══ 이번 달에 셀 비용 표 (03-decisions 13-105, 리뷰 R-49) ══════════════════

describe('이번 달에 셀 비용 — 줄의 합 = 소프트웨어 월 환산(같은 읽기)', () => {
  const named = (c: ContractFacts, name: string) => ({ ...c, name })
  it('걸친 소프트웨어 계약만, 이달 분 큰 순 — 일회성 · 자산만 덮는 계약은 빠지고, 손 보정 ₩0 은 남는다', () => {
    const big = named(contract({ id: 'big', amountKrw: 4_800_000n, targets: [sw('pixelwave')] }), 'Pixelwave')
    const small = named(contract({ id: 'small', amountKrw: 1_036_000n, targets: [sw('1pw')] }), '1Password')
    const monthly = named(contract({ id: 'm', cycle: 'MONTHLY', amountKrw: 50_000n, startDay: '2026-01-01', endDay: '2026-12-31', targets: [sw('talkbase')] }), 'Talkbase')
    const zeroed = named(contract({ id: 'z', amountKrw: 600_000n, targets: [sw('meetly')], accruals: new Map([['2026-11', 0n]]) }), 'Meetly')
    const onetime = named(contract({ id: 'o', cycle: 'ONETIME', amountKrw: 900_000n, targets: [sw('pixelwave')] }), '설치비')
    const leased = named(contract({ id: 'l', amountKrw: 2_400_000n, targets: [hw('a1')] }), '복합기 임대')
    const later = named(contract({ id: 'later', amountKrw: 1_200_000n, startDay: '2027-01-01', endDay: '2027-12-31', targets: [sw('notewell')] }), 'Notewell')
    const all = [big, small, monthly, zeroed, onetime, leased, later]
    const rows = monthShareRows(all, '2026-11')
    expect(rows.map((r) => r.contractId)).toEqual(['big', 'small', 'm', 'z'])
    expect(rows.map((r) => r.share)).toEqual([400_000n, 86_333n, 50_000n, 0n])
    // 월간 계약은 금액이 한 달 치라 개월 수가 없다(화면 "월 결제" — 13-217)
    expect(rows.find((r) => r.contractId === 'm')!.months).toBeNull()
    expect(rows.find((r) => r.contractId === 'big')!.months).toBe(12)
    expect(rows.reduce((s, r) => s + r.share, 0n)).toBe(sharesAt(all, '2026-11').software)
  })

  it('소프트웨어 · 자산을 함께 덮는 계약은 소프트웨어 몫만 — 합은 그래도 월 환산과 같다', () => {
    const mixed = named(contract({ id: 'mix', amountKrw: 1_200_000n, targets: [sw('pixelwave'), hw('a1')] }), '묶음')
    const rows = monthShareRows([mixed], '2026-06')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.share).toBe(sharesAt([mixed], '2026-06').software)
    expect(rows[0]!.share).toBeLessThan(100_000n)
    expect(rows[0]!.softwareIds).toEqual(['pixelwave'])
  })
})

// ══ 계약 개월 수 (03-decisions 13-1, 리뷰 R-34) ══════════════════

describe('계약 개월 수 — 자동값은 시작일부터 종료일 다음 날까지 꽉 찬 달 수', () => {
  it('1년 계약은 끝나는 날을 어떻게 적어도 12 — 전날까지 · 같은 날까지 · 유예 15일 · 유예 20일', () => {
    expect(autoContractMonths('2026-12-01', '2027-11-30')).toBe(12)
    expect(autoContractMonths('2026-12-01', '2027-12-01')).toBe(12)
    expect(autoContractMonths('2026-12-01', '2027-12-15')).toBe(12)
    expect(autoContractMonths('2026-12-01', '2027-12-20')).toBe(12)
    // 예전 규칙(시작 달 ~ 종료일이 속한 달)은 뒤의 셋을 13 으로 셌다
    expect(monthsBetween('2026-12-01', '2027-12-01')).toHaveLength(13)
  })

  it('1월 31일에 시작하면 달 끝을 그 달 마지막 날로 맞춘다', () => {
    // 1월 31일 + 1달 = 2월 28일 — 2월 27일까지면 꽉 찬 한 달
    expect(autoContractMonths('2026-01-31', '2026-02-27')).toBe(1)
    // 윤년은 2월 29일
    expect(autoContractMonths('2024-01-31', '2024-02-28')).toBe(1)
    // 1월 31일 + 2달 = 3월 31일 — 3월 29일까지면 아직 한 달
    expect(autoContractMonths('2026-01-31', '2026-03-29')).toBe(1)
    expect(autoContractMonths('2026-01-31', '2026-03-30')).toBe(2)
    expect(autoContractMonths('2026-01-31', '2027-01-30')).toBe(12)
  })

  it('한 달이 안 되면 1, 날짜가 아니거나 거꾸로면 1', () => {
    expect(autoContractMonths('2026-05-10', '2026-05-10')).toBe(1)
    expect(autoContractMonths('2026-05-10', '2026-05-30')).toBe(1)
    expect(autoContractMonths('2026-12-01', '2026-01-01')).toBe(1)
    expect(autoContractMonths('2026-12', '2027-11-30')).toBe(1)
  })

  it('고칠 수 있는 범위는 1 ~ 날짜가 걸친 달 수 — 넘으면 막는다', () => {
    expect(maxContractMonths('2026-12-01', '2027-12-01')).toBe(13)
    expect(validContractMonths(12, '2026-12-01', '2027-12-01')).toBe(true)
    expect(validContractMonths(13, '2026-12-01', '2027-12-01')).toBe(true)
    expect(validContractMonths(14, '2026-12-01', '2027-12-01')).toBe(false)
    expect(validContractMonths(0, '2026-12-01', '2027-12-01')).toBe(false)
    expect(validContractMonths(1.5, '2026-12-01', '2027-12-01')).toBe(false)
  })
})

describe('계약 개월 수로 월 환산 — Pixelwave ₩10,868,000 · 2026/12/01 ~ 2027/12/01', () => {
  const months = accrualMonths('2026-12-01', autoContractMonths('2026-12-01', '2027-12-01'))

  it('행은 시작 달부터 12개 — 2027/12 가 붙지 않는다', () => {
    expect(months).toHaveLength(12)
    expect(months[0]).toBe('2026-12')
    expect(months[11]).toBe('2027-11')
  })

  it('달마다 ₩905,666 · 나머지는 마지막 달 · 합계는 계약 금액(예전 ÷ 13 = ₩836,000)', () => {
    const split = splitByMonth('ANNUAL', '10868000', months)
    expect(split[0]).toBe(905_666n)
    expect(split[11]).toBe(905_674n)
    expect(split.reduce((s, x) => s + x, 0n)).toBe(10_868_000n)
  })

  it('월간 계약은 월 금액을 계약 개월 수만큼 넣는다', () => {
    expect(splitByMonth('MONTHLY', '50000', accrualMonths('2026-11-01', 3))).toEqual([50_000n, 50_000n, 50_000n])
  })

  it('기본 월액 · 외화 원래 금액도 계약 개월 수로 나누고, 자동 갱신은 마지막 월 환산 다음 달부터 이어 붙는다', () => {
    const c = contract({
      id: 'pixelwave', amountKrw: 10_868_000n, amountMinor: 10_868_000n, startDay: '2026-12-01', endDay: '2027-12-01',
      autoRenew: true, targets: [sw('s1')],
    })
    expect(c.months).toBe(12)
    expect(baseMonthly(c)).toBe(905_666n)
    // 종료일이 속한 달(2027/12)에서 비지 않는다 — 종료일로 자르면 0 이었다
    expect(monthlyAt(c, '2027-11')).toBe(905_674n)
    expect(monthlyAt(c, '2027-12')).toBe(905_666n)
    expect(monthlyAt(c, '2028-01')).toBe(905_666n)
  })
})

describe('예전 규칙으로 만든 채 남은 월 환산 찾기', () => {
  const want = accrualMonths('2026-12-01', 12)
  const rows = (periods: string[], paid: string[] = [], note: string | null = null) =>
    periods.map((period) => ({ period, paid: paid.includes(period), note: paid.includes(period) ? note : null }))

  it('13달 행이 남아 있으면 어긋남, 12달이면 맞음', () => {
    expect(accrualsOffMonths(want, rows(monthsBetween('2026-12-01', '2027-12-01')))).toBe(true)
    expect(accrualsOffMonths(want, rows(want))).toBe(false)
  })

  it('결제가 붙어 밖에 남은 달 — "계약 기간 밖" 이 적혀 있으면 이미 다시 만든 것, 비어 있으면 예전 그대로', () => {
    expect(accrualsOffMonths(want, rows([...want, '2027-12'], ['2027-12'], `${OUTSIDE_NOTE} (2026-12-01 ~ 2027-12-01)`))).toBe(false)
    expect(accrualsOffMonths(want, rows([...want, '2027-12'], ['2027-12'], null))).toBe(true)
  })

  it('있어야 할 달이 비면 어긋남', () => {
    expect(accrualsOffMonths(want, rows(want.slice(0, 11)))).toBe(true)
  })
})

describe('이번 달에 걸친 계약 · 가장 이른 시작일(03-decisions 13-77 · 13-78, 리뷰 R-41)', () => {
  const window = nextTwelve('2026-11')
  const dec = contract({ id: 'dec', targets: [sw('s1')], startDay: '2026-12-01', endDay: '2027-11-30' })
  const nov = contract({ id: 'nov', targets: [sw('s2')], startDay: '2026-11-01', endDay: '2027-10-31' })

  it('걸친 계약은 월 환산이 들어가는 달로 읽는다 — 날짜가 걸쳐도 행이 없는 달은 걸치지 않는다(13-78)', () => {
    expect(coversMonth(nov, '2026-11')).toBe(true)
    expect(coversMonth(dec, '2026-11')).toBe(false)
    // 2025/11/15 ~ 2026/11/14 · 12개월 — 월 환산은 2025/11 ~ 2026/10. 11월 1 ~ 14일은 날짜로 걸치지만 걸친 계약이 아니다
    const mid = contract({ id: 'mid', targets: [sw('s3')], startDay: '2025-11-15', endDay: '2026-11-14' })
    expect(coversMonth(mid, '2026-11')).toBe(false)
    // 자동 갱신이면 이어 붙는 달도 걸친 것이다(monthlyAt 과 같은 규칙)
    expect(coversMonth({ ...mid, autoRenew: true }, '2026-11')).toBe(true)
    // 손 보정으로 ₩0 으로 고친 달도 행이 있으므로 걸친 것이다
    expect(coversMonth({ ...nov, accruals: new Map([...nov.accruals, ['2026-11', 0n]]) }, '2026-11')).toBe(true)
  })

  it('다음 달에 시작하는 계약만 있으면 그 시작일 — 여럿이면 가장 이른 것', () => {
    expect(nextSoftwareStart([dec], window)).toBe('2026-12-01')
    const feb = contract({ id: 'feb', targets: [sw('s4')], startDay: '2027-02-15', endDay: '2028-02-14' })
    expect(nextSoftwareStart([feb, dec], window)).toBe('2026-12-01')
  })

  it('이번 달에 걸친 계약이 하나라도 있으면 null — 손 보정 ₩0 도 걸친 계약이다', () => {
    expect(nextSoftwareStart([nov, dec], window)).toBeNull()
    const zero = { ...nov, accruals: new Map([...nov.accruals, ['2026-11', 0n]]) }
    expect(sharesAt([zero], '2026-11').software).toBe(0n)
    expect(nextSoftwareStart([zero, dec], window)).toBeNull()
  })

  it('연 비용 기간 밖 · 일회성 · 자산만 덮는 계약은 세지 않는다', () => {
    const late = contract({ id: 'late', targets: [sw('s5')], startDay: '2027-11-01', endDay: '2028-10-31' })
    const once = contract({ id: 'once', targets: [sw('s6')], cycle: 'ONETIME', startDay: '2026-12-01', endDay: '2027-11-30' })
    const lease = contract({ id: 'lease', targets: [hw('a1')], startDay: '2026-12-01', endDay: '2027-11-30' })
    expect(nextSoftwareStart([late, once, lease], window)).toBeNull()
    expect(nextSoftwareStart([], window)).toBeNull()
  })
})

// 계약 기간(03-decisions 13-96 조건 2, 리뷰 R-39) — 기간으로 센 종료일의 자동 개월 수가 그 기간과 같다.
// 다르면 "직접" 으로 바꿨을 때 계약 개월 수가 튄다.
describe('기간으로 센 종료일 — autoContractMonths 가 고른 개월 수와 같다', () => {
  it('모든 개월 수 × 말일 시작 · 1일 시작', () => {
    const starts = ['2026-01-31', '2026-01-30', '2026-02-28', '2024-02-29', '2026-04-30', '2026-12-31', '2026-12-01', '2026-03-01']
    for (const start of starts) {
      for (const months of CONTRACT_TERM_MONTHS) {
        const end = termEndDay(start, months)!
        expect(autoContractMonths(start, end), `${start} + ${months} → ${end}`).toBe(months)
      }
    }
  })
})

describe('대상마다 나누는 덮음(03-decisions 13-128)', () => {
  const asset = { assetId: 'a', softwareId: null, planId: null }
  const sw = (covered: boolean) => ({ assetId: null, softwareId: 's', planId: null, ...(covered ? { covered: new Set(['2026-12']) } : {}) })
  const other = { assetId: null, softwareId: 'o', planId: null }

  it('자산 + 덮인 소프트웨어 — 자산 몫만 남는다. 나머지는 첫 대상(자산)이 받는다', () => {
    expect(uncoveredPart(200_001n, [asset, sw(true)], '2026-12')).toBe(100_001n)
    expect(uncoveredPart(200_001n, [sw(true), asset], '2026-12')).toBe(100_000n)
  })
  it('덮이지 않은 달 · 덮인 대상이 없으면 금액 전부, 모두 덮이면 0', () => {
    expect(uncoveredPart(200_000n, [asset, sw(true)], '2027-01')).toBe(200_000n)
    expect(uncoveredPart(200_000n, [asset, other], '2026-12')).toBe(200_000n)
    expect(uncoveredPart(200_000n, [sw(true)], '2026-12')).toBe(0n)
  })
  it('전부 덮임은 "단가로 셈", 일부는 "일부 단가로 셈"', () => {
    expect(coveredAt({ targets: [sw(true)] }, '2026-12')).toBe(true)
    expect(coveredAt({ targets: [asset, sw(true)] }, '2026-12')).toBe(false)
    expect(partlyCoveredAt({ targets: [asset, sw(true)] }, '2026-12')).toBe(true)
    expect(partlyCoveredAt({ targets: [sw(true)] }, '2026-12')).toBe(false)
    expect(coveredAt({ targets: [] }, '2026-12')).toBe(false)
  })
  it('소프트웨어 하나의 몫 — 비교 줄의 "계약 ₩a"', () => {
    expect(softwarePart(200_000n, [asset, sw(true), other], 's')).toBe(66_666n)
    expect(softwarePart(200_000n, [sw(true), asset], 's')).toBe(100_000n)
  })
})

describe('소프트웨어 표지 — 이름 앞 두 글자(리뷰 R-65 자)', () => {
  it('한글 이름도 두 글자다 — 상세 머리가 한 글자이던 것', () => {
    expect(softwareMark('예시 협업 도구')).toBe('예시')
    expect(softwareMark('노트')).toBe('노트')
  })
  it('빈칸은 건너뛰고, 글자 그대로 둔다', () => {
    expect(softwareMark('  a b c')).toBe('ab')
    expect(softwareMark('Example Docs')).toBe('Ex')
  })
  it('한 글자 이름은 한 글자, 이모지는 반쪽이 남지 않는다', () => {
    expect(softwareMark('X')).toBe('X')
    expect(softwareMark('📦상자')).toBe('📦상')
  })
})

// ── 갱신 사슬 · 연도별 비용(03-decisions 13-166, 리뷰 R-72) ──
describe('갱신 — 단추가 있는 계약 · 같은 대상 · 기간(R-72)', () => {
  it('일회성 · 해지한 계약은 갱신이 없다 — 보관은 막지 않는다', () => {
    expect(renewable({ cycle: 'ANNUAL', terminatedAt: null, renewed: false })).toBe(true)
    expect(renewable({ cycle: 'MONTHLY', terminatedAt: null, renewed: false })).toBe(true)
    expect(renewable({ cycle: 'ONETIME', terminatedAt: null, renewed: false })).toBe(false)
    expect(renewable({ cycle: 'ANNUAL', terminatedAt: '2026-06-30', renewed: false })).toBe(false)
  })

  it('뒤 계약이 이미 있으면 갱신이 없다 — 갱신을 처리한 계약(13-169 ②, 리뷰 R-73)', () => {
    expect(renewable({ cycle: 'ANNUAL', terminatedAt: null, renewed: true })).toBe(false)
    expect(renewable({ cycle: 'MONTHLY', terminatedAt: null, renewed: true })).toBe(false)
  })

  it('같은 대상 = 대상 줄이 하나 이상 같다, 소프트웨어는 플랜까지', () => {
    const sw = (softwareId: string, planId: string | null = null) => ({ assetId: null, softwareId, planId })
    const asset = (assetId: string) => ({ assetId, softwareId: null, planId: null })
    expect(sharesTarget([sw('s1')], [sw('s1')])).toBe(true)
    expect(sharesTarget([sw('s1'), asset('a1')], [asset('a1'), asset('a2')])).toBe(true)
    expect(sharesTarget([sw('s1')], [sw('s2')])).toBe(false)
    // 소프트웨어 전체 계약과 그 소프트웨어 한 플랜의 계약은 다른 대상이다
    expect(sharesTarget([sw('s1')], [sw('s1', 'p1')])).toBe(false)
    expect(sharesTarget([sw('s1', 'p1')], [sw('s1', 'p1')])).toBe(true)
    // 자산 id 와 소프트웨어 id 가 같은 글자여도 섞이지 않는다
    expect(sharesTarget([asset('x')], [sw('x')])).toBe(false)
    expect(sharesTarget([], [sw('s1')])).toBe(false)
  })

  it('기간 — 앞 계약 종료일 다음 날부터 같은 길이, 개월 수는 그 값', () => {
    // 연간 — 말일을 지킨다(termEndDay)
    expect(renewTerm({ startDate: '2025-12-01', endDate: '2026-11-30', months: 12 })).toEqual({ startDate: '2026-12-01', endDate: '2027-11-30', months: 12 })
    expect(renewTerm({ startDate: '2026-03-01', endDate: '2026-03-31', months: 1 })).toEqual({ startDate: '2026-04-01', endDate: '2026-04-30', months: 1 })
    // 2년
    expect(renewTerm({ startDate: '2024-01-15', endDate: '2026-01-14', months: 24 })).toEqual({ startDate: '2026-01-15', endDate: '2028-01-14', months: 24 })
    // 직접(고르는 기간이 아님) — 같은 날 수, 개월 수는 앞 값이되 새 날짜가 걸친 달 수를 넘지 않는다
    const direct = renewTerm({ startDate: '2026-01-10', endDate: '2026-03-20', months: 3 })
    expect(direct).toEqual({ startDate: '2026-03-21', endDate: '2026-05-29', months: 3 })
    expect(renewTerm({ startDate: '2026-01-31', endDate: '2026-02-01', months: 2 })).toEqual({ startDate: '2026-02-02', endDate: '2026-02-03', months: 1 })
  })

  it('갱신일 — 앞 계약의 (종료일 − 갱신일) 간격만큼 새 종료일 앞, 앞 계약 갱신일이 비면 빈 값(13-174 ②)', () => {
    // 종료 15일 전에 갱신하던 계약은 새 계약도 새 종료 15일 전
    expect(renewDateOf({ endDate: '2026-12-28', renewDate: '2026-12-13' }, '2027-12-28')).toBe('2027-12-13')
    // 월간 — 말일이 바뀌어도 날 수로 잰다
    expect(renewDateOf({ endDate: '2026-03-31', renewDate: '2026-03-24' }, '2026-04-30')).toBe('2026-04-23')
    // 종료일에 갱신 · 갱신일 없음
    expect(renewDateOf({ endDate: '2026-11-30', renewDate: '2026-11-30' }, '2027-11-30')).toBe('2027-11-30')
    expect(renewDateOf({ endDate: '2026-11-30', renewDate: null }, '2027-11-30')).toBeNull()
  })
})

describe('외화 계약의 환율 — 앞날이 기준일일 때(13-174 ①, 03-flows 13)', () => {
  const today = '2026-12-04'
  const quote = (on: string) => ({ rate: '1380', source: '한국수출입은행 매매기준율', on })

  it('찾는 날 — 기준일이 오늘보다 뒤면 오늘, 오늘이거나 지났으면 기준일', () => {
    expect(fxLookupDay('2026-12-30', today)).toBe(today)
    expect(fxLookupDay(today, today)).toBe(today)
    expect(fxLookupDay('2026-11-20', today)).toBe('2026-11-20')
  })

  it('기준일 = 오늘 + 26일, 오늘 고시만 있음 → 그 고시 · ageDays 0 · 막지 않는다', () => {
    const base = '2026-12-30'
    const found = fxAged(quote(today), base, today)
    expect(found).toEqual({ ...quote(today), ageDays: 0 })
    expect(fxBlockReason('USD', base, today, found)).toBeNull()
  })

  it('기준일 = 오늘 + 26일, 마지막 고시 = 오늘 − 8일 → 막힘, 문구의 날 수는 오늘부터 8', () => {
    const base = '2026-12-30'
    const found = fxAged(quote('2026-11-26'), base, today)
    expect(found.ageDays).toBe(8)
    expect(fxBlockReason('USD', base, today, found)).toBe(
      '가장 최근 USD 고시가 2026/11/26 자로 8일 지났습니다. 자동 적용을 끄고 직접 입력하십시오.',
    )
    // 상한 그대로 — 오늘부터 7일이면 쓴다
    expect(FX_MAX_AGE_DAYS).toBe(7)
    expect(fxBlockReason('USD', base, today, fxAged(quote('2026-11-27'), base, today))).toBeNull()
  })

  it('기준일이 지난날이면 지금 결과 그대로 — 기준일부터 잰다', () => {
    const base = '2026-11-20'
    expect(fxAged(quote('2026-11-18'), base, today).ageDays).toBe(2)
    const old = fxAged(quote('2026-11-10'), base, today)
    expect(old.ageDays).toBe(10)
    expect(fxBlockReason('USD', base, today, old)).toBe(
      '가장 최근 USD 고시가 2026/11/10 자로 10일 지났습니다. 자동 적용을 끄고 직접 입력하십시오.',
    )
    expect(fxBlockReason('USD', '2020-03-02', today, null)).toBe(
      '2020/03/02 이전의 USD 고시 환율이 없습니다. 자동 적용을 끄고 당시 적용 환율을 직접 입력하십시오.',
    )
  })

  it('고시가 아예 없으면 막고, 앞날 기준일이면 문구의 날짜는 찾은 날(오늘)이다', () => {
    expect(fxBlockReason('USD', '2026-12-30', today, null)).toBe(
      '2026/12/04 이전의 USD 고시 환율이 없습니다. 자동 적용을 끄고 당시 적용 환율을 직접 입력하십시오.',
    )
  })
})

describe('갱신 사슬 · 연도별 비용(R-72)', () => {
  const link = (id: string, previousId: string | null, startDate: string, createdAt = 0) => ({ id, previousId, startDate, createdAt })

  it('사슬 전체 — 앞 · 뒤 모두, 오래된 순', () => {
    const links = [link('c', 'b', '2026-01-01'), link('a', null, '2024-01-01'), link('b', 'a', '2025-01-01'), link('x', null, '2025-06-01')]
    for (const id of ['a', 'b', 'c']) expect(chainOf(links, id).map((l) => l.id)).toEqual(['a', 'b', 'c'])
    expect(chainOf(links, 'x').map((l) => l.id)).toEqual(['x'])
    expect(chainOf(links, 'missing')).toEqual([])
  })

  it('한 계약을 두 번 갱신했으면 갈래 둘 다 든다 — 시작일 → 만든 때 → id 순', () => {
    const links = [link('a', null, '2025-01-01'), link('b2', 'a', '2026-01-01', 2), link('b1', 'a', '2026-01-01', 1)]
    expect(chainOf(links, 'b2').map((l) => l.id)).toEqual(['a', 'b1', 'b2'])
  })

  it('저장된 고리가 있어도 끝없이 돌지 않는다', () => {
    const links = [link('a', 'b', '2025-01-01'), link('b', 'a', '2026-01-01')]
    expect(chainOf(links, 'a').map((l) => l.id).sort()).toEqual(['a', 'b'])
  })

  it('고리 — 앞 계약에서 거슬러 가다 자기를 만나면 고리, 자기 자신도 고리', () => {
    const lookup = new Map<string, string | null>([['a', null], ['b', 'a'], ['c', 'b'], ['x', null]])
    expect(makesLoop('a', 'c', lookup)).toBe(true)
    expect(makesLoop('a', 'b', lookup)).toBe(true)
    expect(makesLoop('a', 'a', lookup)).toBe(true)
    expect(makesLoop('c', 'x', lookup)).toBe(false)
    expect(makesLoop('x', 'c', lookup)).toBe(false)
    // 이미 고리인 자료에서도 멈춘다
    expect(makesLoop('z', 'p', new Map([['p', 'q'], ['q', 'p']]))).toBe(false)
  })

  it('전년 대비 — 바로 앞 줄과 견준 %, 소수 첫째 자리 반올림, 앞 줄 없음 · 0 원은 "—"', () => {
    expect(changeFromPrevious(null, 2_400_000n)).toBeNull()
    expect(changeFromPrevious(0n, 2_400_000n)).toBeNull()
    expect(changeFromPrevious(2_400_000n, 2_600_000n)).toBe(8.3)
    expect(changeFromPrevious(2_400_000n, 2_400_000n)).toBe(0)
    expect(changeFromPrevious(2_600_000n, 2_400_000n)).toBe(-7.7)
    expect(changeFromPrevious(1_000n, 1_000_825n / 1000n)).toBe(0)
    // 반올림 경계 — 8.25% → 8.3, -8.25% → -8.3
    expect(changeFromPrevious(400n, 433n)).toBe(8.3)
    expect(changeFromPrevious(400n, 367n)).toBe(-8.3)
    expect(changeText(null)).toBe('—')
    expect(changeText(0)).toBe('0%')
    expect(changeText(8.3)).toBe('+8.3%')
    expect(changeText(-7.7)).toBe('-7.7%')
  })

  it('전년 대비는 주기가 같은 바로 앞 줄과만 — 주기가 다르면 "—"(13-174 ⑤, 리뷰 R-86 나)', () => {
    // 월간 ₩150,000(한 달 치) 뒤의 연간 ₩2,400,000(한 해 치) — 견주면 +1,500% 가 되지만 견줄 수 없는 두 금액이다
    expect(yearChange({ cycle: 'MONTHLY', krw: 150_000n }, { cycle: 'ANNUAL', krw: 2_400_000n })).toBeNull()
    expect(changeText(yearChange({ cycle: 'MONTHLY', krw: 150_000n }, { cycle: 'ANNUAL', krw: 2_400_000n }))).toBe('—')
    expect(yearChange({ cycle: 'ANNUAL', krw: 2_400_000n }, { cycle: 'ONETIME', krw: 500_000n })).toBeNull()
    // 같은 주기면 지금과 같다
    expect(yearChange({ cycle: 'ANNUAL', krw: 2_400_000n }, { cycle: 'ANNUAL', krw: 2_600_000n })).toBe(8.3)
    expect(yearChange({ cycle: 'MONTHLY', krw: 150_000n }, { cycle: 'MONTHLY', krw: 150_000n })).toBe(0)
    // 앞 줄이 없거나 앞 줄 금액이 0 이면 "—"
    expect(yearChange(null, { cycle: 'ANNUAL', krw: 2_400_000n })).toBeNull()
    expect(yearChange({ cycle: 'ANNUAL', krw: 0n }, { cycle: 'ANNUAL', krw: 2_400_000n })).toBeNull()
  })
})

describe('leaveAccountCosts — 퇴사 정리 상자 해제할 계정의 줄 금액 · 합계(03-decisions 13-179, 리뷰 R-94)', () => {
  const seat = new Map<string, bigint | null>([['pro', 12000n], ['team', 30000n], ['free', 0n], ['usd-no-fx', null]])
  const row = (id: string, planId: string | null, seatCounted = true) => ({ id, planId, seatCounted })

  it('줄마다 그 플랜의 1시트 월 단가, 합계는 금액이 붙은 줄의 합', () => {
    const got = leaveAccountCosts([row('a', 'pro'), row('b', 'team'), row('c', 'pro')], seat)
    expect(got.rows.map((r) => r.monthlyKrw)).toEqual(['12000', '30000', '12000'])
    expect(got.totalKrw).toBe('54000')
  })

  it('무료(0) · 단가 없음(지도에 없음) · 플랜 없음 · 환율 없음은 금액 없이 줄만, 합계에서 뺀다', () => {
    const got = leaveAccountCosts([row('a', 'pro'), row('b', 'free'), row('c', 'no-price'), row('d', null), row('e', 'usd-no-fx')], seat)
    expect(got.rows.map((r) => [r.id, r.monthlyKrw])).toEqual([['a', '12000'], ['b', null], ['c', null], ['d', null], ['e', null]])
    expect(got.totalKrw).toBe('12000')
  })

  it('비활성 줄 · 시트를 쓰지 않는 줄(셈에 들지 않음)은 금액 없이 줄만, 합계에서 뺀다(03-decisions 13-196)', () => {
    const got = leaveAccountCosts([row('active', 'pro'), row('suspended', 'team', false), row('no-seat', 'pro', false)], seat)
    expect(got.rows.map((r) => [r.id, r.monthlyKrw])).toEqual([['active', '12000'], ['suspended', null], ['no-seat', null]])
    expect(got.totalKrw).toBe('12000')
    expect(leaveAccountCosts([row('suspended', 'team', false)], seat).totalKrw).toBeNull()
  })

  it('금액이 붙은 줄이 하나도 없으면 합계도 없다 — "매월 ₩0" 을 보이지 않는다', () => {
    expect(leaveAccountCosts([row('a', 'free'), row('b', null)], seat).totalKrw).toBeNull()
    expect(leaveAccountCosts([], seat)).toEqual({ rows: [], totalKrw: null, reduceKrw: null, keepKrw: null })
  })
})

describe('leaveAccountCosts — 합계 두 줄(03-flows 3 "퇴사 정리 합계 나누기", 03-decisions 13-216, 리뷰 R-118)', () => {
  const seat = new Map<string, bigint | null>([['open', 12000n], ['capped', 30000n], ['over', 9000n], ['free', 0n]])
  const row = (id: string, planId: string | null, seatCounted = true) => ({ id, planId, seatCounted })
  const seats = new Map([
    ['open', { seatCap: null, seatsUsed: 7 }],
    ['capped', { seatCap: 10, seatsUsed: 6 }],
    // 상한 5 에 6 을 씀 — 1석 넘침
    ['over', { seatCap: 5, seatsUsed: 6 }],
    ['free', { seatCap: 3, seatsUsed: 1 }],
  ])

  it('상한 없음 → 해제하면 줄어드는 비용', () => {
    expect(leaveAccountCosts([row('a', 'open')], seat, seats)).toMatchObject({ reduceKrw: '12000', keepKrw: null, totalKrw: '12000' })
  })

  it('상한 안 → 해제해도 나가는 비용', () => {
    expect(leaveAccountCosts([row('a', 'capped')], seat, seats)).toMatchObject({ reduceKrw: null, keepKrw: '30000', totalKrw: '30000' })
  })

  it('상한을 1시트 넘김 + 같은 플랜 퇴사자 계정 둘 → 하나(앞 줄)는 줄어드는 비용, 하나는 나가는 비용', () => {
    expect(leaveAccountCosts([row('a', 'over'), row('b', 'over')], seat, seats)).toMatchObject({ reduceKrw: '9000', keepKrw: '9000', totalKrw: '18000' })
  })

  it('두 줄의 합 = 지금 합계(원 단위까지) — 섞인 경우 · 금액 없는 줄은 어느 줄에도 들지 않는다', () => {
    const got = leaveAccountCosts(
      [row('a', 'open'), row('b', 'capped'), row('c', 'over'), row('d', 'over'), row('e', 'free'), row('f', null), row('g', 'capped', false)],
      seat, seats,
    )
    expect(got).toMatchObject({ reduceKrw: '21000', keepKrw: '39000', totalKrw: '60000' })
    expect(BigInt(got.reduceKrw!) + BigInt(got.keepKrw!)).toBe(BigInt(got.totalKrw!))
  })

  it('시트를 모르는 플랜(지도에 없음)은 상한 없음과 같이 줄어드는 비용 — 지금 동작과 같은 쪽', () => {
    expect(leaveAccountCosts([row('a', 'open')], seat)).toMatchObject({ reduceKrw: '12000', keepKrw: null })
  })

  it('금액이 붙은 줄이 없으면 두 줄 다 없다', () => {
    expect(leaveAccountCosts([row('a', 'free'), row('b', null)], seat, seats)).toMatchObject({ reduceKrw: null, keepKrw: null, totalKrw: null })
  })
})

describe('미사용 시트의 결제 주기(13-182 · 13-184, 리뷰 R-97)', () => {
  it('idleSeats — 상한까지 남은 시트, 상한 없음 · 넘겨 씀은 0', () => {
    expect(idleSeats(10, 7)).toBe(3)
    expect(idleSeats(10, 10)).toBe(0)
    expect(idleSeats(10, 12)).toBe(0)
    expect(idleSeats(null, 5)).toBe(0)
    expect(idleSeats(3, -1)).toBe(3)
  })

  it('idleSeats 는 allocateSoftware 의 미사용 시트와 같은 수다(대시보드와 같은 함수)', () => {
    const plans: PlanFacts[] = [{ id: 'a', seatTotal: 10 }, { id: 'b', seatTotal: 2 }, { id: 'c', seatTotal: null }]
    const seats: SeatFacts[] = [
      ...Array.from({ length: 7 }, (_, i) => ({ planId: 'a', personId: `p${i}`, shared: false })),
      ...Array.from({ length: 3 }, (_, i) => ({ planId: 'b', personId: `q${i}`, shared: false })),
      { planId: 'c', personId: 'r', shared: false },
    ]
    const shares: SoftwareShare[] = [
      { planId: 'a', amount: 100_000n, priced: true }, { planId: 'b', amount: 30_000n, priced: true }, { planId: 'c', amount: 10_000n, priced: true },
    ]
    const a = allocateSoftware(plans, seats, shares)
    expect(a.unusedSeats).toBe(idleSeats(10, 7) + idleSeats(2, 3) + idleSeats(null, 1))
    expect(a.unused).toBe(10_000n * BigInt(idleSeats(10, 7)))
  })

  const t = (x: Partial<IdleCoverTarget>): IdleCoverTarget => ({ planId: null, renewOn: '2027-03-31', live: true, cycle: 'ANNUAL', current: true, ...x })

  it('계약 없음 → 월 결제와 같다', () => {
    expect(idleSeatCover('p', [])).toEqual({ cycle: 'MONTHLY', renewOn: null })
    // 해지 · 보관 · 갱신한 계약만 있으면 덮는 계약이 없다
    expect(idleSeatCover('p', [t({ planId: 'p', current: false, live: false })])).toEqual({ cycle: 'MONTHLY', renewOn: null })
  })

  it('월 결제 · 연 결제 — 플랜 계약이 먼저, 없으면 소프트웨어 전체 계약', () => {
    expect(idleSeatCover('p', [t({ planId: 'p', cycle: 'MONTHLY' })])).toEqual({ cycle: 'MONTHLY', renewOn: null })
    expect(idleSeatCover('p', [t({ planId: 'p' })])).toEqual({ cycle: 'ANNUAL', renewOn: '2027-03-31' })
    expect(idleSeatCover('p', [t({ planId: null, renewOn: '2027-01-31' }), t({ planId: 'p', cycle: 'MONTHLY' })])).toEqual({ cycle: 'MONTHLY', renewOn: null })
    expect(idleSeatCover('p', [t({ planId: null, renewOn: '2027-01-31' }), t({ planId: 'other', cycle: 'MONTHLY' })]))
      .toEqual({ cycle: 'ANNUAL', renewOn: '2027-01-31' })
    // 같은 무리 안에서는 갱신일이 가장 이른 계약
    expect(idleSeatCover('p', [t({ planId: 'p', renewOn: '2027-05-01' }), t({ planId: 'p', cycle: 'MONTHLY', renewOn: '2027-01-01' })]))
      .toEqual({ cycle: 'MONTHLY', renewOn: null })
  })

  it('일회성만 덮으면 줄이 없다', () => {
    expect(idleSeatCover('p', [t({ planId: 'p', cycle: 'ONETIME', live: false })])).toBeNull()
    expect(idleSeatCover('p', [t({ planId: null, cycle: 'ONETIME', live: false })])).toBeNull()
  })

  it('idleSeatKrw — 월은 1시트 × 빈 시트, 연은 × 12, 환율 없음은 null', () => {
    expect(idleSeatKrw(15_000n, 3, 'MONTHLY')).toBe(45_000n)
    expect(idleSeatKrw(15_000n, 3, 'ANNUAL')).toBe(540_000n)
    expect(idleSeatKrw(null, 3, 'MONTHLY')).toBeNull()
  })

  it('화면 말 — 월 · 연이 글로도 다르고, 남는 시트 수는 좌석 칸에만 있어 이 줄에는 없다(13-222 ⑤)', () => {
    expect(ko.idleMonthly('₩45,000')).toBe('축소 가능 · 매월 ₩45,000')
    expect(ko.idleAnnual('2027/03/31', '₩540,000')).toBe('다음 갱신 시 축소 권고(2027/03/31) · 연 ₩540,000')
    expect(ko.planSeatsNote(3, '₩25,000')).toBe('3시트 × ₩25,000')
  })
})

describe('재무 개요 — 전체 월 비용 추이의 증감률(리뷰 R-98)', () => {
  it('changePct — 소수 첫째 자리, 0 에서 먼 쪽으로 반올림, 앞 달이 0 이면 견줄 수 없다', () => {
    expect(changePct(1_912_000n, 1_950_000n)).toBe(2)
    expect(changePct(1_760_000n, 1_950_000n)).toBe(10.8)
    expect(changePct(1_790_000n, 1_785_000n)).toBe(-0.3)
    expect(changePct(1000n, 1000n)).toBe(0)
    expect(changePct(2000n, 2001n)).toBe(0.1) // 0.05% — 올림
    expect(changePct(2000n, 1999n)).toBe(-0.1) // −0.05% — 0 에서 먼 쪽
    expect(changePct(0n, 5000n)).toBeNull()
  })

  it('monthTrend — 첫 달은 기준(null), 머리 줄의 전월 대비 = 마지막 점, 첫 달 대비는 없다(13-200)', () => {
    const t = monthTrend([
      { period: '2025-12', krw: 1_760_000n }, { period: '2026-01', krw: 1_790_000n }, { period: '2026-02', krw: 1_785_000n },
    ])
    expect(t.points.map((p) => p.pct)).toEqual([null, 1.7, -0.3])
    expect(t.monthPct).toBe(-0.3)
    expect(Object.keys(t).sort()).toEqual(['monthPct', 'points'])
    expect(monthTrend([{ period: '2026-01', krw: 5n }])).toMatchObject({ monthPct: null })
  })
})

// ── 하드웨어 감가상각 · 교체 예상가(리뷰 R-99) ──

describe('hardwareBook — 03-flows 13 "하드웨어 감가상각" 1 ~ 3', () => {
  const asset = (id: string, o: Partial<{ classId: string | null; eolUntil: string | null; noReplace: boolean; opStatus: OpStatus; disposedOn: string | null; lostOn: string | null }> = {}) => ({
    id, classId: 'nb', eolUntil: null, noReplace: false, opStatus: 'IN_USE' as OpStatus, disposedOn: null, lostOn: null, ...o,
  })
  const manual = (amount: bigint, day: string | null): HwPurchase => ({ source: 'MANUAL', amount, day })
  const life = (id: string | null) => (id === 'nb' ? 4 : null)

  it('취득가 · 취득일 · 내용연수가 다 있어야 셈 재료가 생긴다 — 하나라도 없으면 계산 제외(임대 대상은 세지 않음)', () => {
    const prices = new Map<string, HwPurchase>([['a', manual(4_800_000n, '2026-01-05')], ['b', manual(1_000n, null)], ['d', manual(1_000n, '2026-01-05')]])
    const book = hwBook([asset('a'), asset('b'), asset('c'), asset('d', { classId: 'etc' }), asset('e')], prices, new Set(['e']), life)
    expect(book.find((b) => b.id === 'a')!.dep).toEqual({ cost: 4_800_000n, acquiredOn: '2026-01-05', months: 48, endedOn: null })
    expect(book.filter((b) => b.dep === null).map((b) => b.id)).toEqual(['b', 'c', 'd', 'e'])
    const { groups, excluded } = hwTotals(book, '2026-12', () => 'all')
    expect(groups.get('all')).toEqual({ count: 1, cost: 4_800_000n, accumulatedDepreciation: 1_200_000n, residualValue: 3_600_000n })
    // b(취득일 없음) · c(구매가 없음) · d(분류 연수 없음) — e 는 임대 대상이라 빼고 셋
    expect(excluded.get('all')).toBe(3)
  })

  it('계산 제외 펼침 줄 — 센 함수가 같이 만들고(줄 수 = 숫자), 줄마다 빠진 것(13-199 ②)', () => {
    const prices = new Map<string, HwPurchase>([['a', manual(4_800_000n, '2026-01-05')], ['b', manual(1_000n, null)], ['d', manual(1_000n, '2026-01-05')]])
    const assets = [
      asset('a'), asset('b'), asset('c'), asset('d', { classId: 'etc' }), asset('e'),
      // 구매가는 없고 개별 취득일만 있다 — "구매가 없음" 하나
      { ...asset('f'), purchasedAt: '2026-02-01' },
      // 아무것도 없고 분류 연수도 없다 — 셋 다
      asset('g', { classId: null }),
      // 처분한 자산은 펼침에도 없다
      asset('h', { disposedOn: '2026-03-01' }),
    ]
    const book = hwBook(assets, prices, new Set(['e']), life)
    const { excluded, excludedItems } = hwTotals(book, '2026-12', () => 'all')
    expect(excludedItems.length).toBe(excluded.get('all'))
    expect(Object.fromEntries(excludedItems.map((b) => [b.id, b.missing]))).toEqual({
      b: ['day'], c: ['price', 'day'], d: ['life'], f: ['price'], g: ['price', 'day', 'life'],
    })
    // 셈에 든 자산은 빠진 것이 없다
    expect(book.find((b) => b.id === 'a')!.missing).toEqual([])
    // 고른 묶음 밖(keyOf null)은 숫자에도 줄에도 없다
    expect(hwTotals(book, '2026-12', (b) => (b.id === 'c' ? 'x' : null)).excludedItems.map((b) => b.id)).toEqual(['c'])
  })

  it('빠진 것 — 계약 연동이면 계약 시작일이 취득일, 자산 eolUntil 만 있어도 내용연수는 있다', () => {
    expect(hwMissing({ source: 'CONTRACT', amount: 1n, day: '2026-05-01', contracts: [] }, null, null, null)).toEqual(['life'])
    expect(hwMissing(null, null, '2029-01-01', null)).toEqual(['price', 'day'])
    // 취득일 뒤가 아닌 eolUntil 은 내용연수가 없는 것(lifeMonths 0 이하)
    expect(hwMissing(manual(1n, '2026-05-01'), null, '2026-05-01', 4)).toEqual(['life'])
  })

  it('자산의 eolUntil 이 분류 연수를 이긴다 · 폐기와 분실 확정은 먼저 온 날', () => {
    const prices = new Map<string, HwPurchase>([['a', manual(3_600_000n, '2026-01-05')]])
    const [b] = hwBook([asset('a', { eolUntil: '2029-01-05', disposedOn: '2027-05-02', lostOn: '2027-03-15' })], prices, new Set(), life)
    expect(b!.dep).toEqual({ cost: 3_600_000n, acquiredOn: '2026-01-05', months: 36, endedOn: '2027-03-15' })
  })

  it('월 감가액 합 · 처분 손실은 그 해에 한 번, 처분한 달부터 장부에서 빠진다', () => {
    const prices = new Map<string, HwPurchase>([['a', manual(4_800_000n, '2026-01-05')], ['b', manual(2_400_000n, '2026-01-05')]])
    const book = hwBook([asset('a'), asset('b', { disposedOn: '2027-01-20' })], prices, new Set(), life)
    expect(hwMonth(book, '2026-06')).toBe(150_000n)
    expect(hwMonth(book, '2027-01')).toBe(100_000n)
    expect(hwLoss(book, '2027')).toEqual({ krw: 1_800_000n, count: 1 })
    expect(hwLoss(book, '2026')).toEqual({ krw: 0n, count: 0 })
    expect(hwTotals(book, '2027-01', () => 'all').groups.get('all')!.count).toBe(1)
    // 처분한 자산은 계산 제외에도 넣지 않는다
    expect(hwTotals(hwBook([asset('x', { disposedOn: '2027-01-20' })], new Map(), new Set(), life), '2027-01', () => 'all').excluded.size).toBe(0)
  })

  it('아직 취득하지 않은 달에는 장부에 없다', () => {
    const book = hwBook([asset('a')], new Map([['a', manual(1_200n, '2027-02-01')]]), new Set(), life)
    expect(hwTotals(book, '2027-01', () => 'all').groups.size).toBe(0)
    expect(hwTotals(book, '2027-02', () => 'all').groups.get('all')!.count).toBe(1)
  })
})

describe('replacementEstimate — 교체 예상가(올해 · 내년, 13-188)', () => {
  const manual = (amount: bigint, day: string | null): HwPurchase => ({ source: 'MANUAL', amount, day })
  const a = (id: string, eolUntil: string | null, o: Partial<{ classId: string; noReplace: boolean; opStatus: OpStatus; disposedOn: string | null; lostOn: string | null }> = {}) => ({
    id, classId: 'nb', eolUntil, noReplace: false, opStatus: 'IN_USE' as OpStatus, disposedOn: null, lostOn: null, ...o,
  })

  it('올해는 이미 지난 것도 넣고 내년은 다음 해 한 해 · 교체 안 함 · 처분한 자산은 뺀다', () => {
    const prices = new Map<string, HwPurchase>([
      ['past', manual(1_000n, '2020-01-01')], ['now', manual(2_000n, '2022-01-01')], ['next', manual(3_000n, '2023-01-01')],
      ['later', manual(4_000n, '2024-01-01')], ['skip', manual(5_000n, '2022-01-01')], ['gone', manual(6_000n, '2022-01-01')],
    ])
    const book = hwBook([
      a('past', '2024-06-30'), a('now', '2026-12-31'), a('next', '2027-03-01'), a('later', '2028-01-01'),
      a('skip', '2026-05-01', { noReplace: true }), a('gone', '2026-05-01', { disposedOn: '2026-02-01' }),
    ], prices, new Set(), () => 4)
    const r = hwRepl(book, '2026', () => 'all').get('all')!
    expect(r.thisYear).toEqual({ krw: 3_000n, count: 2, averaged: 0 })
    expect(r.nextYear).toEqual({ krw: 3_000n, count: 1, averaged: 0 })
  })

  it('구매가가 없으면 같은 말단 분류의 평균 구매가로 세고 대수를 따로 센다 — 평균도 없으면 0 원으로 대수만', () => {
    const prices = new Map<string, HwPurchase>([['p1', manual(1_000n, '2022-01-01')], ['p2', manual(2_001n, '2022-01-01')]])
    const book = hwBook([
      a('p1', null), a('p2', null), a('np', '2026-10-01'), a('mon', '2026-10-01', { classId: 'mon' }),
    ], prices, new Set(), () => 4)
    const r = hwRepl(book, '2026', () => 'all').get('all')!
    expect(r.thisYear).toEqual({ krw: 1_500n, count: 2, averaged: 1 })
  })

  it('비교 탭 하드웨어 카드의 교체 예상가도 교체 안 함을 뺀다', () => {
    const prices = new Map<string, HwPurchase>([['a', manual(1_000n, '2020-01-01')], ['b', manual(2_000n, '2020-01-01')]])
    const s = hwSummary(
      [
        { id: 'a', eolUntil: '2027-01-01', opStatus: 'IN_USE', incidentStatus: 'NONE' },
        { id: 'b', eolUntil: '2027-01-01', noReplace: true, opStatus: 'IN_USE', incidentStatus: 'NONE' },
      ], prices, new Set(), ['2026-12', '2027-01'],
    )
    expect([s.replacementCount, s.replacementPrice]).toEqual([1, 1_000n])
  })

  // 교체 예상가는 사용 중 · 수리 중 자산만(03-decisions 13-210, 리뷰 R-116)
  it('교체 예상가 · 교체 예정은 사용 중 · 수리 중만 센다 — 재고 · 초기화 필요 · 분실은 빼고, 감가상각 · 잔존가는 상태와 관계없다', () => {
    const states: [string, OpStatus, IncidentStatus, string | null][] = [
      ['use', 'IN_USE', 'NONE', null], ['repair', 'REPAIR', 'NONE', null], ['stock', 'IN_STOCK', 'NONE', null],
      ['wipe', 'WIPE_REQUIRED', 'NONE', null], ['lost', 'IN_USE', 'LOST', '2026-03-10'],
    ]
    const prices = new Map<string, HwPurchase>(states.map(([id], i) => [id, manual(BigInt((i + 1) * 1_000), '2022-01-01')]))
    const book = hwBook(
      states.map(([id, opStatus, , lostOn]) => a(id, '2026-06-30', { opStatus, lostOn })), prices, new Set(), () => 4,
    )
    const r = hwRepl(book, '2026', () => 'all').get('all')!
    expect(r.thisYear).toEqual({ krw: 1_000n + 2_000n, count: 2, averaged: 0 })
    // 감가상각 · 잔존가는 지금 가진 자산 넷(분실 확정만 빠짐) 그대로
    expect(hwTotals(book, '2026-12', () => 'all').groups.get('all')!.count).toBe(4)
    // 대시보드 교체 예정도 같은 판정
    const s = hwSummary(
      states.map(([id, opStatus, incidentStatus]) => ({ id, eolUntil: '2026-06-30', opStatus, incidentStatus })), prices, new Set(), ['2026-12', '2027-01'],
    )
    expect([s.heldCount, s.replacementCount, s.replacementPrice, s.replacementOverdue]).toEqual([5, 2, 3_000n, 2])
  })

  it('수리 중이 아닌 상태의 평균가 자산도 교체 예상가에 넣지 않는다 — 평균가 재료는 지금 가진 자산 그대로', () => {
    const prices = new Map<string, HwPurchase>([['p1', manual(1_000n, '2022-01-01')], ['p2', manual(3_000n, '2022-01-01')]])
    const book = hwBook([
      a('p1', null, { opStatus: 'IN_STOCK' }), a('p2', null), a('np', '2026-10-01'), a('np2', '2026-10-01', { opStatus: 'IN_STOCK' }),
    ], prices, new Set(), () => 4)
    expect(hwRepl(book, '2026', () => 'all').get('all')!.thisYear).toEqual({ krw: 2_000n, count: 1, averaged: 1 })
  })
})

// ── 재무 상세 — 갱신 예정 · 미사용 좌석 · 팀별 1인당 (03-flows 13 "재무 개요와 상세", 리뷰 R-100) ─────────
import { labelTiers as r100Tiers, labelWidth as r100Width, LABEL_GAP as R100_GAP, stackLabelYs } from './rules'
import { idleMonthKind, recordStart } from './rules'
import { byIdleNow as r100ByIdleNow, idleStreak as r100Streak, needsCleanup as r100Cleanup, periodsBetween as r100Periods, pickOne as r100Pick, recordedMonths as r100Recorded, renewalMonths as r100Months } from './rules'

describe('재무 상세 거르기 · 달 — 리뷰 R-100', () => {
  it('주소의 값이 허용 값이 아니면 첫 값(기본)', () => {
    expect(r100Pick('6', [12, 6] as const)).toBe(6)
    expect(r100Pick('7', [12, 6] as const)).toBe(12)
    expect(r100Pick(undefined, ['all', 'krw', 'fx'] as const)).toBe('all')
    expect(r100Pick(['fx', 'krw'], ['all', 'krw', 'fx'] as const)).toBe('fx')
  })

  it('달 차례는 해를 넘는다', () => {
    expect(r100Periods('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })
})

describe('갱신 예정의 달마다 누계 — 리뷰 R-100', () => {
  it('누계는 달마다 더하고, 점 위 이름은 그달 금액 큰 순', () => {
    const m = r100Months([
      { on: '2026-12-20', name: '디자인 툴', krw: 2_400_000n },
      { on: '2027-02-28', name: '문서 협업', krw: 1_800_000n },
      { on: '2027-02-01', name: '화상회의', krw: 2_000_000n },
    ], ['2026-12', '2027-01', '2027-02'])
    expect(m.map((x) => x.cumulative)).toEqual([2_400_000n, 2_400_000n, 6_200_000n])
    expect(m.map((x) => x.krw)).toEqual([2_400_000n, 0n, 3_800_000n])
    expect(m[2]!.names).toEqual(['화상회의', '문서 협업'])
    expect(m[1]!.names).toEqual([])
  })
})

describe('미사용 시트 — 연속 개월 · 기록 시작 — 리뷰 R-100', () => {
  const idle = (map: Record<string, number>) => (p: string) => (p in map ? map[p]! : null)

  it('이번 달까지 끊기지 않은 달 수 — 끊긴 달(0)에서 다시 1', () => {
    expect(r100Streak(idle({ '2026-09': 2, '2026-10': 0, '2026-11': 1, '2026-12': 3 }), '2026-12')).toBe(2)
    expect(r100Streak(idle({ '2026-11': 1, '2026-12': 0 }), '2026-12')).toBe(0)
    expect(r100Streak(idle({ '2026-10': 1, '2026-11': 2, '2026-12': 2 }), '2026-12')).toBe(3)
  })

  it('기록이 없는 달은 끊긴 것으로 본다', () => {
    expect(r100Streak(idle({ '2026-10': 1, '2026-12': 2 }), '2026-12')).toBe(1)
  })

  it('기록이 고른 기간보다 짧으면 그 달 수, 다 차면 null', () => {
    const twelve = r100Periods('2026-01', '2026-12')
    expect(r100Recorded('2026-09', twelve)).toBe(4)
    expect(r100Recorded('2025-03', twelve)).toBeNull()
    expect(r100Recorded('2026-01', twelve)).toBeNull()
    // 지난 달 기록이 하나도 없으면 이번 달(지금 값) 하나
    expect(r100Recorded(null, twelve)).toBe(1)
  })
})

describe('미사용 시트 그래프 아래 목록 — 03-decisions 13-207', () => {
  it('연속 개월 2 는 정리 권고가 아니고 3 부터 정리 권고', () => {
    expect(r100Cleanup(0)).toBe(false)
    expect(r100Cleanup(2)).toBe(false)
    expect(r100Cleanup(3)).toBe(true)
    expect(r100Cleanup(14)).toBe(true)
  })

  it('이번 달 금액 큰 순 · 환율 없음은 뒤 · 같으면 이름 순 — 합치지 않는다', () => {
    const rows = [
      { label: '나 도구', nowKrw: 30_000n },
      { label: '외화 도구', nowKrw: null },
      { label: '가 도구', nowKrw: 30_000n },
      { label: '다 도구', nowKrw: 90_000n },
      { label: '라 도구', nowKrw: 10_000n },
      { label: '마 도구', nowKrw: 5_000n },
      { label: '바 도구', nowKrw: 1_000n },
      { label: '사 도구', nowKrw: 500n },
    ]
    expect(r100ByIdleNow(rows).map((r) => r.label)).toEqual(['다 도구', '가 도구', '나 도구', '라 도구', '마 도구', '바 도구', '사 도구', '외화 도구'])
  })
})

describe('갱신 예정 점 위 글의 높이 차례 — 리뷰 149, 13-212', () => {
  // 13점 · 그림 폭 960 — 갱신 예정 12개월과 같은 점 사이(약 74)
  const n = 13
  const x = (i: number) => ((i + 0.5) / n) * 960
  const spanOf = (text: string, i: number) => {
    const w = r100Width(text)
    return i === n - 1 ? { from: x(i) + 6 - w, to: x(i) + 6 } : { from: x(i) - w / 2, to: x(i) + w / 2 }
  }
  const overlaps = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from < b.to + R100_GAP && b.from < a.to + R100_GAP
  /** 같은 줄에 놓인 두 글이 가로로 겹치는 쌍이 없는가 */
  const noClash = (spans: ({ from: number; to: number } | null)[], tiers: number[]) => {
    for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
      if (spans[i] && spans[j] && tiers[i] === tiers[j] && overlaps(spans[i]!, spans[j]!)) return false
    }
    return true
  }

  it('글 길이 — 한글 · "…" · "₩" 는 1em, 영문 · 숫자는 0.6em', () => {
    expect(r100Width('가나')).toBe(24)
    expect(r100Width('ab')).toBeCloseTo(14.4)
    expect(r100Width('…₩')).toBe(24)
  })

  it('끝 점(누계) 바로 앞 달에 이름이 있으면 그 이름은 끝 점 글과 다른 줄 — 리뷰 149 ① 캡처의 겹침', () => {
    const texts: (string | null)[] = Array(n).fill(null)
    texts[11] = 'E2E 단가 h5d5jvo'
    texts[12] = '누계 ₩23,160,000'
    const spans = texts.map((t, i) => (t ? spanOf(t, i) : null))
    const tiers = r100Tiers(spans)
    expect(tiers[12]).toBe(0)
    expect(tiers[11]).toBe(1)
    expect(noClash(spans, tiers)).toBe(true)
  })

  it('이웃한 달마다 10자 이름 + 끝 점 — 같은 줄에서 가로로 겹치는 글이 없다, 글이 없는 점은 -1', () => {
    const texts: (string | null)[] = [null, '문서협업도구프로페서… 외 7', '화상회의솔루션엔터프…', '디자인협업플랫폼팀플…', '코드저장소클라우드', '보안점검서비스구독',
      null, null, null, null, null, 'E2E 단가 h5d5jvo', '누계 ₩23,160,000']
    const spans = texts.map((t, i) => (t ? spanOf(t, i) : null))
    const tiers = r100Tiers(spans)
    expect(noClash(spans, tiers)).toBe(true)
    expect(tiers[0]).toBe(-1)
    expect(tiers[6]).toBe(-1)
    expect(Math.max(...tiers)).toBeLessThanOrEqual(2)
  })

  it('글이 멀리 떨어져 있으면 모두 점 바로 위 줄', () => {
    const texts: (string | null)[] = Array(n).fill(null)
    texts[1] = '보안점검서비스구독'
    texts[5] = '코드저장소클라우드'
    texts[12] = '누계 ₩1,000'
    const tiers = r100Tiers(texts.map((t, i) => (t ? spanOf(t, i) : null)))
    expect([tiers[1], tiers[5], tiers[12]]).toEqual([0, 0, 0])
  })
})

describe('팀별 1인당 — 리뷰 R-100', () => {
  it('1인당 × 인원 ≤ 팀 몫 합 < (1인당 + 1) × 인원 — 원 단위 내림', () => {
    for (const [sum, n] of [[1_414_000n, 14], [708_001n, 6], [230_000n, 5], [1n, 3]] as const) {
      const per = perHead(sum, n)!
      expect(per * BigInt(n) <= sum).toBe(true)
      expect((per + 1n) * BigInt(n) > sum).toBe(true)
    }
  })
})

describe('팀별 표 정렬 · 앞 여섯 · 꺼낸 팀(03-decisions 13-204, 리뷰 R-114)', () => {
  const t = (label: string, people: number, amount: bigint) => ({ label, people, amount, perHead: perHead(amount, people) })
  // 금액 큰 순 A > B > C …, 1인당은 인원이 적은 G 가 가장 크다
  const rows = [
    t('A', 10, 700n), t('B', 10, 600n), t('C', 10, 500n), t('D', 10, 400n), t('E', 10, 300n), t('F', 10, 200n),
    t('G', 1, 100n), t('H', 0, 50n),
  ]
  const labels = (xs: { label: string }[]) => xs.map((x) => x.label)

  it('열마다 오름 · 내림 — 금액 · 인원 · 1인당 · 이름', () => {
    expect(labels(sortTeams(rows, 'amount', 'descending'))).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    expect(labels(sortTeams(rows, 'amount', 'ascending'))).toEqual(['H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'])
    // 인원이 같으면 금액 큰 순
    expect(labels(sortTeams(rows, 'people', 'ascending'))).toEqual(['H', 'G', 'A', 'B', 'C', 'D', 'E', 'F'])
    expect(labels(sortTeams(rows, 'people', 'descending'))).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    // 1인당이 없는 팀(인원 0)은 방향과 관계없이 끝
    expect(labels(sortTeams(rows, 'perHead', 'descending'))).toEqual(['G', 'A', 'B', 'C', 'D', 'E', 'F', 'H'])
    expect(labels(sortTeams(rows, 'perHead', 'ascending'))).toEqual(['F', 'E', 'D', 'C', 'B', 'A', 'G', 'H'])
    expect(labels(sortTeams([t('팀10', 1, 1n), t('팀2', 1, 1n), t('가팀', 1, 1n)], 'label', 'ascending'))).toEqual(['가팀', '팀2', '팀10'])
    expect(labels(sortTeams([t('팀10', 1, 1n), t('팀2', 1, 1n), t('가팀', 1, 1n)], 'label', 'descending'))).toEqual(['팀10', '팀2', '가팀'])
  })

  it('앞 여섯은 정렬한 순서로 고르고, 고른 팀이 그 밖이면 그 팀만 꺼낸다 — 합은 그대로', () => {
    const byAmount = sortTeams(rows, 'amount', 'descending')
    const plain = teamTableRows(byAmount, 6, () => false)
    expect([labels(plain.top), plain.picked, labels(plain.rest)]).toEqual([['A', 'B', 'C', 'D', 'E', 'F'], null, ['G', 'H']])
    // 금액 순으로는 G 가 "그 외" — 고르면 꺼내고 "그 외" 에서 뺀다
    const out = teamTableRows(byAmount, 6, (r) => r.label === 'G')
    expect([labels(out.top), out.picked?.label, labels(out.rest)]).toEqual([['A', 'B', 'C', 'D', 'E', 'F'], 'G', ['H']])
    const total = (xs: { amount: bigint }[]) => xs.reduce((s, r) => s + r.amount, 0n)
    expect(total(out.top) + out.picked!.amount + total(out.rest)).toBe(total(rows))
    // 1인당 순이면 G 가 앞 여섯 안 — 꺼낼 것이 없다
    const per = teamTableRows(sortTeams(rows, 'perHead', 'descending'), 6, (r) => r.label === 'G')
    expect([labels(per.top), per.picked, labels(per.rest)]).toEqual([['G', 'A', 'B', 'C', 'D', 'E'], null, ['F', 'H']])
    // 여섯 이하면 "그 외" 가 없다
    expect(teamTableRows(rows.slice(0, 5), 6, () => false).rest).toEqual([])
  })
})

describe('점 위 글의 세로 자리 — 위 줄 글은 겹치는 아래 줄 글보다 한 줄 위(리뷰 R-143)', () => {
  it('제 자리의 기준 점이 달라 같은 높이가 되면 한 줄(16) 위로 올린다', () => {
    // 첫 점 글(0, 위 줄 2)과 둘째 점 글(1, 위 줄 1)이 가로로 겹치고, 제 자리는 각각 160 · 162 — 그대로 두면 겹친다
    const spans = [{ from: 34, to: 147 }, { from: 63, to: 177 }, { from: 150, to: 260 }]
    const ys = stackLabelYs([160, 162, 178], spans, [2, 1, 0], 16)
    expect(ys[2]).toBe(178)
    expect(ys[1]).toBe(162)
    expect(ys[0]).toBe(146) // 162 − 16
  })
  it('가로로 겹치지 않거나 이미 충분히 위면 제 자리 그대로, 글이 없으면 null', () => {
    expect(stackLabelYs([100, null, 120], [{ from: 0, to: 50 }, null, { from: 200, to: 250 }], [1, -1, 0], 16)).toEqual([100, null, 120])
    expect(stackLabelYs([90, 120], [{ from: 0, to: 100 }, { from: 50, to: 150 }], [1, 0], 16)).toEqual([90, 120])
  })
})

describe('미사용 시트 월간 비용 막대의 기록 전 달(03-decisions 13-233 ①, 리뷰 R-147)', () => {
  const twelve = r100Periods('2026-01', '2026-12')
  it('기록 시작 달은 "기록 시작 후 n개월분" 과 같은 기준 — 없거나 이번 달보다 뒤면 이번 달', () => {
    expect(recordStart('2026-09', twelve)).toBe('2026-09')
    expect(recordStart(null, twelve)).toBe('2026-12')
    expect(recordStart('2027-02', twelve)).toBe('2026-12')
    expect(recordStart('2025-03', twelve)).toBe('2025-03')
    // 기록 없음 칸 수 + 머리 n개월 = 칸 수
    expect(twelve.filter((m) => idleMonthKind(m, recordStart('2026-09', twelve), '0') === 'none')).toHaveLength(12 - r100Recorded('2026-09', twelve)!)
  })
  it('기록 시작 전 달은 기록 없음, 시작 달부터 0 이면 ₩0, 그 밖은 금액', () => {
    expect(idleMonthKind('2026-08', '2026-09', '0')).toBe('none')
    expect(idleMonthKind('2026-08', '2026-09', '12000')).toBe('none')
    expect(idleMonthKind('2026-09', '2026-09', '0')).toBe('zero')
    expect(idleMonthKind('2026-10', '2026-09', '36000')).toBe('amount')
  })
})

describe('금액 앞 여섯(리뷰 R-154)', () => {
  it('금액 순 앞 여섯과 나머지 합 — 0원은 뺀다', () => {
    const rows = [7n, 0n, 3n, 9n, 1n, 2n, 5n, 4n].map((krw, i) => ({ name: `s${i}`, krw }))
    const r = topShares(rows)
    expect(r.top.map((x) => x.krw)).toEqual([9n, 7n, 5n, 4n, 3n, 2n])
    expect(r.rest).toEqual({ count: 1, krw: 1n })
  })
})

describe('termProgress — 계약 기간 진행률(리뷰 R-155)', () => {
  it('시작일부터 끝까지 오늘이 지난 비율, 0 ~ 100 으로 자른다', () => {
    expect(termProgress('2026-01-01', '2026-01-11', '2026-01-06')).toBe(50)
    expect(termProgress('2026-01-01', '2026-01-11', '2025-12-01')).toBe(0)
    expect(termProgress('2026-01-01', '2026-01-11', '2026-02-01')).toBe(100)
  })
  it('끝이 시작보다 늦지 않으면 막대가 없다', () => {
    expect(termProgress('2026-01-11', '2026-01-11', '2026-01-11')).toBeNull()
  })
})

describe('jobShares — 직무별 계정 수(리뷰 R-155)', () => {
  it('재직자인 직무로 세고, 직무로 고를 수 없는 계정은 outside, 많은 순', () => {
    const roles = [{ name: '운영', activePersonIds: ['b'] }, { name: '개발자', activePersonIds: ['a', 'c'] }, { name: '재무', activePersonIds: ['z'] }]
    const pool = [{ personId: 'a' }, { personId: 'b' }, { personId: 'c' }, { personId: 'c' }, { personId: 'x' }]
    expect(jobShares(pool, roles)).toEqual({ roles: [{ name: '개발자', n: 3 }, { name: '운영', n: 1 }], outside: 1 })
  })
})

import { countVendorSecurity, inheritedSecurity, securityInputError, securityLive, securityNeedsCheck, securityStale } from './rules'

describe('외부 계약 보안 조항(03-flows 44 · 26, 리뷰 R-275)', () => {
  it('유효 계약 — 월 · 연 결제, 해지 · 보관 · 갱신 없음', () => {
    const base = { cycle: 'ANNUAL', terminatedAt: null, archivedAt: null, renewed: false }
    expect(securityLive(base)).toBe(true)
    expect(securityLive({ ...base, cycle: 'ONETIME' })).toBe(false)
    expect(securityLive({ ...base, terminatedAt: '2026-06-30' })).toBe(false)
    expect(securityLive({ ...base, archivedAt: '2026-06-30T00:00:00Z' })).toBe(false)
    expect(securityLive({ ...base, renewed: true })).toBe(false)
  })

  it('확인 필요 — 없음 · 기록 없음 · 일반 조항만', () => {
    expect(['INCLUDED', 'GENERAL', 'NONE', 'NOT_NEEDED', 'UNRECORDED'].filter((s) => securityNeedsCheck(s as never))).toEqual(['GENERAL', 'NONE', 'UNRECORDED'])
  })

  it('저장 값 — 날짜 꼴 · 미래 · 해당 없음 사유 · 200자', () => {
    const today = '2026-12-24'
    expect(securityInputError({ checkedOn: '2026-12-24', result: 'INCLUDED' }, today)).toBeNull()
    expect(securityInputError({ checkedOn: '2026-02-30', result: 'INCLUDED' }, today)).toBe('day')
    expect(securityInputError({ checkedOn: '2026-12-25', result: 'INCLUDED' }, today)).toBe('future')
    expect(securityInputError({ checkedOn: '2026-12-01', result: 'MAYBE' }, today)).toBe('result')
    expect(securityInputError({ checkedOn: '2026-12-01', result: 'NOT_NEEDED', memo: '  ' }, today)).toBe('reason')
    expect(securityInputError({ checkedOn: '2026-12-01', result: 'NOT_NEEDED', memo: '접근 없음' }, today)).toBeNull()
    expect(securityInputError({ checkedOn: '2026-12-01', result: 'NONE', memo: 'a'.repeat(201) }, today)).toBe('memoLong')
  })

  it('1년 지남 — 확인일 + 365일보다 뒤', () => {
    expect(securityStale('2025-12-24', '2026-12-24')).toBe(false)
    expect(securityStale('2025-12-23', '2026-12-24')).toBe(true)
  })

  it('이어받기 — 자기 기록이 없으면 가장 가까운 앞 계약, 고리에서도 멈춘다', () => {
    const prev = new Map<string, string | null>([['c3', 'c2'], ['c2', 'c1'], ['c1', null], ['x', 'y'], ['y', 'x']])
    const latest = new Map([['c1', 'r1'], ['c2', 'r2']])
    expect(inheritedSecurity('c3', prev, latest)).toEqual({ record: 'r2', from: 'c2' })
    expect(inheritedSecurity('c1', prev, latest)).toEqual({ record: 'r1', from: 'c1' })
    expect(inheritedSecurity('x', prev, latest)).toBeNull()
  })

  it('점검 건수 — 일회 구매는 제외 수로만, 유효 계약을 결과별로', () => {
    const row = (o: Partial<Parameters<typeof countVendorSecurity>[0][number]>) => ({
      cycle: 'MONTHLY', terminatedAt: null, archivedAt: null, renewed: false, status: 'UNRECORDED' as const, checkedOn: null, ...o,
    })
    expect(countVendorSecurity([
      row({ status: 'INCLUDED', checkedOn: '2026-03-02' }),
      row({ status: 'NONE', checkedOn: '2024-01-01' }),
      row({ status: 'GENERAL', checkedOn: '2026-01-01' }),
      row({ status: 'NOT_NEEDED', checkedOn: '2026-01-01' }),
      row({}),
      row({ cycle: 'ONETIME' }),
      row({ cycle: 'ONETIME', terminatedAt: '2026-01-01' }),
      row({ renewed: true, status: 'NONE' }),
      row({ terminatedAt: '2026-01-01' }),
    ], '2026-12-24')).toEqual({ contracts: 5, onetime: 2, included: 1, general: 1, notNeeded: 1, none: 1, unrecorded: 1, stale: 1 })
  })
})

// 취득일 판정 하나 — 일괄 등록 · 자산 등록 · 자산 상세(03-decisions 13-427 · 리뷰 R-384). KST 오늘은 허용, 내일은 거절
describe('acquiredDayProblem — 취득일의 미래 날짜', () => {
  it('오늘은 허용 · 내일은 미래 · 없는 날은 형식 오류', async () => {
    const { acquiredDayProblem } = await import('./rules')
    const { kstToday } = await import('@/core/domain/day')
    const today = kstToday(new Date('2026-12-31T15:30:00Z')) // KST 2027-01-01 00:30 — UTC 날짜는 아직 12-31
    expect(today).toBe('2027-01-01')
    expect(acquiredDayProblem('2027-01-01', today)).toBeNull()
    expect(acquiredDayProblem('2026-12-31', today)).toBeNull()
    expect(acquiredDayProblem('2027-01-02', today)).toBe('future')
    expect(acquiredDayProblem('2032-10-20', today)).toBe('future')
    expect(acquiredDayProblem('2026-02-30', today)).toBe('day')
  })
})
