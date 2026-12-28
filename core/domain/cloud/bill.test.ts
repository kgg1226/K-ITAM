// 클라우드 사용료 순수 부분(03-flows 38 · 리뷰 R-288) — 확정 · 추정 가르기, 사람이 고친 달 건너뛰기, 응답 꼴
import { describe, expect, it } from 'vitest'
import { billRange, lastBillPeriod, parseAccountsPage, parseCostPage, planBillApply, type CloudBillRow } from './bill'
import { CloudParseError } from './parse'

const A = '111122223333'
const row = (period: string, amount: string, estimated = false, currency = 'USD'): CloudBillRow => ({ accountId: A, period, amount, currency, estimated })
const acc = (period: string, amountKrw: string, o: { paid?: boolean; autoOff?: boolean } = {}) =>
  ({ id: `a-${period}`, period, amountKrw, paid: o.paid ?? false, autoOff: o.autoOff ?? false })

describe('planBillApply — 넣을 달 고르기', () => {
  it('확정된 달만 넣고 이번 달 추정은 넣지 않는다', () => {
    const r = planBillApply([row('2026-11', '100.00'), row('2026-12', '40.00', true)], [acc('2026-11', '0'), acc('2026-12', '0')], { currency: 'USD', fxRate: '1400' })
    expect(r.apply).toEqual([{ accrualId: 'a-2026-11', period: '2026-11', before: '0', after: '140000', same: false }])
    expect(r.currencyMismatch).toBe(false)
  })

  it('사람이 고친 달 · 결제가 붙은 달 · 계약에 없는 달은 건너뛴다', () => {
    const r = planBillApply(
      [row('2026-09', '10.00'), row('2026-10', '20.00'), row('2026-11', '30.00')],
      [acc('2026-09', '5', { autoOff: true }), acc('2026-10', '5', { paid: true })],
      { currency: 'USD', fxRate: '1000' },
    )
    expect(r.apply).toEqual([])
  })

  it('원화 계약은 환율 1, 금액이 같으면 same', () => {
    const r = planBillApply([{ ...row('2026-11', '12345.40'), currency: 'KRW' }], [acc('2026-11', '12345')], { currency: 'KRW', fxRate: null })
    expect(r.apply[0]).toMatchObject({ after: '12345', same: true })
  })

  it('통화가 다르거나 환율이 없으면 넣지 않고 알린다 — 환율을 추측하지 않는다', () => {
    expect(planBillApply([row('2026-11', '1.00')], [acc('2026-11', '0')], { currency: 'KRW', fxRate: null })).toEqual({ apply: [], currencyMismatch: true })
    expect(planBillApply([row('2026-11', '1.00')], [acc('2026-11', '0')], { currency: 'USD', fxRate: null })).toEqual({ apply: [], currencyMismatch: true })
  })
})

describe('기간', () => {
  it('최근 13개월 — 이번 달 포함, 끝은 다음 달 1일', () => {
    expect(billRange(new Date('2026-12-23T00:00:00Z'))).toEqual({ start: '2025-12-01', end: '2027-01-01' })
    expect(billRange(new Date('2026-12-23T00:00:00Z'), 1)).toEqual({ start: '2026-12-01', end: '2027-01-01' })
  })
  it('지난달', () => {
    expect(lastBillPeriod(new Date('2026-01-05T00:00:00Z'))).toBe('2025-12')
  })
})

describe('응답 꼴', () => {
  it('GetCostAndUsage 한 쪽 — 계정별 · 추정 표시 · 다음 쪽', () => {
    const r = parseCostPage({
      ResultsByTime: [
        { TimePeriod: { Start: '2026-11-01', End: '2026-12-01' }, Estimated: false, Groups: [{ Keys: [A], Metrics: { UnblendedCost: { Amount: '12.345', Unit: 'USD' } } }] },
        { TimePeriod: { Start: '2026-12-01', End: '2027-01-01' }, Estimated: true, Groups: [] },
      ],
      NextPageToken: 'n1',
    })
    expect(r).toEqual({ rows: [{ accountId: A, period: '2026-11', amount: '12.35', currency: 'USD', estimated: false }], next: 'n1' })
  })
  it('모양이 다르면 PARSE', () => {
    expect(() => parseCostPage({})).toThrow(CloudParseError)
    expect(() => parseCostPage({ ResultsByTime: [{ TimePeriod: { Start: '2026-11-01' }, Groups: [{ Keys: ['12'], Metrics: {} }] }] })).toThrow(CloudParseError)
  })
  it('ListAccounts — 이름 있는 계정만', () => {
    const r = parseAccountsPage({ Accounts: [{ Id: A, Name: 'Example Prod' }, { Id: '999', Name: 'x' }, { Id: '444455556666', Name: ' ' }] })
    expect([...r.names]).toEqual([[A, 'Example Prod']])
    expect(r.next).toBeNull()
  })
})
