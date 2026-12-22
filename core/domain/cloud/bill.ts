// 클라우드 사용료 자동 반영의 순수 부분(03-flows 38 · 03-decisions 13-342 · 13-344 · 리뷰 R-288). **DB · 네트워크를 import 하지 않는다**.
// AWS Cost Explorer `GetCostAndUsage`(MONTHLY · 계정별) 응답을 같은 모양 `CloudBillRow` 로 맞추고, 그 값을 계약의 달별 금액에
// 넣을지 판정한다. 판정은 이 파일의 함수만 한다 — service 는 고른 달을 쓰기만 한다.

import { CloudParseError } from './parse'

/** 최근 몇 달을 읽는가 — 이번 달 포함 13개월(03-flows 38 "수집") */
export const BILL_MONTHS = 13

/** 계정 하나의 한 달 금액 */
export type CloudBillRow = {
  accountId: string
  /** YYYY-MM */
  period: string
  /** 공급자가 준 금액 글자 그대로(소수 둘째 자리까지 반올림 — 원장 칸이 Decimal(14,2)) */
  amount: string
  /** ISO 4217 — AWS 는 대개 USD */
  currency: string
  /** 공급자가 아직 확정하지 않은 달(`Estimated`) — 반영하지 않고 "추정" 으로만 보인다 */
  estimated: boolean
}

/** 12자리 AWS 계정 ID */
export const isAwsAccountId = (v: unknown): v is string => typeof v === 'string' && /^\d{12}$/.test(v)

/** 화면의 계정 표기 — 끝 4자리(13-344 ①). 12자리 전체는 title 에만 */
export const accountTail = (accountId: string): string => accountId.slice(-4)

/**
 * 읽을 기간 — 이번 달 1일에서 12달 앞(포함)부터 다음 달 1일(제외)까지. Cost Explorer 의 날짜는 UTC 달력이라 UTC 로 센다.
 * 이번 달 첫날에는 이번 달 값이 없다(시작 = 끝이면 거절) — 그래도 범위는 다음 달 1일까지라 문제없다.
 */
export function billRange(now: Date, months = BILL_MONTHS): { start: string; end: string } {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  // 달 첫날만 쓰므로 연 · 월을 그대로 적는다(Date.UTC 가 달 넘침을 해 넘김으로 고친다)
  const first = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
  return { start: first(new Date(Date.UTC(y, m - (months - 1), 1))), end: first(new Date(Date.UTC(y, m + 1, 1))) }
}

/** 금액 글자 → 소수 둘째 자리 글자. 숫자가 아니면 null */
function money2(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
  if (!/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n) || Math.abs(n) >= 1e12) return null
  return (Math.round(n * 100) / 100).toFixed(2)
}

/**
 * `GetCostAndUsage` 한 쪽 → 계정별 달 금액 · 다음 쪽 열쇠. 요청은 `GroupBy: LINKED_ACCOUNT` · 지표 `UnblendedCost` 하나이고
 * 기록 종류 거르기가 없다 — 세금 · 크레딧 · 환불이 모두 합계에 든다(03-flows 38 "수집"). 묶음이 없는 달(그 달 사용 없음)은 건너뛴다.
 * 모양이 다르면 `CloudParseError`(까닭 코드 `PARSE`).
 */
export function parseCostPage(body: unknown): { rows: CloudBillRow[]; next: string | null } {
  if (!body || typeof body !== 'object') throw new CloudParseError()
  const b = body as { ResultsByTime?: unknown; NextPageToken?: unknown }
  if (!Array.isArray(b.ResultsByTime)) throw new CloudParseError()
  const rows: CloudBillRow[] = []
  for (const r of b.ResultsByTime as Record<string, unknown>[]) {
    const tp = r?.TimePeriod as { Start?: unknown } | undefined
    const start = typeof tp?.Start === 'string' ? tp.Start : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new CloudParseError()
    const period = start.slice(0, 7)
    const estimated = r.Estimated === true
    if (!Array.isArray(r.Groups)) throw new CloudParseError()
    for (const g of r.Groups as Record<string, unknown>[]) {
      const keys = Array.isArray(g?.Keys) ? g.Keys : []
      const accountId = keys[0]
      const metric = (g?.Metrics as Record<string, { Amount?: unknown; Unit?: unknown }> | undefined)?.UnblendedCost
      const amount = money2(metric?.Amount)
      const currency = typeof metric?.Unit === 'string' && /^[A-Z]{3}$/.test(metric.Unit) ? metric.Unit : null
      if (!isAwsAccountId(accountId) || amount === null || currency === null) throw new CloudParseError()
      rows.push({ accountId, period, amount, currency, estimated })
    }
  }
  const next = typeof b.NextPageToken === 'string' && b.NextPageToken.trim() ? b.NextPageToken.trim() : null
  return { rows, next }
}

/** Organizations `ListAccounts` 한 쪽 → { 계정 ID: 이름 } · 다음 쪽 열쇠. 이름이 비면 넣지 않는다 */
export function parseAccountsPage(body: unknown): { names: Map<string, string>; next: string | null } {
  if (!body || typeof body !== 'object') throw new CloudParseError()
  const b = body as { Accounts?: unknown; NextToken?: unknown }
  if (!Array.isArray(b.Accounts)) throw new CloudParseError()
  const names = new Map<string, string>()
  for (const a of b.Accounts as Record<string, unknown>[]) {
    const name = typeof a?.Name === 'string' ? a.Name.trim().slice(0, 50) : ''
    if (isAwsAccountId(a?.Id) && name) names.set(a.Id, name)
  }
  const next = typeof b.NextToken === 'string' && b.NextToken.trim() ? b.NextToken.trim() : null
  return { names, next }
}

/** 계약의 한 달(관리용 월 환산 한 줄) — 반영 판정에 필요한 것만 */
export type AccrualForBill = {
  id: string
  period: string
  amountKrw: string
  /** 결제가 붙은 달 — 회계와 맞춘 숫자라 건드리지 않는다(03-flows "월간 비용을 다시 만드는 때") */
  paid: boolean
  /** 사람이 자동 금액을 고친 달 — 다음 수집이 덮지 않는다(13-342 ②) */
  autoOff: boolean
}

/** 반영할 계약 — 통화와 기준 환율(월간 비용과 같은 환산, 03-flows 13) */
export type ContractForBill = { currency: string; fxRate: string | null }

export type BillApply = { accrualId: string; period: string; before: string; after: string }

/**
 * 확정된 달(추정 아님) 가운데, 그 계약에 이미 있는 달 · 결제가 붙지 않은 달 · 사람이 고치지 않은 달만 고른다.
 * 금액은 계약 통화로 읽은 값 × 기준 환율(원화 계약이면 1)을 원 단위로 반올림 — 월간 비용과 같은 환산이다.
 * 공급자 통화와 계약 통화가 다르면 고르지 않는다(환율을 추측하지 않는다 — 결과의 `currencyMismatch` 로 알린다).
 * 금액이 같아도 고른다(자동 표시가 붙지 않은 달에 표시를 붙이려고) — `same` 으로 가른다.
 */
export function planBillApply(
  bills: readonly CloudBillRow[], accruals: readonly AccrualForBill[], c: ContractForBill,
): { apply: (BillApply & { same: boolean })[]; currencyMismatch: boolean } {
  const byPeriod = new Map(accruals.map((a) => [a.period, a]))
  const rate = c.currency === 'KRW' ? 1 : Number(c.fxRate ?? NaN)
  const out: (BillApply & { same: boolean })[] = []
  let currencyMismatch = false
  for (const b of bills) {
    if (b.estimated) continue
    const a = byPeriod.get(b.period)
    if (!a || a.paid || a.autoOff) continue
    if (b.currency !== c.currency) { currencyMismatch = true; continue }
    if (!Number.isFinite(rate) || rate <= 0) { currencyMismatch = true; continue }
    const after = String(Math.round(Number(b.amount) * rate))
    const before = String(Math.round(Number(a.amountKrw)))
    out.push({ accrualId: a.id, period: b.period, before, after, same: before === after })
  }
  return { apply: out, currencyMismatch }
}

/** 지난달(이번 달 바로 앞 달, UTC) — "수집 실패" 주황은 이 달 확정분을 읽지 못했을 때만(13-342 ②) */
export function lastBillPeriod(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
