// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
// 월 환산을 나누는 규칙이 여기 있다 — DB 없이 돌려 확인할 수 있어야 한다.
import { pageRange, type PageRange } from '@/core/domain/page-range'
import { headerIndex, headerKey, unknownColumns, type UnknownColumn } from '@/core/domain/csv/header'
import { sheetErrorsOf } from '@/core/domain/csv/sheet-error'
import { DAY_RE, RENEW_SOON_DAYS, daysBetween, isRealDay, readImportDay, shiftDays } from '@/core/domain/day'
import { termEndDay, termOf } from '@/core/domain/contract-term'
import { readMoneyInput } from '@/core/domain/money-input'
import type { IncidentStatus, OpStatus } from '@/core/domain/asset/types'
import {
  disposalLoss, endedOnOf, lifeMonths, monthlyDepreciation, residualAt, type DepreciationAsset,
} from '@/core/domain/depreciation'
import { showDate } from '@/core/ui/date'
import type { ContractCycle, PlanRenewalDto } from './dto'
import { ko } from './locales/ko'

/** 'YYYY-MM-DD' → 'YYYY-MM' */
export function monthOf(day: string): string {
  return day.slice(0, 7)
}

/**
 * 소프트웨어 표지 — 이름 앞 두 글자(빈칸은 건너뛴다). 목록 첫 칸과 상세 머리가 같은 함수를 쓴다(screens 소프트웨어 상세
 * "이름 앞 두 글자", 리뷰 R-65 자). 꾸밈이라 화면은 읽지 않게 둔다(`aria-hidden`). 글자는 `Array.from` 으로 나눈다 — 이모지 반쪽이 남지 않게.
 */
export function softwareMark(name: string): string {
  return Array.from(name.replace(/\s+/g, '')).slice(0, 2).join('')
}

/**
 * 계약 기간이 덮는 달 목록. 시작·종료 달을 모두 넣는다.
 * 하루만 걸친 달도 한 달로 센다 — 일할 계산은 하지 않는다(03-flows 12).
 */
export function monthsBetween(startDay: string, endDay: string): string[] {
  if (!DAY_RE.test(startDay) || !DAY_RE.test(endDay)) return []
  const [sy, sm] = startDay.split('-').map(Number)
  const [ey, em] = endDay.split('-').map(Number)
  const first = sy * 12 + (sm - 1)
  const last = ey * 12 + (em - 1)
  if (last < first) return []

  const out: string[] = []
  for (let n = first; n <= last; n += 1) {
    const y = Math.floor(n / 12)
    const m = (n % 12) + 1
    out.push(`${y}-${String(m).padStart(2, '0')}`)
  }
  return out
}

// ── 계약 개월 수 (03-decisions 13-1, 리뷰 R-34) ─────────────────────
//
// 라이선스마다 끝나는 날이 다르다 — 전날까지 · 같은 날까지 · 유예 기간 포함. 날짜만으로 달 수를 세면 1년 계약이
// 13개월로 나뉜다. 그래서 종료일은 실제로 끝나는 날을 그대로 적고, 나눌 달 수(`contract.months`)는 따로 적는다.

/** 'YYYY-MM-DD' 다음 날 — 달의 마지막 날이면 다음 달 1일. */
function nextDay(day: string): string {
  const period = monthOf(day)
  if (day === lastDayOf(period)) return `${addMonths(period, 1)}-01`
  return `${period}-${String(Number(day.slice(8, 10)) + 1).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' 에 `n` 달을 더한다. 그 달에 같은 날이 없으면 그 달 마지막 날이다(1월 31일 + 1달 = 2월 28 · 29일). */
function addMonthsToDay(day: string, n: number): string {
  const period = addMonths(monthOf(day), n)
  const last = lastDayOf(period)
  return day.slice(8, 10) > last.slice(8, 10) ? last : `${period}-${day.slice(8, 10)}`
}

/**
 * 계약 개월 수의 **자동값** — 시작일부터 종료일 다음 날까지 꽉 찬 달 수(내림), 적어도 1(02-data-model `contract.months`).
 * 2026/12/01 에 시작하면 종료일이 2027/11/30 · 12/01 · 12/15 · 12/20 어느 것이어도 12 다.
 * 마이그레이션 `20261127040000_contract_months` 의 SQL 이 같은 규칙으로 이미 있는 계약을 채웠다 — 한쪽을 바꾸면 둘 다 바꾼다.
 */
export function autoContractMonths(startDay: string, endDay: string): number {
  if (!DAY_RE.test(startDay) || !DAY_RE.test(endDay) || endDay < startDay) return 1
  const until = nextDay(endDay)
  const [sy, sm] = startDay.split('-').map(Number) as [number, number]
  const [uy, um] = until.split('-').map(Number) as [number, number]
  let n = (uy * 12 + um) - (sy * 12 + sm)
  // 같은 달에 닿았지만 날이 모자라면 꽉 찬 달이 아니다
  if (addMonthsToDay(startDay, n) > until) n -= 1
  return Math.max(n, 1)
}

/** 고칠 수 있는 계약 개월 수의 상한 — 날짜가 걸친 달 수(시작 달부터 종료일이 속한 달까지). */
export function maxContractMonths(startDay: string, endDay: string): number {
  return Math.max(monthsBetween(startDay, endDay).length, 1)
}

/** 계약 개월 수가 1 이상 · 상한 이하의 정수인지. */
export function validContractMonths(months: number, startDay: string, endDay: string): boolean {
  return Number.isInteger(months) && months >= 1 && months <= maxContractMonths(startDay, endDay)
}

/**
 * 월 환산을 넣는 달 — **시작 달부터 `months` 개**(03-flows 12). 예전에는 시작 달부터 종료일이 속한 달까지였다(`monthsBetween`).
 */
export function accrualMonths(startDay: string, months: number): string[] {
  if (!DAY_RE.test(startDay) || months < 1) return []
  return Array.from({ length: months }, (_, i) => addMonths(monthOf(startDay), i))
}

/** 기간 밖으로 나간 결제 붙은 달에 다시 만들기가 적는 말의 머리(03-flows 12 — `note` 에 "계약 기간 밖"). */
export const OUTSIDE_NOTE = '계약 기간 밖'

/**
 * 저장된 월 환산의 달이 계약 개월 수와 어긋나는지 — 예전 규칙으로 만든 채 남은 계약(리뷰 R-34 "이미 있는 계약").
 * 있어야 할 달이 비었거나, 그 밖에 행이 있으면 어긋난다. 다만 **결제가 붙어 밖에 남은 행에 "계약 기간 밖" 이 적혀 있으면**
 * 다시 만들기가 이미 지나간 것이다(03-flows 12 — 지우지 않고 이유를 적어 남긴다). 그래서 한 번 다시 만든 계약은 다시 걸리지 않고,
 * 예전 13번째 달에 결제가 붙어 있어도(이유가 비어 있으므로) 놓치지 않는다.
 */
export function accrualsOffMonths(
  expected: readonly string[],
  rows: readonly { period: string; paid: boolean; note: string | null }[],
): boolean {
  const want = new Set(expected)
  const have = new Set(rows.map((r) => r.period))
  return expected.some((p) => !have.has(p))
    || rows.some((r) => !want.has(r.period) && !(r.paid && (r.note ?? '').startsWith(OUTSIDE_NOTE)))
}

/**
 * 달마다 넣을 원화 금액. **나머지는 기간의 마지막 달에 몰아준다** —
 * 그래야 합계가 계약 금액과 정확히 맞는다. 원에 소수점이 없으므로
 * 달마다 1원씩 어긋나게 둘 수 없다.
 *
 * | 주기 | 달마다 |
 * |---|---|
 * | MONTHLY | 월 금액 그대로 (총액은 월 금액 × 달 수) |
 * | ANNUAL | 전체 ÷ 달 수 |
 * | ONETIME | 전체 ÷ 달 수. 화면에서 색·필터로 갈라 본다 |
 *
 * 금액은 **문자열로 받아 BigInt 로 센다.** 부동소수점으로 나누면 합계가 어긋난다.
 */
export function splitByMonth(
  cycle: ContractCycle,
  amountKrw: string,
  months: string[],
): bigint[] {
  if (months.length === 0) return []
  const total = BigInt(amountKrw)

  // 월간 계약의 금액은 이미 한 달 치다. 나눌 것이 없다.
  if (cycle === 'MONTHLY') return months.map(() => total)

  const n = BigInt(months.length)
  const base = total / n
  const rest = total - base * n
  return months.map((_, i) => (i === months.length - 1 ? base + rest : base))
}

/**
 * 해지된 계약은 **해지 달 다음 달부터 0** 이다. 행을 지우지 않고 금액만 0 으로 한다 —
 * 왜 0 인지 알 수 있어야 한다. 일할 계산은 하지 않으므로 해지 달까지는 그대로 둔다.
 */
export function applyTermination(
  months: string[],
  amounts: bigint[],
  terminatedDay: string | null,
): bigint[] {
  if (!terminatedDay) return amounts
  const cut = monthOf(terminatedDay)
  return amounts.map((v, i) => (months[i] > cut ? 0n : v))
}

/** 해지 창 열두 달 막대의 칸 — 결제가 붙은 달 · 해지 달까지 유지 · 다음 달부터 0(리뷰 R-305, screens 계약 13-374 ③) */
export type TerminationCell = { period: string; state: 'paid' | 'keep' | 'zero' }

/** 해지 창 막대가 그리는 달 수 */
export const TERMINATION_BAR_MONTHS = 12

/**
 * 해지일을 고르면 각 달이 어떻게 되는지 — 다시 만들기(`rebuildAccruals`)와 같은 규칙이다: 해지 달 다음 달부터 0(`applyTermination`),
 * 결제가 붙은 달은 남는다. 계산을 새로 만들지 않고 `applyTermination` 에 1 · 0 을 넣어 0 이 된 달을 읽는다.
 * 계약이 12개월보다 길면 해지 달이 여섯째 칸에 오게 열두 달을 자른다(계약 처음 · 끝에서는 그 끝에 붙임). 해지일이 비거나 날짜가 아니면 모두 유지.
 */
export function terminationBar(months: string[], paidPeriods: readonly string[], terminatedDay: string | null): TerminationCell[] {
  const day = terminatedDay && DAY_RE.test(terminatedDay) ? terminatedDay : null
  const kept = applyTermination(months, months.map(() => 1n), day)
  const paid = new Set(paidPeriods)
  const cells = months.map((period, i): TerminationCell => ({
    period, state: paid.has(period) ? 'paid' : kept[i] === 0n ? 'zero' : 'keep',
  }))
  if (cells.length <= TERMINATION_BAR_MONTHS) return cells
  const cut = day ? months.findIndex((m) => m > monthOf(day)) : -1
  const at = cut === -1 ? (day && monthOf(day) < months[0]! ? 0 : months.length) : cut
  const first = Math.min(Math.max(at - 6, 0), cells.length - TERMINATION_BAR_MONTHS)
  return cells.slice(first, first + TERMINATION_BAR_MONTHS)
}

/** 외화 금액을 원화로. 환율이 없으면 원화 계약이므로 그대로 둔다. */
export function toKrw(amount: string, fxRate: string | null): string {
  if (!fxRate) return roundToWon(amount)
  return roundToWon(mulDecimal(amount, fxRate))
}

/** 소수점 문자열 곱셈. 부동소수점을 거치지 않는다. */
function mulDecimal(a: string, b: string): string {
  const [ai, af = ''] = a.split('.')
  const [bi, bf = ''] = b.split('.')
  const scale = af.length + bf.length
  const product = BigInt(`${ai}${af}`) * BigInt(`${bi}${bf}`)
  if (scale === 0) return product.toString()
  const s = product.toString().padStart(scale + 1, '0')
  return `${s.slice(0, -scale)}.${s.slice(-scale)}`
}

/** 원 단위로 반올림. 원에 소수점이 없다. */
function roundToWon(v: string): string {
  const [i, f = ''] = v.split('.')
  if (f === '') return i
  const up = Number(f[0]) >= 5
  const base = BigInt(i)
  if (!up) return base.toString()
  // '-0.5' 의 정수부는 '-0' 이고 BigInt('-0') 은 0n 이라 부호가 사라진다.
  // 문자열의 - 를 보고 방향을 정한다.
  const negative = i.startsWith('-')
  return (negative ? base - 1n : base + 1n).toString()
}

/**
 * 이미 결제가 붙어 **남기기로 한 달**을 빼고 나머지 달에 쪼갠다.
 *
 * 남긴 금액을 총액에서 빼지 않으면 그만큼 합계가 늘어난다 — 4-C 리뷰 치명 1.
 * 396만원 계약의 1월에 33만원이 붙은 채 금액을 120만원으로 고치면,
 * 12달로 나눈 10만원이 11달에 들어가 합계가 143만원이 됐다.
 *
 * `MONTHLY` 는 총액을 나누는 구조가 아니라 **한 달 금액이 곧 그 달 금액**이므로
 * 남긴 달이 있어도 나머지 달은 그대로다.
 *
 * @param keptSum 남기는 달들의 금액 합계. 기간 밖 행은 넣지 않는다 — 뺄 달이 없다.
 * @returns months 와 같은 길이. 남기는 달 자리는 `null`
 */
export function splitRemaining(
  cycle: ContractCycle,
  amountKrw: string,
  months: string[],
  keptPeriods: Set<string>,
  keptSum: bigint,
): (bigint | null)[] {
  if (cycle === 'MONTHLY') {
    const per = BigInt(amountKrw)
    return months.map((m) => (keptPeriods.has(m) ? null : per))
  }

  const open = months.filter((m) => !keptPeriods.has(m))
  if (open.length === 0) return months.map(() => null)

  // 남긴 몫이 총액을 넘으면 남은 달은 0 이다. 음수를 쪼개지 않는다.
  const rest = BigInt(amountKrw) - keptSum
  const budget = rest > 0n ? rest : 0n
  const shares = splitByMonth('ANNUAL', budget.toString(), open)

  const byPeriod = new Map(open.map((m, i) => [m, shares[i]!]))
  return months.map((m) => (keptPeriods.has(m) ? null : byPeriod.get(m)!))
}

/** 플랜별 갱신일을 고를 때 보는 계약 대상 한 줄. 갱신일이 비면 종료일을 쓴다(갱신 목록과 같다). */
export type RenewalTarget = { planId: string | null; renewOn: string; live: boolean }

/**
 * 플랜별 갱신일(03-flows 13 "플랜별 갱신일") — 그 플랜을 가리키는 살아 있는 계약 가운데 가장 이른 갱신일,
 * 없으면 소프트웨어 전체를 덮는(플랜을 비운) 살아 있는 계약 가운데 가장 이른 것. 둘 다 없으면 없음.
 *
 * @param targets 그 소프트웨어를 가리키는 계약 대상 줄 전부
 * @param daysUntil 오늘에서 그날까지 남은 날
 */
export function pickPlanRenewals(
  plans: { id: string; name: string }[],
  targets: RenewalTarget[],
  daysUntil: (day: string) => number,
): PlanRenewalDto[] {
  const earliest = (rows: RenewalTarget[]) =>
    rows.filter((t) => t.live).map((t) => t.renewOn).sort()[0] ?? null
  const whole = earliest(targets.filter((t) => t.planId === null))
  return plans.map((p) => {
    const own = earliest(targets.filter((t) => t.planId === p.id))
    const on = own ?? whole
    return {
      planId: p.id, planName: p.name,
      renewOn: on, renewDays: on ? daysUntil(on) : null,
      from: own ? 'PLAN' : whole ? 'SOFTWARE' : null,
    }
  })
}

// ── 미사용 좌석의 결제 주기(03-flows 13 "미사용 좌석", 03-decisions 13-182 · 13-184, 리뷰 R-97) ──

/**
 * 빈 좌석 수 — 상한까지 남은 좌석. 상한이 없거나 넘겨 쓰면 0. `allocateSoftware` 의 미사용 좌석(분모 max(상한, 사용) − 사용)과 같은 수다
 * — 대시보드 소프트웨어 카드와 소프트웨어 상세 플랜 요약 표가 이 함수 하나로 센다.
 */
export function idleSeats(seatTotal: number | null, used: number): number {
  return seatTotal === null ? 0 : Math.max(seatTotal - Math.max(0, used), 0)
}

/** 미사용 좌석 줄을 고를 때 보는 계약 대상 한 줄 — `RenewalTarget` 에 결제 주기와 "지금 덮는가"(해지 · 보관 · 뒤 계약 없음)를 더했다 */
export type IdleCoverTarget = RenewalTarget & { cycle: string; current: boolean }

/** 빈 좌석 줄의 결제 주기 — 월 결제(또는 계약 없음)는 매월 줄일 수 있고, 연 결제는 그 계약의 갱신일에 줄이기를 권한다 */
export type IdleCover = { cycle: 'MONTHLY'; renewOn: null } | { cycle: 'ANNUAL'; renewOn: string }

/**
 * 그 플랜을 덮는 계약의 결제 주기(13-182) — 플랜별 갱신일(`pickPlanRenewals`)과 같은 차례다. 그 플랜만 덮는 지금 계약이 있으면 그것들,
 * 없으면 소프트웨어 전체를 덮는 지금 계약들에서 **갱신일이 가장 이른 살아 있는 계약**의 `cycle` 을 쓴다.
 * - 덮는 계약이 없으면 월 결제와 같다("계약 없음 → 축소 가능 · 매월").
 * - 덮는 계약이 일회성뿐이면 `null` — 줄을 두지 않는다(이미 산 좌석이다).
 */
export function idleSeatCover(planId: string, targets: readonly IdleCoverTarget[]): IdleCover | null {
  const own = targets.filter((t) => t.planId === planId && t.current)
  const group = own.length > 0 ? own : targets.filter((t) => t.planId === null && t.current)
  if (group.length === 0) return { cycle: 'MONTHLY', renewOn: null }
  const first = group.filter((t) => t.live).sort((a, b) => (a.renewOn < b.renewOn ? -1 : a.renewOn > b.renewOn ? 1 : 0))[0]
  if (!first) return null
  return first.cycle === 'ANNUAL' ? { cycle: 'ANNUAL', renewOn: first.renewOn } : { cycle: 'MONTHLY', renewOn: null }
}

/**
 * 빈 좌석의 금액(03-flows 13 "미사용 좌석" = 1석 비용 × 빈 좌석) — 월 결제는 한 달 몫, 연 결제는 1년 몫(× 12). 1석 비용은 `planCosts` 가 센
 * 1석 월 단가의 원화(`seatKrw`)를 받아 쓸 뿐 새로 세지 않는다. 환율이 없으면 `null`.
 */
export function idleSeatKrw(seatKrw: bigint | null, seats: number, cycle: IdleCover['cycle']): bigint | null {
  if (seatKrw === null) return null
  return seatKrw * BigInt(seats) * (cycle === 'ANNUAL' ? 12n : 1n)
}

// ══ 대시보드 비용 (03-flows 13 "대시보드의 비용", 05-questions U7-1 ~ U7-5, 단계 U-7) ══════════════════
// 금액은 원 단위 bigint 로 센다. 외화의 원래 통화 금액은 보조 단위(센트) bigint 로 센다.

// ── 기간 ─────────────────────────────────────────────

/** 'YYYY-MM' 에 n 달을 더한다. */
export function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number]
  const k = y * 12 + (m - 1) + n
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
}

/** 이번 달부터 12개월(연 비용 · 교체 예정의 기간). */
export function nextTwelve(thisMonth: string): string[] {
  return Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, i))
}

/** 그 달의 마지막 날 'YYYY-MM-DD'. */
export function lastDayOf(period: string): string {
  const [y, m] = period.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${period}-${String(d).padStart(2, '0')}`
}

/**
 * 라벨의 날짜 — "2026/11/01~2027/10/31"(03-flows 13 "연 비용 (YYYY/MM/DD~YYYY/MM/DD 예상금액)").
 * 날짜 꼴은 화면 날짜 표기 하나(`showDate`, design-system "날짜" · 03-decisions 9-5)를 따른다 — 여기서 따로 자르지 않는다.
 */
export function windowLabel(months: readonly string[]): string {
  return `${showDate(`${months[0]}-01`)}~${showDate(lastDayOf(months[months.length - 1]!))}`
}

// ── 여러 대상을 덮는 계약 (U7-3 (가)) ─────────────────────────────

/**
 * 금액을 대상 수로 똑같이 나눈다. 원(또는 보조 단위)까지 내림, 나머지는 **첫 대상**에(05-questions U7-3 (가)).
 * 대상의 순서는 부르는 쪽이 정한다 — 이 저장소는 `contract_target.id` 오름차순이다.
 */
export function splitAcrossTargets<T>(amount: bigint, targets: readonly T[]): { target: T; amount: bigint }[] {
  if (targets.length === 0) return []
  const n = BigInt(targets.length)
  const each = amount / n
  const rest = amount - each * n
  return targets.map((target, i) => ({ target, amount: i === 0 ? each + rest : each }))
}

// ── 계약의 달마다 금액 (U7-5 (가)) ─────────────────────────────

export type TargetFacts = {
  assetId: string | null
  softwareId: string | null
  planId: string | null
  /**
   * **이 대상의 몫이 단가 플랜에 덮여 비용에서 빠지는 달**(03-decisions 13-122 · 13-128, 리뷰 R-38). 소프트웨어 대상만 — 플랜 계약은 그 플랜이,
   * 소프트웨어 전체 계약은 그 소프트웨어의 플랜 하나라도 그 달 단가 플랜이면 덮인다. 자산 대상 · 단가 플랜이 없는 다른 소프트웨어의 몫은
   * 덮이지 않고 비용에 남는다. `coveredFrom` 은 그 달부터 앞으로의 달이 모두 덮인다는 뜻(지금 단가가 있으면 이번 달)
   */
  covered?: ReadonlySet<string>
  coveredFrom?: string | null
}

/** 그 대상의 몫이 그 달 단가 플랜에 덮였나(13-128) */
export function targetCoveredAt(t: Pick<TargetFacts, 'softwareId' | 'covered' | 'coveredFrom'>, period: string): boolean {
  if (t.covered?.has(period)) return true
  return !!t.coveredFrom && period >= t.coveredFrom
}

/**
 * 그 달 금액 가운데 **덮이지 않은 대상들의 몫**(03-decisions 13-128). 나누기는 지금 대상 배분(`splitAcrossTargets` — 똑같이, 나머지는 첫 대상)
 * 그대로다. 덮인 대상이 없으면 금액 전부, 모두 덮였으면 0.
 */
export function uncoveredPart(amount: bigint, targets: readonly Pick<TargetFacts, 'softwareId' | 'covered' | 'coveredFrom'>[], period: string): bigint {
  if (!targets.some((t) => targetCoveredAt(t, period))) return amount
  return splitAcrossTargets(amount, targets).reduce((s, x) => s + (targetCoveredAt(x.target, period) ? 0n : x.amount), 0n)
}

/** 그 달 금액 가운데 소프트웨어 하나의 몫(13-128) — 계약 탭 비교 줄의 "계약 ₩a". 그 소프트웨어 대상이 여럿이면 합 */
export function softwarePart(amount: bigint, targets: readonly Pick<TargetFacts, 'softwareId'>[], softwareId: string): bigint {
  return splitAcrossTargets(amount, targets).reduce((s, x) => s + (x.target.softwareId === softwareId ? x.amount : 0n), 0n)
}

export type ContractFacts = {
  id: string
  cycle: ContractCycle
  /** 계약 금액을 원화로 바꾼 값(외화면 계약의 환율 — 03-flows 13 "외화 계약의 환율"). */
  amountKrw: bigint
  /** 계약의 통화와 원래 금액(보조 단위). 원화 계약은 `KRW` 다. */
  currency: string
  amountMinor: bigint
  startDay: string
  endDay: string
  /** 계약 개월 수(`contract.months`) — 월 환산을 나누는 수이자 넣는 달의 수(03-decisions 13-1) */
  months: number
  autoRenew: boolean
  terminatedDay: string | null
  archived: boolean
  /**
   * 갱신 계약(`previousId` 로 이 계약을 가리키는 다음 계약)의 가장 이른 시작 월(13-433 ①). 있으면 자동 갱신 연장은 그 전달까지다.
   * 갱신 계약이 해지 · 보관되어도 그대로 센다 — 이전 계약을 다시 연장하지 않는다. 없으면 `null`(또는 생략)
   */
  renewalFrom?: string | null
  /** 저장된 월 환산(`cost_accrual`) — 나머지 · 손 보정 · 해지 0 이 들어 있다. */
  accruals: ReadonlyMap<string, bigint>
  /** 대상 — 순서가 나머지를 받는 자리를 정한다. 단가 플랜에 덮인 몫(13-122 · 13-128)은 대상마다 적는다(`TargetFacts.covered`) */
  targets: readonly TargetFacts[]
  /** 플랜 단가 줄이면 `'PLAN'`(13-124) — 계약이 아니라 단가 플랜 하나의 달별 비용이다. 그 밖에는 계약 */
  kind?: 'PLAN'
  /** 플랜 단가 줄의 달별 원래 통화 금액(보조 단위) — 좌석이 달마다 달라 `amountMinor ÷ 개월 수` 로 셀 수 없다 */
  foreignByMonth?: ReadonlyMap<string, bigint>
  /** 플랜 단가 줄이 따르는 결제 주기 — 그 플랜을 덮는 계약의 주기(`planPayPart`, 13-182 · 13-211). 계약 줄은 `cycle` 로 가른다 */
  payPart?: PayPart
}

/**
 * 월간 비용의 두 몫(03-flows 13 "월간 비용 나눠 보기", 03-decisions 13-211) — **월 결제**(`MONTHLY`)와 **연 결제 월분**(`ANNUAL` 을 계약
 * 개월 수로 나눈 몫, `ONETIME` 을 나눈 몫도 여기). 새 숫자가 아니라 지금의 월간 비용을 계약마다 가른 것이다 — 두 몫의 합은 원 단위까지 같다.
 */
export type PayPart = 'MONTHLY' | 'ANNUAL'

/** 계약 한 줄이 어느 몫인가 — 플랜 단가 줄은 그 플랜을 덮는 계약의 주기(`payPart`), 계약은 자기 `cycle`(일회성은 연 결제 월분) */
export function payPartOf(c: Pick<ContractFacts, 'cycle' | 'kind' | 'payPart'>): PayPart {
  if (c.kind === 'PLAN') return c.payPart ?? 'MONTHLY'
  return c.cycle === 'MONTHLY' ? 'MONTHLY' : 'ANNUAL'
}

/**
 * 플랜 단가 몫의 결제 주기 — 13-182 의 빈 좌석 판정(`idleSeatCover`)과 같다. 덮는 계약이 없으면 월 결제, 일회성뿐이면(`null`) 연 결제 월분
 * (한 번에 낸 돈을 달마다 나눈다는 성격이 같다 — 03-flows 13 "월간 비용 나눠 보기")
 */
export function planPayPart(cover: IdleCover | null): PayPart {
  return cover === null ? 'ANNUAL' : cover.cycle
}

/**
 * 팀 막대의 두 칸(13-211) — 팀 몫 `total` 가운데 월 결제 계약만 같은 나누기로 돌린 몫 `monthly`. 좌석 나누기는 플랜마다 들어온 몫으로 판정이
 * 갈리므로(계약이 없는 플랜 · 공통 몫) 월 결제만 돌린 몫이 팀 몫을 넘을 수 있다 — 그때는 팀 몫까지만 월 결제로 본다. 연 결제 월분은 나머지라
 * 두 칸의 합은 늘 팀 몫과 같다.
 */
export function teamPayParts(total: bigint, monthly: bigint): { monthlyKrw: string; annualKrw: string } {
  const m = monthly < 0n ? 0n : monthly > total ? total : monthly
  return { monthlyKrw: m.toString(), annualKrw: (total - m).toString() }
}

/** 계약들을 월 결제 몫 · 연 결제 월분 몫으로 가른다 — 각 묶음을 `sharesAt` 에 그대로 넣으면 두 합이 전체와 같다(계약마다 따로 세므로) */
export function byPayPart<T extends Pick<ContractFacts, 'cycle' | 'kind' | 'payPart'>>(contracts: readonly T[]): Record<PayPart, T[]> {
  const out: Record<PayPart, T[]> = { MONTHLY: [], ANNUAL: [] }
  for (const c of contracts) out[payPartOf(c)].push(c)
  return out
}

/** 그 달 계약의 **모든** 대상 몫이 단가 플랜에 덮였나 — 계약 금액 전체가 비교로만 간다(13-122, 비고 "단가로 셈") */
export function coveredAt(c: { targets: readonly Pick<TargetFacts, 'softwareId' | 'covered' | 'coveredFrom'>[] }, period: string): boolean {
  return c.targets.length > 0 && c.targets.every((t) => targetCoveredAt(t, period))
}

/** 그 달 **일부** 대상 몫만 덮였나 — 남은 몫만 센다(13-128, 비고 "일부 단가로 셈") */
export function partlyCoveredAt(c: { targets: readonly Pick<TargetFacts, 'softwareId' | 'covered' | 'coveredFrom'>[] }, period: string): boolean {
  return c.targets.some((t) => targetCoveredAt(t, period)) && !coveredAt(c, period)
}

/** 나누는 달 수 — 계약 개월 수(03-decisions 13-1). 월간 계약의 금액은 이미 한 달 치라 나누지 않는다. */
function periodMonths(c: Pick<ContractFacts, 'cycle' | 'months'>): bigint {
  if (c.cycle === 'MONTHLY') return 1n
  return BigInt(Math.max(c.months, 1))
}

/**
 * 이어 붙일 때 쓰는 **기본 월액** — 나머지 · 보정 전의 값(05-questions U7-5 (가)). 월간 계약은 월 금액 그대로,
 * 연간 · 일회성은 금액 ÷ 계약 개월 수(내림).
 */
export function baseMonthly(c: Pick<ContractFacts, 'cycle' | 'amountKrw' | 'months'>): bigint {
  return c.amountKrw / periodMonths(c)
}

/** 월 환산이 들어가는 마지막 달 — 시작 달 + 계약 개월 수 − 1. 자동 갱신은 그다음 달부터 이어 붙는다. */
function lastAccrualMonth(c: Pick<ContractFacts, 'startDay' | 'months'>): string {
  return addMonths(monthOf(c.startDay), Math.max(c.months, 1) - 1)
}

/**
 * 그 달에 셀 금액(03-flows 13, 05-questions U7-5 (가)).
 * - 저장된 월 환산이 있으면 그 값(보정 · 해지 0 포함).
 * - 그 밖의 달은 연장 규칙(`extendsAt`, 13-433)을 따른다 — 갱신 계약의 시작 월 전달까지, 해지하면 해지 월까지, 보관은 영향 없음.
 * - **자동 갱신이고 월 환산이 끝난 뒤의 달**(시작 달 + 계약 개월 수부터)이면 기본 월액을 이어 붙인다. 갱신일이 이미 지난
 *   자동 갱신 계약도 이번 달부터 이어 붙는다 — 그래야 월 환산 · 지난달 대비 · 1석 비용이 0 으로 떨어지지 않는다.
 *   종료일이 속한 달로 자르지 않는다 — 2026/12/01 ~ 2027/12/01 계약은 2027/11 까지 12달이고, 2027/12 가 비면 안 된다(R-34).
 * - **단가 플랜에 덮인 대상 몫은 뺀다**(13-122 · 13-128) — 행은 그대로 두고 비교에만 쓴다. 자산 · 덮이지 않은 소프트웨어의 몫은 남는다.
 */
export function monthlyAt(c: ContractFacts, period: string): bigint {
  return uncoveredPart(fullMonthlyAt(c, period), c.targets, period)
}

/** 덮인 몫을 빼기 전의 그 달 금액 — 저장된 월 환산 · 자동 갱신 이어 붙임(`monthlyAt` 의 앞 단계). 비교 줄 · 대상 나누기가 쓴다 */
export function fullMonthlyAt(c: ContractFacts, period: string): bigint {
  const saved = c.accruals.get(period)
  if (saved !== undefined) return saved
  return extendsAt(c, period) ? baseMonthly(c) : 0n
}

/**
 * 자동 갱신 계약의 연장을 그 달에 적용하나(docs/flows/cost.md "자동 갱신 계약의 연장", 03-decisions 13-433 · U7-5). 저장된 행이 없는 달에만 쓴다.
 * - 자동 갱신이고 월 환산이 끝난 뒤의 달(시작 월 + 계약 개월 수부터)
 * - 갱신 계약이 있으면 그 시작 월 전달까지(①)
 * - 연장 중에 해지하면 해지 월까지(②). 계약 기간 안에 해지했으면 해지 월이 끝난 뒤의 달보다 앞이라 연장하지 않는다
 * - 보관은 비용을 변경하지 않으므로 보지 않는다(②, flows/cost 12)
 * - 일회성 · 플랜 단가 줄은 연장하지 않는다(③)
 * 연장한 금액은 조회할 때 계산하고 월간 비용 행으로 저장하지 않는다(⑤)
 */
export function extendsAt(
  c: Pick<ContractFacts, 'cycle' | 'kind' | 'autoRenew' | 'startDay' | 'months' | 'terminatedDay' | 'renewalFrom'>, period: string,
): boolean {
  if (!c.autoRenew || c.cycle === 'ONETIME' || c.kind === 'PLAN') return false
  if (period <= lastAccrualMonth(c)) return false
  if (c.renewalFrom && period >= c.renewalFrom) return false
  if (c.terminatedDay && period > monthOf(c.terminatedDay)) return false
  return true
}

/** 기간 안에서 연장을 적용하는 달과 금액(기본 월액) — 저장된 행만 읽는 화면 · 파일이 더한다(13-433 ④). 저장된 행이 있는 달은 뺀다 */
export function extensionMonths(
  c: Pick<ContractFacts, 'cycle' | 'kind' | 'autoRenew' | 'startDay' | 'months' | 'terminatedDay' | 'renewalFrom' | 'amountKrw'> & { accruals: { has(period: string): boolean } },
  months: readonly string[],
): { period: string; amountKrw: bigint }[] {
  return months.filter((p) => !c.accruals.has(p) && extendsAt(c, p)).map((period) => ({ period, amountKrw: baseMonthly(c) }))
}

/**
 * 그달 그 계약의 **원래 통화 금액**(보조 단위) — 계약 금액 ÷ 계약 개월 수(05-questions U7-4 (ㄴ), 03-decisions 13-1). 그달에 세는 금액이
 * 0 이면 0 이다. 원화 계약은 0(화면에 외화 금액을 적지 않는다).
 */
export function foreignAt(c: ContractFacts, period: string): bigint {
  if (c.currency === 'KRW' || fullMonthlyAt(c, period) === 0n) return 0n
  if (c.foreignByMonth) return c.foreignByMonth.get(period) ?? 0n
  return c.amountMinor / periodMonths(c)
}

/** 소프트웨어 대상 하나가 받은 그달 몫. `planId` 가 비면 소프트웨어 전체 계약이다. */
export type SoftwareShare = {
  planId: string | null
  amount: bigint
  /** 플랜 단가 줄의 몫인가(리뷰 R-38) — 상한이 없어도 쓰는 좌석으로 나눈다(1석 비용 = 월 단가) */
  priced?: boolean
}

export type MonthShares = {
  /** 소프트웨어마다 받은 몫(일회성 제외) */
  bySoftware: Map<string, SoftwareShare[]>
  /** 소프트웨어 몫 합 — 소프트웨어 비용 카드의 첫 숫자 */
  software: bigint
  /** 자산 대상 몫 합(일회성 제외) — "월 임대 · 유지보수" */
  assetLease: bigint
  /** 일회성 계약의 소프트웨어 몫 — 월 환산에서 빼고 따로 적는다(U7-3 (ㄱ)) */
  softwareOneTime: bigint
  /** 그 몫을 낸 일회성 계약의 수 — 카드 아래 "일회성 계약 ₩N(n건)" (시안 Ex01, 03-decisions ⑩ S-16) */
  softwareOneTimeCount: number
  /** 소프트웨어마다 통화별 원래 금액(보조 단위) */
  foreign: Map<string, Map<string, bigint>>
}

/** 그달의 계약 금액을 대상으로 나눠 소프트웨어 · 자산 몫으로 모은다(U7-3 (가) + (ㄱ)). */
export function sharesAt(contracts: readonly ContractFacts[], period: string): MonthShares {
  const out: MonthShares = {
    bySoftware: new Map(), software: 0n, assetLease: 0n, softwareOneTime: 0n, softwareOneTimeCount: 0, foreign: new Map(),
  }
  for (const c of contracts) {
    // 대상마다 나눈 뒤 단가 플랜에 덮인 몫만 뺀다(13-128) — 자산 몫 · 덮이지 않은 소프트웨어 몫은 그대로 센다
    const month = fullMonthlyAt(c, period)
    const parts = splitAcrossTargets(month, c.targets)
    const fx = splitAcrossTargets(foreignAt(c, period), c.targets)
    const counted = (t: TargetFacts) => !targetCoveredAt(t, period)
    if (c.cycle === 'ONETIME' && parts.some((x) => x.target.softwareId && counted(x.target) && x.amount > 0n)) out.softwareOneTimeCount += 1
    parts.forEach(({ target: t, amount }, i) => {
      if (!counted(t)) return
      if (t.softwareId) {
        if (c.cycle === 'ONETIME') { out.softwareOneTime += amount; return }
        const list = out.bySoftware.get(t.softwareId) ?? []
        list.push({ planId: t.planId, amount, ...(c.kind === 'PLAN' ? { priced: true } : {}) })
        out.bySoftware.set(t.softwareId, list)
        out.software += amount
        const minor = fx[i]!.amount
        if (minor !== 0n) {
          const per = out.foreign.get(t.softwareId) ?? new Map<string, bigint>()
          per.set(c.currency, (per.get(c.currency) ?? 0n) + minor)
          out.foreign.set(t.softwareId, per)
        }
      } else if (t.assetId && c.cycle !== 'ONETIME') {
        out.assetLease += amount
      }
    })
  }
  return out
}

/** 기간(12개월)의 소프트웨어 몫 합 — "연 비용 예상금액". 일회성은 넣지 않는다. */
export function softwareOver(contracts: readonly ContractFacts[], months: readonly string[]): bigint {
  return months.reduce((s, p) => s + sharesAt(contracts, p).software, 0n)
}

/**
 * 그 달에 **걸친** 계약인가 — 월 환산이 들어가는 달(03-decisions 13-78 — 시작 달부터 계약 개월 수만큼, 13-1 · R-34)로 읽는다.
 * 저장된 행이 있으면 걸친 것이다(손 보정으로 ₩0 으로 고친 달 · 해지로 0 인 달도). 행이 없어도 자동 갱신으로 이어 붙는 달이면 걸친 것이다
 * (`monthlyAt` 과 같은 규칙).
 */
export function coversMonth(c: ContractFacts, period: string): boolean {
  if (c.accruals.has(period)) return true
  return extendsAt(c, period)
}

/** "이번 달에 셀 비용" 표의 한 줄(03-decisions 13-105) — 이번 달에 걸친 소프트웨어 계약 하나 */
export type MonthShareRow = {
  contractId: string
  name: string
  softwareIds: string[]
  startDay: string
  endDay: string
  amountKrw: bigint
  /** 금액을 나누는 계약 개월 수. 월간 계약은 금액이 이미 한 달 치라 `null`(화면 "월 결제" — 13-217) */
  months: number | null
  /** 이달 분 — 그 계약의 이번 달 소프트웨어 몫 */
  share: bigint
  /** 플랜 단가 줄인가(13-124) */
  kind?: 'PLAN'
  /** 단가 플랜에 덮여 이달 분을 세지 않는 계약인가(13-122 · 13-124 — 비고 "단가로 셈") */
  covered: boolean
  /** 일부 대상 몫만 덮였나 — 남은 몫이 이달 분(13-128, 비고 "일부 단가로 셈") */
  partCovered?: boolean
}

/**
 * "이번 달에 셀 비용" 표의 줄(03-decisions 13-105, 03-flows 13 "카드 줄과 이번 달에 셀 비용 표"). 이번 달에 **걸친**(13-78 `coversMonth`)
 * 소프트웨어 계약마다 한 줄이고, 이달 분은 월 환산을 세는 **같은 읽기**(`sharesAt` — 저장된 월 환산 · 손 보정 · 자동 갱신 이어 붙임)의
 * 그 계약 몫이다. 그래서 줄의 합 = `sharesAt(contracts, period).software`(소프트웨어 월 환산)다. 일회성은 월 환산에 들지 않아 뺀다.
 * 이달 분 큰 순, 같으면 계약 이름 순.
 */
export function monthShareRows(contracts: readonly (ContractFacts & { name: string })[], period: string): MonthShareRow[] {
  return contracts
    .filter((c) => c.cycle !== 'ONETIME' && c.targets.some((t) => t.softwareId) && coversMonth(c, period))
    .map((c) => ({
      contractId: c.id, name: c.name,
      softwareIds: [...new Set(c.targets.flatMap((t) => (t.softwareId ? [t.softwareId] : [])))],
      startDay: c.startDay, endDay: c.endDay, amountKrw: c.amountKrw,
      months: c.cycle === 'MONTHLY' ? null : Math.max(c.months, 1),
      share: sharesAt([c], period).software,
      ...(c.kind === 'PLAN' ? { kind: 'PLAN' as const } : {}),
      covered: coveredAt(c, period),
      ...(partlyCoveredAt(c, period) ? { partCovered: true } : {}),
    }))
    .sort((a, b) => (a.share === b.share ? a.name.localeCompare(b.name, 'ko') : a.share > b.share ? -1 : 1))
}

/**
 * 이번 달에 걸친 소프트웨어 계약이 **하나도 없을 때**, 연 비용 기간 안에서 시작하는 계약 가운데 가장 이른 시작일(03-decisions 13-77).
 * 카드의 빈 칸 문구 "가장 이른 계약은 yyyy/mm/dd 에 시작합니다" 에 쓴다. 걸친 계약이 하나라도 있으면(손 보정 ₩0 포함) `null` —
 * 그때는 "이번 달에 걸친 계약이 없습니다" 가 틀린 말이다. 일회성 · 자산만 덮는 계약은 소프트웨어 비용에 들지 않으므로 세지 않는다.
 *
 * @param months 연 비용 기간 — 이번 달이 첫 달이다(`nextTwelve`)
 */
export function nextSoftwareStart(contracts: readonly ContractFacts[], months: readonly string[]): string | null {
  const thisMonth = months[0]
  const last = months[months.length - 1]
  if (!thisMonth || !last) return null
  const software = contracts.filter((c) => c.cycle !== 'ONETIME' && c.targets.some((t) => t.softwareId))
  if (software.some((c) => coversMonth(c, thisMonth))) return null
  const starts = software
    .filter((c) => monthOf(c.startDay) > thisMonth && monthOf(c.startDay) <= last && softwareOver([c], months) > 0n)
    .map((c) => c.startDay)
    .sort()
  return starts[0] ?? null
}

/**
 * 임대 · 유지보수 계약의 대상 — "구매가 없음" 에서 뺀다(U7-5 (가)). 해지 · 보관하지 않은 월간 · 연간 계약이 가리키는 자산이다.
 * 임대와 유지보수는 계약에서 가를 칸이 없어 함께 뺀다.
 */
export function leasedAssets(contracts: readonly ContractFacts[]): Set<string> {
  const out = new Set<string>()
  for (const c of contracts) {
    if (c.cycle === 'ONETIME' || c.terminatedDay || c.archived) continue
    for (const t of c.targets) if (t.assetId) out.add(t.assetId)
  }
  return out
}

// ── 소프트웨어 — 좌석으로 나누기 (03-flows 13, 05-questions U7-2 (가)) ─────────────────

export type PlanFacts = { id: string; seatTotal: number | null }
/** 좌석을 쓰는 계정 하나(`consumesSeat` 이고 ACTIVE). 공용 계정은 사람에게 나누지 않는다. */
export type SeatFacts = { planId: string; personId: string | null; shared: boolean }

export type Allocation = {
  total: bigint
  /** 사람 몫 — personId → 금액 */
  byPerson: Map<string, bigint>
  /** 빈 좌석의 비용(미사용 좌석) */
  unused: bigint
  unusedSeats: number
  /** 사람에게 나누지 않는 몫 — 상한 없는 플랜 · 공용 계정 · 분모 0 · 내림 나머지 */
  common: bigint
  /** 상한 있는 플랜의 좌석 합 · 쓰는 좌석 · 넘긴 좌석(화면의 "좌석 34 / 33 · 1석 넘침") */
  seatCap: number
  seatUsed: number
  seatOver: number
  /** 상한 있는 플랜이 하나도 없다(사용량 기준 · 전사 계약) */
  usageBased: boolean
}

/**
 * 한 소프트웨어의 그달 금액을 좌석으로 나눈다(05-questions U7-2 (가)).
 * 1. 플랜 계약은 그 플랜에, 소프트웨어 전체 계약은 **플랜 계약이 없는 상한 있는 플랜들**에 좌석 비율로 나눈다.
 * 2. 분모는 플랜마다 max(상한, 쓰는 좌석) — 넘겨 쓰면 쓰는 좌석으로 나눠 미사용이 음수가 되지 않는다.
 * 3. 상한 없는 플랜 · 공용 계정 · 분모 0 · 받을 플랜이 없는 전체 계약은 공통 계약으로.
 * 4. 원 단위로 내림하고 나머지는 공통 계약에 — **사람 몫 + 미사용 + 공통 계약 = 합계** 가 원 단위까지 맞는다.
 */
export function allocateSoftware(
  plans: readonly PlanFacts[],
  seats: readonly SeatFacts[],
  shares: readonly SoftwareShare[],
): Allocation {
  const total = shares.reduce((s, x) => s + x.amount, 0n)
  const known = new Set(plans.map((p) => p.id))
  const pool = new Map<string, bigint>()
  const contracted = new Set<string>()
  const priced = new Set<string>()
  let whole = 0n
  let common = 0n
  for (const s of shares) {
    if (s.planId && known.has(s.planId)) {
      pool.set(s.planId, (pool.get(s.planId) ?? 0n) + s.amount)
      contracted.add(s.planId)
      if (s.priced) priced.add(s.planId)
    } else if (s.planId) {
      common += s.amount // 이 소프트웨어에 없는 플랜 — 나눌 좌석이 없다
    } else {
      whole += s.amount
    }
  }

  const usedOf = new Map<string, number>()
  for (const s of seats) usedOf.set(s.planId, (usedOf.get(s.planId) ?? 0) + 1)
  const used = (planId: string) => usedOf.get(planId) ?? 0
  const capped = plans.filter((p) => p.seatTotal !== null)
  const denom = new Map(capped.map((p) => [p.id, Math.max(p.seatTotal!, used(p.id))]))
  // 상한 없는 단가 플랜(리뷰 R-38) — 셀 좌석이 쓰는 좌석이라 그 수로 나눈다. 1석 비용 = 월 단가, 미사용 좌석은 없다
  for (const p of plans) if (p.seatTotal === null && priced.has(p.id)) denom.set(p.id, used(p.id))

  // 1 · 전체 계약을 플랜 계약이 없는 상한 있는 플랜에 좌석 비율로
  const receivers = capped.filter((p) => !contracted.has(p.id))
  const weight = receivers.reduce((s, p) => s + BigInt(denom.get(p.id)!), 0n)
  if (weight === 0n) {
    common += whole
  } else {
    let given = 0n
    for (const p of receivers) {
      const part = (whole * BigInt(denom.get(p.id)!)) / weight
      pool.set(p.id, (pool.get(p.id) ?? 0n) + part)
      given += part
    }
    common += whole - given
  }

  // 2 · 플랜마다 1석 비용
  const byPerson = new Map<string, bigint>()
  let unused = 0n
  let unusedSeats = 0
  for (const p of plans) {
    const money = pool.get(p.id) ?? 0n
    const d = denom.get(p.id)
    if (d === undefined || d === 0) { common += money; continue } // 상한 없는 플랜 · 분모 0
    const perSeat = money / BigInt(d)
    let spent = 0n
    for (const s of seats) {
      if (s.planId !== p.id) continue
      spent += perSeat
      if (s.personId && !s.shared) byPerson.set(s.personId, (byPerson.get(s.personId) ?? 0n) + perSeat)
      else common += perSeat // 공용 계정은 팀 · 직무가 없다
    }
    // 분모는 max(상한, 사용)(상한 없는 단가 플랜은 사용)이라 d − 사용 = `idleSeats` — 소프트웨어 상세의 빈 좌석 줄과 같은 수(리뷰 R-97)
    const empty = idleSeats(p.seatTotal, used(p.id))
    unusedSeats += empty
    unused += perSeat * BigInt(empty)
    common += money - spent - perSeat * BigInt(empty)
  }

  const seatCap = capped.reduce((s, p) => s + p.seatTotal!, 0)
  const seatUsed = capped.reduce((s, p) => s + used(p.id), 0)
  const seatOver = capped.reduce((s, p) => s + Math.max(used(p.id) - p.seatTotal!, 0), 0)
  return { total, byPerson, unused, unusedSeats, common, seatCap, seatUsed, seatOver, usageBased: capped.length === 0 }
}

// ── 사람 몫을 팀 · 직무로 (U7-1 (가) + (ㄱ)) ─────────────────────

export type PersonFacts = { orgId: string | null; jobRoleId: string | null; left: boolean }

export type PeopleSplit = {
  /** 열쇠(조직 · 직무 id, 없으면 null) → 금액 · 몫이 있는 사람 수 */
  groups: Map<string | null, { amount: bigint; people: number }>
  /** 퇴사자(회수 대기) — 퇴사했는데 좌석이 남은 사람의 몫 */
  left: { amount: bigint; people: number }
}

/**
 * 사람 몫을 묶는다. 팀은 **직속 조직**(`person.orgId`), 직무는 `person.jobRoleId` 다(U7-1 (ㄱ)). 퇴사한 사람의 몫은 조직 ·
 * 직무가 아니라 "퇴사자 (회수 대기)" 에 둔다. 디렉터리에서 찾지 못한 사람은 열쇠 null("조직 없음" · "직무 없음") 이다.
 */
export function splitPeople(
  byPerson: ReadonlyMap<string, bigint>,
  people: ReadonlyMap<string, PersonFacts>,
  keyOf: (p: PersonFacts) => string | null,
): PeopleSplit {
  const groups = new Map<string | null, { amount: bigint; people: number }>()
  const left = { amount: 0n, people: 0 }
  for (const [id, amount] of byPerson) {
    const p = people.get(id)
    if (p?.left) { left.amount += amount; left.people += 1; continue }
    const k = p ? keyOf(p) : null
    const g = groups.get(k) ?? { amount: 0n, people: 0 }
    g.amount += amount
    g.people += 1
    groups.set(k, g)
  }
  return { groups, left }
}

/** 조직 하나와 그 아래 조직 전부의 id(조직 화면은 하위 포함 합계 — U7-1 (ㄱ)). */
export function subtreeOf(rootId: string, orgs: readonly { id: string; parentId: string | null }[]): Set<string> {
  const kids = new Map<string, string[]>()
  for (const o of orgs) if (o.parentId) kids.set(o.parentId, [...(kids.get(o.parentId) ?? []), o.id])
  const out = new Set<string>([rootId])
  const stack = [rootId]
  while (stack.length) {
    for (const k of kids.get(stack.pop()!) ?? []) if (!out.has(k)) { out.add(k); stack.push(k) }
  }
  return out
}

// ── 하드웨어 — 구매가 (02-data-model "contract", 03-decisions 7-3, 05-questions U7-5) ─────────────────

export type Purchase =
  | { source: 'CONTRACT'; amount: bigint; day: string; contracts: { id: string; assets: number }[] }
  | { source: 'MANUAL'; amount: bigint; day: string | null }

/**
 * 한 대의 구매가. 연동한 일회성 계약을 **대상 수로 똑같이 나눈 값**(나머지는 첫 대상), 없으면 개별 입력(`asset.purchasePrice`).
 * **둘 다 있으면 계약이 이긴다**(03-decisions 7-3). 계약 연동의 취득일은 계약 시작일이다. 어느 값을 썼는지(`source`)를
 * 함께 돌려준다 — 화면이 "계약 연동" · "개별 입력" 을 늘 함께 보인다.
 */
export function purchaseOf(
  assets: readonly { id: string; purchasePrice: bigint | null; purchasedAt: string | null }[],
  contracts: readonly ContractFacts[],
): Map<string, Purchase> {
  const linked = new Map<string, { amount: bigint; day: string; contracts: { id: string; assets: number }[] }>()
  for (const c of contracts) {
    if (c.cycle !== 'ONETIME') continue
    const covered = c.targets.filter((t) => t.assetId).length
    for (const { target, amount } of splitAcrossTargets(c.amountKrw, c.targets)) {
      if (!target.assetId) continue
      const cur = linked.get(target.assetId) ?? { amount: 0n, day: c.startDay, contracts: [] }
      cur.amount += amount
      if (c.startDay < cur.day) cur.day = c.startDay
      cur.contracts.push({ id: c.id, assets: covered })
      linked.set(target.assetId, cur)
    }
  }
  const out = new Map<string, Purchase>()
  for (const a of assets) {
    const c = linked.get(a.id)
    if (c) out.set(a.id, { source: 'CONTRACT', ...c })
    else if (a.purchasePrice !== null) out.set(a.id, { source: 'MANUAL', amount: a.purchasePrice, day: a.purchasedAt })
  }
  return out
}

export type HardwareSummary = {
  heldCount: number
  heldPrice: bigint
  /** 구매가를 모르는 대수 — 임대 · 유지보수 계약의 대상은 세지 않는다(U7-5 (가)) */
  noPriceCount: number
  /** 구매가가 있는 대수(계약 연동 · 개별 입력). 0 이면 대시보드가 빈 원 그래프 대신 적는 길을 보인다(13-152 ③) */
  pricedCount: number
  replacementCount: number
  replacementPrice: bigint
  /** 교체 예정 가운데 내용연수가 이미 지난 대수(U7-5 (가) — 가장 급한 자산이 빠지지 않게) */
  replacementOverdue: number
}

/** 교체 예정 · 교체 예상가에 드는 운영 상태 — 사용 중 · 수리 중(수리 중은 사용자가 그대로 있는 사용 중 자산이다, 03-decisions 13-210) */
export const REPLACEMENT_STATUSES = ['IN_USE', 'REPAIR'] as const satisfies readonly OpStatus[]

/**
 * 교체할 자산인지(03-decisions 13-210, 리뷰 R-116) — 운영 상태가 사용 중 · 수리 중이고, 분실 확정이 아니고, "교체 안 함" 이 아닌 자산.
 * 재고(교체를 마친 여분 포함) · 초기화 필요 · 분실 · 폐기는 뺀다. 교체 예정(대시보드) · 교체 예상가(재무 개요 · 하드웨어 상세)가 함께 쓴다.
 */
export function replaceable(a: { opStatus: OpStatus; incidentStatus?: IncidentStatus; noReplace?: boolean }): boolean {
  return (REPLACEMENT_STATUSES as readonly OpStatus[]).includes(a.opStatus) && a.incidentStatus !== 'LOST' && !a.noReplace
}

/**
 * 보유 자산 구매가 · 교체 예정(03-flows 13 "하드웨어 비용"). `held` 는 폐기하지 않은 자산이다 — 분실 자산도 폐기 전까지 보유로 센다.
 * 교체 예정은 내용연수가 **기간 끝 이전**인 자산이다. 이미 지난 것도 넣고 `replacementOverdue` 로 따로 센다. 교체 예정에는 `replaceable` 인
 * 자산만 넣는다(사용 중 · 수리 중, 13-210).
 */
export function summarizeHardware(
  held: readonly { id: string; eolUntil: string | null; noReplace?: boolean; opStatus: OpStatus; incidentStatus: IncidentStatus }[],
  prices: ReadonlyMap<string, Purchase>,
  leased: ReadonlySet<string>,
  window: readonly string[],
): HardwareSummary {
  const start = `${window[0]}-01`
  const end = lastDayOf(window[window.length - 1]!)
  let heldPrice = 0n
  let noPriceCount = 0
  let pricedCount = 0
  let replacementCount = 0
  let replacementPrice = 0n
  let replacementOverdue = 0
  for (const a of held) {
    const p = prices.get(a.id)
    if (p) {
      heldPrice += p.amount
      pricedCount += 1
    } else if (!leased.has(a.id)) noPriceCount += 1
    // 교체 안 함 · 사용 중 · 수리 중이 아닌 자산은 교체 예정에서만 뺀다(03-decisions 13-187 · 13-210, 리뷰 R-99 · R-116)
    if (a.eolUntil && a.eolUntil <= end && replaceable(a)) {
      replacementCount += 1
      replacementPrice += p?.amount ?? 0n
      if (a.eolUntil < start) replacementOverdue += 1
    }
  }
  return { heldCount: held.length, heldPrice, noPriceCount, pricedCount, replacementCount, replacementPrice, replacementOverdue }
}

// ── 나눠 보기 ─────────────────────────────────────────

/** 금액이 큰 순, 같으면 이름 순. */
export function byAmountDesc<T extends { amount: bigint; label: string }>(rows: T[]): T[] {
  return rows.sort((a, b) => (a.amount === b.amount ? a.label.localeCompare(b.label, 'ko') : a.amount > b.amount ? -1 : 1))
}

/**
 * 앞의 n 줄과 나머지 합 — 원형 그래프 · 목록의 "그 외 n건"(시안 `Main.png` · `CostTabs.png` — 범주색 여섯 + 회색 하나,
 * design-system "차트"). n 줄 이하면 나머지가 없다.
 */
export function topAndRest<T extends { amount: bigint }>(
  rows: readonly T[],
  n: number,
): { top: T[]; rest: { amount: bigint; count: number } | null } {
  if (rows.length <= n) return { top: [...rows], rest: null }
  const rest = rows.slice(n)
  return { top: rows.slice(0, n), rest: { amount: rest.reduce((s, r) => s + r.amount, 0n), count: rest.length } }
}

/** 팀별 표의 정렬 열(03-decisions 13-204) — 팀 · 인원 · 1인당 · 금액 */
export const TEAM_SORTS = ['label', 'people', 'perHead', 'amount'] as const
export type TeamSort = (typeof TEAM_SORTS)[number]
export type SortDir = 'ascending' | 'descending'
type TeamRow = { label: string; people: number; perHead: bigint | null; amount: bigint }

const cmpBig = (a: bigint, b: bigint) => (a === b ? 0 : a < b ? -1 : 1)

/**
 * 팀별 표의 정렬(13-204 ①). 고른 열로 정렬하고 같으면 금액 큰 순 · 이름 순. 1인당이 없는 팀(인원 0)은 방향과 관계없이 끝이다.
 * 이름은 `Intl.Collator`(숫자를 수로)로 비교한다(Modern Web Guidance sortable-table).
 */
export function sortTeams<T extends TeamRow>(rows: readonly T[], key: TeamSort, dir: SortDir): T[] {
  const f = dir === 'ascending' ? 1 : -1
  const names = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
  const tie = (a: T, b: T) => cmpBig(b.amount, a.amount) || names.compare(a.label, b.label)
  return [...rows].sort((a, b) => {
    if (key === 'perHead' && (a.perHead === null || b.perHead === null)) {
      if (a.perHead === b.perHead) return tie(a, b)
      return a.perHead === null ? 1 : -1
    }
    const c = key === 'label' ? names.compare(a.label, b.label)
      : key === 'people' ? a.people - b.people
      : key === 'perHead' ? cmpBig(a.perHead!, b.perHead!)
      : cmpBig(a.amount, b.amount)
    return f * Math.sign(c) || tie(a, b)
  })
}

/**
 * 정렬한 팀을 표 줄로 나눈다(13-204 ④) — 앞 n 팀, 그 밖에 든 고른 팀(따로 한 줄), 나머지("그 외"). 고른 팀이 앞 n 안이면
 * `picked` 는 null 이다. 나머지가 없으면 빈 배열.
 */
export function teamTableRows<T>(sorted: readonly T[], n: number, isPicked: (row: T) => boolean): { top: T[]; picked: T | null; rest: T[] } {
  const top = sorted.slice(0, n)
  const after = sorted.slice(n)
  const picked = after.find(isPicked) ?? null
  return { top, picked, rest: picked === null ? after : after.filter((r) => r !== picked) }
}

/** 비율(%) — 소수 첫째 자리 내림. 합계가 0 이면 0. */
export function percentOf(part: bigint, total: bigint): number {
  if (total === 0n) return 0
  return Number((part * 1000n) / total) / 10
}

/**
 * 앞 달 대비 증감률(%, 소수 첫째 자리) — 대시보드 월간 비용 카드의 전월 대비(03-flows 13, 리뷰 R-98 · R-337).
 * 앞 달이 0 이하면 견줄 수 없어 `null`(화면 "—"). 반올림은 0 에서 먼 쪽(+0.05 → +0.1, −0.05 → −0.1).
 */
export function changePct(prev: bigint, cur: bigint): number | null {
  if (prev <= 0n) return null
  const diff = (cur - prev) * 2000n
  const half = diff / prev
  const tenths = (half + (half >= 0n ? 1n : -1n)) / 2n
  return Number(tenths) / 10
}

/**
 * 전체 월 비용 추이(리뷰 R-98) — 달마다 금액과 앞 달 대비 %(첫 달은 `null` — 화면 "기준"). 머리 줄의 전월 대비는 마지막 점의 %.
 * 첫 달 대비는 두지 않는다(03-decisions 13-200, 리뷰 R-113). 점이 하나뿐이면 `null`.
 */
export function monthTrend(points: readonly { period: string; krw: bigint }[]): {
  points: { period: string; krw: bigint; pct: number | null }[]
  monthPct: number | null
} {
  const out = points.map((p, i) => ({ ...p, pct: i === 0 ? null : changePct(points[i - 1]!.krw, p.krw) }))
  const last = out[out.length - 1]
  return {
    points: out,
    monthPct: last && out.length > 1 ? last.pct : null,
  }
}

// ── 하드웨어 감가상각 · 교체 예상가 (03-flows 13 "재무 개요와 상세", 03-decisions 13-187 · 13-188, 리뷰 R-99) ─────────

/** 감가상각 장부의 한 대 — 셈 재료(`dep`)가 없으면 "계산 제외"(취득가 · 취득일 · 내용연수 가운데 하나라도 없음). */
export type HardwareBookItem = {
  id: string
  classId: string | null
  eolUntil: string | null
  noReplace: boolean
  /** 운영 상태 — 교체 예상가에만 쓴다(`replaceable`, 13-210) */
  opStatus: OpStatus
  /** 폐기 · 분실 확정 가운데 먼저 온 날(없으면 지금 가진 자산) */
  endedOn: string | null
  /** 구매가(계약 연동 · 개별 입력, 7-3) — 없으면 null */
  price: bigint | null
  /** 임대 · 유지보수 계약의 대상 — 구매가가 없어도 "계산 제외" 로 세지 않는다(하드웨어 비용 카드의 "구매가 없음" 과 같다) */
  leased: boolean
  dep: DepreciationAsset | null
  /** 셈 재료 가운데 없는 것(`dep` 이 없을 때만 차 있다) — 하드웨어 상세 "계산 제외" 펼침의 "빠진 것"(03-decisions 13-199 ②) */
  missing: BookMissing[]
}

/** 셈 재료 가운데 없는 것 — 구매가 · 취득일 · 내용연수(03-flows 13 "하드웨어 감가상각" 1) */
export type BookMissing = 'price' | 'day' | 'life'

/**
 * 감가상각 장부(03-flows 13 "하드웨어 감가상각" 1 ~ 3, 6). 취득가 · 취득일은 7-3 구매가 규칙(`purchaseOf` — 계약 연동이면 계약 시작일),
 * 내용연수는 자산의 `eolUntil` → 분류 연수(물려받은 값). `lifeOf` 는 말단 분류의 연수를 돌려준다.
 */
export function hardwareBook(
  assets: readonly {
    id: string; classId: string | null; eolUntil: string | null; noReplace: boolean; opStatus: OpStatus
    disposedOn: string | null; lostOn: string | null
    /** 자산의 개별 취득일 — 구매가가 없어도 "취득일 없음" 을 가르는 데 쓴다(13-199 ②). 셈의 취득일은 구매가 규칙(7-3)을 따른다 */
    purchasedAt?: string | null
  }[],
  prices: ReadonlyMap<string, Purchase>,
  leased: ReadonlySet<string>,
  lifeOf: (classId: string | null) => number | null,
): HardwareBookItem[] {
  return assets.map((a) => {
    const p = prices.get(a.id)
    const endedOn = endedOnOf(a.disposedOn, a.lostOn)
    const years = lifeOf(a.classId)
    const months = p?.day ? lifeMonths(p.day, a.eolUntil, years) : null
    const dep = p && p.day && months !== null ? { cost: p.amount, acquiredOn: p.day, months, endedOn } : null
    return {
      id: a.id, classId: a.classId, eolUntil: a.eolUntil, noReplace: a.noReplace, opStatus: a.opStatus, endedOn,
      price: p?.amount ?? null, leased: leased.has(a.id),
      dep,
      missing: dep ? [] : bookMissing(p ?? null, a.purchasedAt ?? null, a.eolUntil, years),
    }
  })
}

/**
 * 셈 재료 가운데 없는 것(13-199 ② "빠진 것" — 구매가 없음 · 취득일 없음 · 내용연수 없음). 취득일은 구매가 규칙의 날(계약 연동이면 계약 시작일),
 * 없으면 자산의 개별 취득일. 내용연수는 그 취득일로 `lifeMonths` 가 0 이하 · 없음이면 없는 것이고, 취득일이 없으면 자산 `eolUntil` · 분류 연수가 다 없을 때.
 */
export function bookMissing(p: Purchase | null, purchasedAt: string | null, eolUntil: string | null, years: number | null): BookMissing[] {
  const out: BookMissing[] = []
  if (!p) out.push('price')
  const day = p?.day ?? purchasedAt
  if (!day) out.push('day')
  const life = day ? lifeMonths(day, eolUntil, years) !== null : Boolean(eolUntil) || (years !== null && years > 0)
  if (!life) out.push('life')
  return out
}

/** 그달 하드웨어 월 감가액 합(전체 월 비용의 하드웨어 몫). 처분한 달부터 · 내용연수 밖은 0. */
export function depreciationAt(book: readonly HardwareBookItem[], period: string): bigint {
  let sum = 0n
  for (const b of book) if (b.dep) sum += monthlyDepreciation(b.dep, period)
  return sum
}

/** 묶음 하나의 감가상각 합계 — 취득가 = 감가액(누계) + 잔존가 */
export type BookTotals = { count: number; cost: bigint; accumulatedDepreciation: bigint; residualValue: bigint }

/**
 * 그달 말 장부를 묶음(`keyOf`)마다 더한다(5). 처분한 자산 · 아직 취득하지 않은 자산(취득 달이 그달 뒤)은 넣지 않는다.
 * `excluded` 는 묶음마다 "계산 제외" 대수 — 지금 가진 자산 가운데 셈 재료가 없는 것(임대 대상은 뺌). `excludedItems` 는 그 자산들(묶음 합 = 길이).
 */
export function bookTotals(
  book: readonly HardwareBookItem[], period: string, keyOf: (b: HardwareBookItem) => string | null,
): { groups: Map<string, BookTotals>; excluded: Map<string, number>; excludedItems: HardwareBookItem[] } {
  const groups = new Map<string, BookTotals>()
  const excluded = new Map<string, number>()
  // 센 자산 그대로 — 하드웨어 상세의 펼침 줄이 이것이다(13-199 ②, 줄 수 = 숫자)
  const excludedItems: HardwareBookItem[] = []
  for (const b of book) {
    const key = keyOf(b)
    if (key === null) continue
    if (!b.dep) {
      if (b.endedOn === null && !(b.leased && b.price === null)) {
        excluded.set(key, (excluded.get(key) ?? 0) + 1)
        excludedItems.push(b)
      }
      continue
    }
    if (b.dep.acquiredOn.slice(0, 7) > period) continue
    const v = residualAt(b.dep, period)
    if (!v) continue
    const g = groups.get(key) ?? { count: 0, cost: 0n, accumulatedDepreciation: 0n, residualValue: 0n }
    g.count += 1
    g.cost += b.dep.cost
    g.accumulatedDepreciation += v.accumulatedDepreciation
    g.residualValue += v.residualValue
    groups.set(key, g)
  }
  return { groups, excluded, excludedItems }
}

/** 처분 손실(6) — `year`('YYYY')에 폐기 · 분실 확정한 자산의 그때 잔존가 합과 대수. */
export function disposalLossIn(book: readonly HardwareBookItem[], year: string): { krw: bigint; count: number } {
  let krw = 0n
  let count = 0
  for (const b of book) {
    const loss = b.dep ? disposalLoss(b.dep) : null
    if (!loss || loss.period.slice(0, 4) !== year) continue
    krw += loss.krw
    count += 1
  }
  return { krw, count }
}

/** 교체 예상가 한 칸 — 금액 · 대수 · 같은 분류 평균가로 센 대수 */
export type ReplacementCell = { krw: bigint; count: number; averaged: number }

/**
 * 교체 예상가(올해 · 내년, 03-flows 13 표 · 13-188). `eolUntil` 이 그 기간 안인 지금 가진 자산의 구매가 합과 대수 — 기존 "교체 예정" 과 같은
 * 셈을 기간만 바꿔 쓴다: **올해는 이미 지난 것도 넣는다**(가장 급한 자산이 빠지지 않게, U7-5 (가)) — `eolUntil ≤ 올해 12/31`,
 * 내년은 다음 해 1/1 ~ 12/31. 처분한 자산과 `replaceable` 이 아닌 자산(재고 · 초기화 필요 · `noReplace`, 13-210)은 뺀다. 구매가가 없으면 같은 말단 분류의 평균 구매가(구매가가 있는 지금 가진 자산)로
 * 세고 `averaged` 로 센다 — 평균도 없으면 0 으로 세고 대수만 넣는다.
 */
export function replacementEstimate(
  book: readonly HardwareBookItem[], thisYear: string, keyOf: (b: HardwareBookItem) => string | null,
): Map<string, { thisYear: ReplacementCell; nextYear: ReplacementCell }> {
  const avg = new Map<string, { sum: bigint; n: number }>()
  for (const b of book) {
    if (b.endedOn !== null || b.price === null || !b.classId) continue
    const g = avg.get(b.classId) ?? { sum: 0n, n: 0 }
    g.sum += b.price
    g.n += 1
    avg.set(b.classId, g)
  }
  const nextYear = String(Number(thisYear) + 1)
  const out = new Map<string, { thisYear: ReplacementCell; nextYear: ReplacementCell }>()
  for (const b of book) {
    if (b.endedOn !== null || !replaceable(b) || !b.eolUntil) continue
    const y = b.eolUntil.slice(0, 4)
    const slot = y <= thisYear ? 'thisYear' : y === nextYear ? 'nextYear' : null
    if (!slot) continue
    const key = keyOf(b)
    if (key === null) continue
    const g = out.get(key) ?? { thisYear: { krw: 0n, count: 0, averaged: 0 }, nextYear: { krw: 0n, count: 0, averaged: 0 } }
    const cell = g[slot]
    cell.count += 1
    if (b.price !== null) cell.krw += b.price
    else {
      const a = b.classId ? avg.get(b.classId) : undefined
      if (a && a.n > 0) {
        cell.krw += a.sum / BigInt(a.n)
        cell.averaged += 1
      }
    }
    out.set(key, g)
  }
  return out
}

/** 1인당 평균(원 단위 내림). 사람이 없으면 null. */
export function perHead(amount: bigint, people: number): bigint | null {
  return people > 0 ? amount / BigInt(people) : null
}

/** 보조 단위 금액을 소수 둘째 자리 문자열로 — `69300n` → `'693.00'`. 화면은 core 의 `amount()` 로 기호를 붙인다. */
export function minorToText(minor: bigint): string {
  const neg = minor < 0n
  const v = neg ? -minor : minor
  return `${neg ? '-' : ''}${v / 100n}.${String(v % 100n).padStart(2, '0')}`
}

/** 소수 문자열을 보조 단위로 — `'693.5'` → `69350n`. 계약 금액은 `Decimal(14,2)` 다. */
export function textToMinor(v: string): bigint {
  const neg = v.startsWith('-')
  const [i, f = ''] = (neg ? v.slice(1) : v).split('.')
  const n = BigInt(i || '0') * 100n + BigInt((f + '00').slice(0, 2))
  return neg ? -n : n
}

// ── 목록 필터 버튼(03-decisions 13-3 · 13-5, step-U U-12a) ──

/** 갱신 임박의 날 수(90) — 정본은 core/domain 하나다(03-decisions 13-103). 갱신 목록(`listRenewals`) · 요약 카드 "90일 안에 갱신" 과 같은 창 */
export { RENEW_SOON_DAYS }

/**
 * 갱신일이 오늘부터 90일(`RENEW_SOON_DAYS`) 안이거나 **이미 지났다**(갱신 목록과 같은 기준 — 지난 갱신을 빼면 놓친 계약이 조용히 사라진다, 03-flows 13).
 * 해지 · 보관한 계약은 남은 날이 `null` 이라 들지 않는다.
 */
export function renewSoon(days: number | null | undefined): boolean {
  return days !== null && days !== undefined && days <= RENEW_SOON_DAYS
}

/**
 * 갱신 대상인 주기인가(03-decisions 13-151, 리뷰 R-63) — **일회성(`ONETIME`)은 갱신이 없다.** 한 번 사고 끝나는 돈이라 다시 낼 날이
 * 없고, 구매 계약의 종료일은 보증 · 내용연수의 끝이지 갱신일이 아니다. 갱신 임박(90일) · 급한 일의 창(30일) · 만료 알림 · 소프트웨어
 * 갱신 임박 · 계약 목록 "90일 안 갱신" 이 모두 이 판정을 따른다. 계약 목록 · 상세의 갱신 칸은 일회성이면 "—" 다.
 */
export function renews(cycle: string): boolean {
  return cycle !== 'ONETIME'
}

/** 계약별 기간 막대의 빨강 단계(03-decisions 13-414) — 주황은 갱신 임박(`RENEW_SOON_DAYS`)과 같은 창이다. D-day 글자색 네 단계(`dayClass`)와 다르다 */
export const RENEW_URGENT_DAYS = 30

/** 계약별 기간 막대의 상태 — 30일 안 갱신 · 90일 안 갱신 · 진행 중 · 종료(해지 포함) */
export type ContractBarState = 'urgent' | 'soon' | 'live' | 'ended'

/**
 * 비용·계약 "계약별" 막대의 상태(03-decisions 13-414 · 리뷰 R-369, screens/cost "계약별 막대" 표의 순서 그대로).
 * `renewDays` 는 service 가 센 값(갱신일, 없으면 종료일까지 남은 날)이다. **종료일이 지난 자동 갱신 계약은 종료가 아니다** —
 * 월간 비용이 계속 이어지므로(`fullMonthlyAt`) 다음 계약을 등록할 때까지 지난 갱신으로 알린다.
 */
export function contractBarState(
  c: { cycle: string; endDate: string; autoRenew: boolean; terminatedAt: string | null; renewed: boolean; renewDays: number | null },
  today: string,
): ContractBarState {
  if (c.terminatedAt) return 'ended'
  if (c.renewed) return 'live'
  if (c.endDate < today && !(c.autoRenew && renews(c.cycle))) return 'ended'
  if (c.renewDays === null) return 'live'
  if (c.renewDays <= RENEW_URGENT_DAYS) return 'urgent'
  return renewSoon(c.renewDays) ? 'soon' : 'live'
}

/** 계약 목록의 필터 버튼(13-5) — 전체(보관 제외) · 진행 중 · 90일 안 갱신 · 해지 · 보관 */
export type ContractButton = 'live' | 'renew' | 'terminated' | 'archived'

/**
 * 계약 하나가 드는 버튼들. **보관은 다른 버튼에 들지 않는다** — 보관한 계약은 목록에서 치운 것이라 기본(전체)에서 빠진다(03-flows 12).
 * 진행 중 = 해지 · 보관되지 않은 계약("살아 있는" 계약, 03-flows 13). 90일 안 갱신은 진행 중의 일부다.
 */
export function contractButtons(c: { terminatedAt: string | null; archivedAt: string | null; renewDays: number | null; renewed: boolean }): ContractButton[] {
  if (c.archivedAt) return ['archived']
  if (c.terminatedAt) return ['terminated']
  // 뒤 계약이 있으면 갱신을 처리한 것 — 90일 안 갱신에 들지 않는다(13-169 ②, 갱신 목록 `renewalWindow` 와 같음)
  return renewSoon(c.renewDays) && !c.renewed ? ['live', 'renew'] : ['live']
}

/** 새 계약 폼의 기간 기본값을 찾는 열쇠 — `소프트웨어 id:플랜 id`, 플랜이 없으면 `소프트웨어 id:`(리뷰 R-39). service 와 폼이 같이 쓴다 */
export function contractTermKey(softwareId: string, planId: string | null): string {
  return `${softwareId}:${planId ?? ''}`
}

// ── 갱신 사슬 · 연도별 비용(03-decisions 13-166, 리뷰 R-72) ─────────────────

/**
 * "갱신" 단추를 그리는 계약인가 — **일회성 · 해지한 계약은 없다**(13-166 ①, screens 계약 "갱신 · 연도별 비용"). 일회성은 갱신이
 * 없고(13-151), 해지한 계약은 이어 갈 계약이 아니다. 보관은 목록에서 치운 것이라 막지 않는다. 권한(비용 수정)은 화면이 따로 본다.
 * **뒤 계약이 이미 있으면 없다** — 갱신을 처리한 계약이다(13-169 ②). 한 계약을 두 번 잇는 갈래는 "이전 계약" 고르기로만 생긴다.
 */
export function renewable(c: { cycle: string; terminatedAt: string | null; renewed: boolean }): boolean {
  return renews(c.cycle) && !c.terminatedAt && !c.renewed
}

type TargetRef = { assetId: string | null; softwareId: string | null; planId: string | null }

/** 계약 대상 줄의 열쇠 — 자산은 `asset:<id>`, 소프트웨어는 플랜까지 `sw:<소프트웨어 id>:<플랜 id>`(지난 계약 기간과 같은 열쇠, R-39) */
function targetKey(t: TargetRef): string {
  return t.assetId ? `asset:${t.assetId}` : `sw:${contractTermKey(t.softwareId!, t.planId)}`
}

/**
 * 두 계약이 **같은 대상**인가 — 대상 줄이 하나 이상 같다(소프트웨어는 플랜까지 같아야 한다). 갱신 사슬은 같은 대상의 앞 계약만 잇는다
 * (02-data-model `contract.previousId`). 해마다 자산 한 대를 더하거나 빼도 같은 계약의 다음 해로 본다.
 */
export function sharesTarget(a: readonly TargetRef[], b: readonly TargetRef[]): boolean {
  const keys = new Set(a.map(targetKey))
  return b.some((t) => keys.has(targetKey(t)))
}

/**
 * 갱신 계약의 기간 — **앞 계약 종료일 다음 날부터 같은 길이**, 개월 수는 그 값(screens 계약 "갱신 · 연도별 비용").
 * 앞 계약의 기간이 고르는 기간(1개월 · 1년 · 기타)이면 그 기간으로 종료일을 세고(`termEndDay` — 말일을 지킨다), "직접" 이면 같은 날 수로 둔다.
 * 직접일 때 개월 수는 앞 계약의 값이되 새 날짜가 걸친 달 수를 넘지 않는다.
 */
export function renewTerm(prev: { startDate: string; endDate: string; months: number }): { startDate: string; endDate: string; months: number } {
  const startDate = shiftDays(prev.endDate, 1)
  const term = termOf(prev.startDate, prev.endDate, prev.months)
  if (term !== null) return { startDate, endDate: termEndDay(startDate, term)!, months: term }
  const endDate = shiftDays(startDate, daysBetween(prev.startDate, prev.endDate))
  return { startDate, endDate, months: Math.min(prev.months, maxContractMonths(startDate, endDate)) }
}

/**
 * 갱신 계약의 갱신일 — **앞 계약의 (종료일 − 갱신일) 날 수만큼 새 종료일 앞**(03-decisions 13-174 ②, screens 계약 "갱신 · 연도별 비용").
 * 앞 계약 갱신일이 비었으면 비운다. 종료 15일 전에 갱신하던 계약은 새 계약도 새 종료 15일 전이다.
 */
export function renewDateOf(prev: { endDate: string; renewDate: string | null }, nextEndDate: string): string | null {
  if (prev.renewDate === null) return null
  return shiftDays(nextEndDate, -daysBetween(prev.renewDate, prev.endDate))
}

// ── 외화 계약의 환율 (03-flows 13 "외화 계약의 환율") ─────────────

/**
 * 고시 환율을 며칠까지 거슬러 쓸지. 공시는 영업일에만 나오므로 주말·공휴일에는
 * 직전 영업일 행을 쓴다. 7일은 설·추석 연휴(최대 5일 + 주말)를 덮는 가장 짧은 길이다.
 * 이보다 오래된 고시만 남아 있으면 수집이 멈춘 것이므로 자동 적용을 포기하고 사람에게 넘긴다.
 */
export const FX_MAX_AGE_DAYS = 7

/** 고시 환율 한 줄 — 율 · 고시 기관 · 고시일 */
export type FxQuote = { rate: string; source: string; on: string }

/**
 * 환율을 찾는 날 — 기준일, 그날이 **오늘보다 뒤면 오늘**(03-decisions 13-174 ①). 아직 오지 않은 날의 고시는 없다.
 * 갱신을 미리 만들거나 갱신일이 앞날인 계약을 저장할 때다. 기준일이 오늘이거나 지났으면 기준일 그대로다.
 */
export function fxLookupDay(baseDay: string, today: string): string {
  return baseDay > today ? today : baseDay
}

/**
 * 찾은 고시에 며칠 지났는지(`ageDays`)를 붙인다 — **찾는 날(`fxLookupDay`)부터** 잰다. 기준일이 앞날이면 7일 상한은 오늘부터다
 * (03-decisions 13-174 ①). 기준일부터 재면 오늘 나온 고시도 "n일 지났다" 며 늘 막힌다.
 */
export function fxAged(quote: FxQuote, baseDay: string, today: string): FxQuote & { ageDays: number } {
  return { ...quote, ageDays: daysBetween(quote.on, fxLookupDay(baseDay, today)) }
}

/**
 * 자동 적용으로 저장할 수 없는 까닭 — 쓸 수 있으면 `null`. 저장 경로(만들기 · 고치기)가 함께 쓴다(03-flows 13).
 * 찾는 날까지 고시가 아예 없거나(시스템 도입 전 기준일 · 수집 전), 가장 최근 고시가 7일을 넘었으면(수집이 멈춤) 사람에게 넘긴다.
 */
export function fxBlockReason(
  currency: string,
  baseDay: string,
  today: string,
  found: (FxQuote & { ageDays: number }) | null,
): string | null {
  if (!found) {
    // 기준일이 시스템 도입 전이면 그 날짜 고시가 아예 없다. 과거 계약을 옮겨 적는
    // 초기 작업에서 늘 걸리므로, 수집기 문제처럼 읽히지 않게 날짜를 함께 적는다.
    return `${showDate(fxLookupDay(baseDay, today))} 이전의 ${currency} 고시 환율이 없습니다. ` +
      '자동 적용을 끄고 당시 적용 환율을 직접 입력하십시오.'
  }
  if (found.ageDays > FX_MAX_AGE_DAYS) {
    return `가장 최근 ${currency} 고시가 ${showDate(found.on)} 자로 ${found.ageDays}일 지났습니다. ` +
      '자동 적용을 끄고 직접 입력하십시오.'
  }
  return null
}

/** 사슬을 이루는 계약 하나 — id · 앞 계약 · 정렬 열쇠 */
export type ChainLink = { id: string; previousId: string | null; startDate: string; createdAt: number }

/**
 * `id` 가 든 **사슬 전체** — 앞으로는 `previousId` 를, 뒤로는 그 계약을 앞 계약으로 둔 계약들을 따라간다. 한 계약을 두 번 갱신했으면
 * 둘 다 든다(갈래). 오래된 순 — 시작일 → 만든 때 → id. 고리는 service 가 막지만, 읽을 때도 한 번 본 계약은 다시 따라가지 않는다.
 */
export function chainOf(links: readonly ChainLink[], id: string): ChainLink[] {
  const byId = new Map(links.map((l) => [l.id, l]))
  const next = new Map<string, string[]>()
  for (const l of links) if (l.previousId) next.set(l.previousId, [...(next.get(l.previousId) ?? []), l.id])
  if (!byId.has(id)) return []
  const seen = new Set<string>()
  // 맨 앞까지 거슬러 간 뒤 거기서부터 뒤로 모두 — 앞쪽 갈래(앞 계약의 다른 갱신)도 같은 사슬이다
  let head = id
  while (true) {
    seen.add(head)
    const p = byId.get(head)!.previousId
    if (!p || !byId.has(p) || seen.has(p)) break
    head = p
  }
  const out = new Set<string>([head])
  const queue = [head]
  while (queue.length) {
    for (const c of next.get(queue.shift()!) ?? []) {
      if (out.has(c)) continue
      out.add(c)
      queue.push(c)
    }
  }
  return [...out].map((x) => byId.get(x)!).sort((a, b) =>
    a.startDate !== b.startDate ? (a.startDate < b.startDate ? -1 : 1)
      : a.createdAt !== b.createdAt ? a.createdAt - b.createdAt
        : a.id < b.id ? -1 : 1)
}

/**
 * `id` 의 앞 계약으로 `previousId` 를 두면 **고리**가 생기는가 — `previousId` 에서 앞으로 거슬러 가다 `id` 를 만나면 고리다.
 * `lookup` 은 계약 id → 그 계약의 앞 계약. 자기 자신은 고리다.
 */
export function makesLoop(id: string, previousId: string, lookup: ReadonlyMap<string, string | null>): boolean {
  const seen = new Set<string>()
  let cur: string | null = previousId
  while (cur) {
    if (cur === id) return true
    if (seen.has(cur)) return false
    seen.add(cur)
    cur = lookup.get(cur) ?? null
  }
  return false
}

/**
 * 연도별 비용의 전년 대비 — **바로 앞 줄과 견준** 증감률(%, 소수 첫째 자리 반올림). 앞 줄이 없거나 앞 줄 금액이 0 이면 `null`("—").
 * 금액은 원화 정수(`toKrw`)다.
 */
export function changeFromPrevious(prev: bigint | null, cur: bigint): number | null {
  if (prev === null || prev === 0n) return null
  const tenths = ((cur - prev) * 2000n) / prev
  // 반올림 — 0.05 는 0.1 로(음수는 −0.05 → −0.1)
  const r = tenths >= 0n ? (tenths + 1n) / 2n : (tenths - 1n) / 2n
  return Number(r) / 10
}

/**
 * 연도별 비용 한 줄의 전년 대비 — **주기가 같은** 바로 앞 줄과만 견준다(2026-12-04, 03-decisions 13-174 ⑤). 월간 계약의 금액은 한 달 치,
 * 연간은 한 해 치라 주기가 다르면 견줄 수 없다 — 그때 · 앞 줄이 없을 때 `null`("—"). 금액은 원화 정수(`toKrw`)다.
 */
export function yearChange(
  prev: { cycle: ContractCycle; krw: bigint } | null,
  cur: { cycle: ContractCycle; krw: bigint },
): number | null {
  if (prev === null || prev.cycle !== cur.cycle) return null
  return changeFromPrevious(prev.krw, cur.krw)
}

/** 전년 대비를 화면 글자로 — `+8.3%` · `-2%` · `0%`. 없으면 "—" */
export function changeText(pct: number | null): string {
  if (pct === null) return '—'
  if (pct === 0) return '0%'
  return `${pct > 0 ? '+' : '-'}${Math.abs(pct)}%`
}

/** 퇴사 정리 합계를 나눌 때 보는 플랜의 이번 달 시트 — 상한(없으면 `null`)과 쓰는 시트 */
export type LeavePlanSeats = { seatCap: number | null; seatsUsed: number }

/**
 * 퇴사 정리 상자 "해제할 계정" 의 줄 금액과 합계(03-decisions 13-179, screens "임직원 상세", 리뷰 R-94). 줄 금액은 그 계정 플랜의 **1석 월 단가
 * (원화)** — 03-flows 13 "플랜 단가로 세는 비용" 이 센 값(`seatKrw`)을 받아 쓸 뿐 새로 세지 않는다. 플랜이 없거나 단가가 없거나(지도에 없음)
 * 무료(0) · 환율 없음(`null`)이면 줄 금액이 없고(`null`) 합계에서 뺀다. 셈에 드는 좌석이 아닌 계정(`seatCounted` 거짓 — 비활성 · 좌석을 쓰지 않음)도
 * 금액 없이 줄만 두고 합계에서 뺀다 — 03-flows 13 좌석 집계와 같은 기준(03-decisions 13-196 · 리뷰 137). 금액이 붙은 줄이 하나도 없으면 합계도 없다(`null`).
 *
 * 합계는 두 줄로 나눈다(03-flows 3 "퇴사 정리 합계 나누기", 03-decisions 13-216, 리뷰 R-118) — 금액이 붙은 계정마다 그 플랜의 시트(`seats`)를 본다.
 * 상한이 없으면(또는 지도에 없으면) **해제하면 줄어드는 비용**(`reduceKrw`). 상한이 있으면 셀 시트가 상한을 넘은 수(`max(0, 사용 − 상한)`)까지는
 * 줄어드는 비용, 그 밖은 **해제해도 나가는 비용**(`keepKrw`) — 같은 플랜의 계정이 여럿이면 넘친 수를 줄 순서대로 앞에서부터 채운다. 새 셈은 없고
 * 두 줄의 합은 `totalKrw` 와 원 단위까지 같다. 0 인 줄은 `null`(그리지 않는다).
 */
export function leaveAccountCosts<T extends { planId: string | null; seatCounted: boolean }>(
  rows: readonly T[],
  seatKrw: ReadonlyMap<string, bigint | null>,
  seats: ReadonlyMap<string, LeavePlanSeats> = new Map(),
): { rows: (T & { monthlyKrw: string | null })[]; totalKrw: string | null; reduceKrw: string | null; keepKrw: string | null } {
  let total = 0n
  let reduce = 0n
  let keep = 0n
  let priced = 0
  /** 플랜마다 아직 "줄어드는 비용" 으로 셀 수 있는 넘친 시트 수 — 상한이 없으면 끝이 없다 */
  const overLeft = new Map<string, number>()
  const out = rows.map((r) => {
    const v = r.planId === null || !r.seatCounted ? null : (seatKrw.get(r.planId) ?? null)
    if (v === null || v <= 0n) return { ...r, monthlyKrw: null }
    total += v
    priced += 1
    const s = seats.get(r.planId!)
    if (!s || s.seatCap === null) {
      reduce += v
    } else {
      const left = overLeft.get(r.planId!) ?? Math.max(0, Math.max(0, s.seatsUsed) - Math.max(0, s.seatCap))
      if (left > 0) reduce += v
      else keep += v
      overLeft.set(r.planId!, Math.max(0, left - 1))
    }
    return { ...r, monthlyKrw: v.toString() }
  })
  return {
    rows: out,
    totalKrw: priced === 0 ? null : total.toString(),
    reduceKrw: reduce > 0n ? reduce.toString() : null,
    keepKrw: keep > 0n ? keep.toString() : null,
  }
}

// ── 재무 상세 — 갱신 예정 · 미사용 좌석 · 팀별 1인당 (03-flows 13 "재무 개요와 상세", 03-decisions 13-185 · 13-182, 리뷰 R-100) ─────────

/** 기간 고르기 값 — 주소의 값이 이 가운데 없으면 첫 값(기본) */
export function pickOne<T extends string | number>(raw: unknown, allowed: readonly T[]): T {
  const v = Array.isArray(raw) ? raw[0] : raw
  return allowed.find((a) => String(a) === v) ?? allowed[0]!
}

/** `from` ~ `to`('YYYY-MM') 의 달 차례 */
export function periodsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let p = from; p <= to; p = addMonths(p, 1)) out.push(p)
  return out
}

/**
 * 갱신 예정의 달마다 금액 · 누계(screens "재무 상세" 갱신 예정 — 누계 꺾은선, 점 위 그달 갱신 소프트웨어 이름). `months` 는 이번 달부터
 * 기간 끝 달까지. 이름은 그달 금액 큰 순, 같으면 이름 순.
 */
export function renewalMonths(
  rows: readonly { on: string; name: string; krw: bigint }[], months: readonly string[],
): { period: string; krw: bigint; cumulative: bigint; names: string[] }[] {
  let run = 0n
  return months.map((period) => {
    const inMonth = rows.filter((r) => r.on.slice(0, 7) === period)
    const krw = inMonth.reduce((s, r) => s + r.krw, 0n)
    run += krw
    const names = [...new Set(byAmountDesc(inMonth.map((r) => ({ label: r.name, amount: r.krw }))).map((r) => r.label))]
    return { period, krw, cumulative: run, names }
  })
}

/**
 * 미사용 좌석이 "이어진 달"(03-flows 13 표) — 미사용이 0 보다 큰 달이 이번 달까지 끊기지 않고 이어진 수. `idleOf` 가 그달의 미사용 좌석
 * (기록이 없으면 null — 끊긴 것으로 본다). 이번 달이 0 이면 0.
 */
export function idleStreak(idleOf: (period: string) => number | null, thisMonth: string, limit = 600): number {
  let n = 0
  for (let p = thisMonth; n < limit; p = addMonths(p, -1)) {
    const v = idleOf(p)
    if (v === null || v <= 0) break
    n += 1
  }
  return n
}

/** "정리 권고" 태그를 붙이는 이어진 달 — 3개월 이상(03-decisions 13-207) */
export const IDLE_CLEANUP_MONTHS = 3

/** 미사용 좌석이 이어진 달이 정리 권고 기준(3개월) 이상인가(03-decisions 13-207) */
export function needsCleanup(streak: number): boolean {
  return streak >= IDLE_CLEANUP_MONTHS
}

/**
 * 미사용 좌석 화면 그래프 아래 목록의 차례(03-decisions 13-207) — 이번 달 미사용 금액이 큰 순, 금액을 셀 수 없는 줄(환율 없음)은 뒤,
 * 같으면 이름 순. "그 외" 로 합치지 않는다.
 */
export function byIdleNow<T extends { label: string; nowKrw: bigint | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.nowKrw === null || b.nowKrw === null) {
      if (a.nowKrw !== b.nowKrw) return a.nowKrw === null ? 1 : -1
    } else if (a.nowKrw !== b.nowKrw) return a.nowKrw > b.nowKrw ? -1 : 1
    return a.label.localeCompare(b.label, 'ko')
  })
}

/** 점 위 글 사이에 비워 둘 가로 틈(그림 좌표) */
export const LABEL_GAP = 8

/**
 * 점 위 글이 차지하는 가로 길이의 근사(그림 좌표) — 고정폭 글꼴 기준으로 영문 · 숫자 · 기호는 0.6em, 한글 · 전각 · "…" · "₩" 는 1em 으로
 * 넉넉히 센다(실제보다 좁게 세면 겹친다). 갱신 예정 꺾은선의 겹침 피하기(리뷰 149, 13-212)에 쓴다.
 */
export function labelWidth(text: string, fontPx = 12): number {
  let em = 0
  for (const ch of text) em += ch.codePointAt(0)! < 0x2000 ? 0.6 : 1
  return em * fontPx
}

/**
 * 점 위 글의 높이 차례(리뷰 149, 13-212) — 0 은 점 바로 위 줄, 1 · 2 는 그 위 줄, 글이 없는 점은 -1. 끝 점(누계 — 오른쪽 끝을 점에 맞춰
 * 왼쪽으로 뻗는다)부터 앞으로 오며, 같은 줄에 이미 놓인 글과 가로로 겹치지 않는 가장 낮은 줄을 고른다. 줄이 모자라면 맨 위 줄.
 * `spans` 는 점마다 글의 가로 범위(그림 좌표), 글이 없으면 null.
 */
export function labelTiers(spans: readonly ({ from: number; to: number } | null)[], maxTier = 2): number[] {
  const placed: { from: number; to: number }[][] = []
  const out = spans.map(() => -1)
  for (let i = spans.length - 1; i >= 0; i--) {
    const s = spans[i]
    if (!s) continue
    let t = 0
    while (t < maxTier && (placed[t] ?? []).some((p) => s.from < p.to + LABEL_GAP && p.from < s.to + LABEL_GAP)) t++
    ;(placed[t] ??= []).push(s)
    out[i] = t
  }
  return out
}

/**
 * 점 위 글의 세로 자리(SVG 글 기준선 y, 리뷰 R-143). `base` 는 글마다 제 자리(점 바로 위, 또는 위 줄이면 걸친 점 가운데 가장 높은 점 위)이고
 * 글이 없으면 null. 위 줄(`tiers` 가 큰) 글은 가로로 겹치는 아래 줄 글보다 적어도 `up` 만큼 위에 둔다 — 글마다 제 자리의 기준 점이 달라
 * 줄 차례만으로는 같은 높이에 겹칠 수 있다(첫 점 글을 안쪽으로 붙이면서 드러남).
 */
export function stackLabelYs(
  base: readonly (number | null)[],
  spans: readonly ({ from: number; to: number } | null)[],
  tiers: readonly number[],
  up: number,
): (number | null)[] {
  const out: (number | null)[] = base.map(() => null)
  const order = base.flatMap((b, i) => (b !== null && spans[i] ? [i] : [])).sort((a, b) => tiers[a]! - tiers[b]! || b - a)
  for (const i of order) {
    const s = spans[i]!
    let at = base[i]!
    for (const k of order) {
      const o = out[k]
      const sk = spans[k]!
      if (o === null || o === undefined || k === i || tiers[k]! >= tiers[i]!) continue
      if (s.from < sk.to + LABEL_GAP && sk.from < s.to + LABEL_GAP) at = Math.min(at, o - up)
    }
    out[i] = at
  }
  return out
}

/**
 * 고른 기간 가운데 기록이 있는 달 수(03-flows 13 표 "기록이 고른 기간보다 짧으면 '기록 시작 후 n개월분'"). `firstRecord` 는 가장 이른
 * `plan_seat_month` 의 달(없으면 이번 달 — 지금 값만 있다). 기간보다 짧으면 그 달 수, 아니면 null.
 */
export function recordedMonths(firstRecord: string | null, months: readonly string[]): number | null {
  const start = recordStart(firstRecord, months)
  const n = months.filter((m) => m >= start).length
  return n < months.length ? n : null
}

/**
 * 기록이 시작된 달 — `recordedMonths` 와 같은 기준(가장 이른 기록 달, 없거나 이번 달보다 뒤면 이번 달). 머리 "기록 시작 후 n개월분" 과
 * 막대의 "기록 없음" 칸이 다른 달을 기록 시작으로 보지 않게 둘 다 이 값을 쓴다(03-decisions 13-233 ①, 리뷰 R-147).
 */
export function recordStart(firstRecord: string | null, months: readonly string[]): string {
  const thisMonth = months[months.length - 1]!
  return firstRecord === null || firstRecord > thisMonth ? thisMonth : firstRecord
}

/**
 * 미사용 시트 월간 비용 막대의 한 달 칸(03-decisions 13-233 ①) — 기록 시작 전 달은 `none`("기록 없음", 막대 · 금액 없음), 기록이 있고
 * 금액이 0 이면 `zero`("₩0"), 그 밖은 `amount`. 기록이 없는 것과 0 인 것을 같은 모양으로 그리지 않는다.
 */
export function idleMonthKind(period: string, start: string, krw: string): 'none' | 'zero' | 'amount' {
  if (period < start) return 'none'
  return BigInt(krw) === 0n ? 'zero' : 'amount'
}

// ── 소비자물가 수집(05-operations "소비자물가 수집", 03-decisions 13-189, 리뷰 R-101) ─────────

/** ECOS `StatisticSearch` 응답의 한 줄 — 실제 응답으로 확인한 칸만(2026-12-08) */
export type CpiIndexRow = { TIME?: string | null; DATA_VALUE?: string | null }

/** 수집이 저장할 한 달 — 상승률(%, 소수 한 자리) */
export type CpiRateRow = { period: string; rate: number }

/**
 * 지수 줄을 달마다의 **전년 동월 대비 상승률**로(05-operations — 이 표는 지수만 준다). 상승률 = (그달 지수 ÷ 12개월 앞 지수 − 1) × 100,
 * 소수 한 자리 · 0 에서 먼 쪽 반올림. 12개월 앞 지수가 없거나, 지수가 숫자가 아니거나 0 이하면 그달은 뺀다. 달 순으로.
 * 지수는 `"115.71"` 꼴 글자다 — 소수 둘째 자리까지 정수로 바꿔 부동소수 오차 없이 나눈다.
 */
export function cpiRates(rows: readonly CpiIndexRow[]): CpiRateRow[] {
  const byMonth = new Map<string, bigint>()
  for (const r of rows) {
    const t = r.TIME?.trim() ?? ''
    const v = r.DATA_VALUE?.trim() ?? ''
    if (!/^\d{6}$/.test(t) || !/^\d+(\.\d{1,4})?$/.test(v)) continue
    const [int, frac = ''] = v.split('.')
    const scaled = BigInt(int! + frac.padEnd(4, '0'))
    if (scaled <= 0n) continue
    byMonth.set(`${t.slice(0, 4)}-${t.slice(4)}`, scaled)
  }
  const out: CpiRateRow[] = []
  for (const period of [...byMonth.keys()].sort()) {
    const ago = `${Number(period.slice(0, 4)) - 1}${period.slice(4)}`
    const before = byMonth.get(ago)
    if (before === undefined) continue
    // (지금 − 앞) / 앞 × 1000 → 10분의 1 % 정수, 0 에서 먼 쪽 반올림
    const twice = ((byMonth.get(period)! - before) * 2000n) / before
    const tenths = (twice + (twice >= 0n ? 1n : -1n)) / 2n
    out.push({ period, rate: Number(tenths) / 10 })
  }
  return out
}

/** 금액 순 앞 `n` 개와 나머지 합(시안 README 공통 판단 4 — 앞 여섯 범주색, 나머지 회색 "그 외 n개"). 0원은 뺀다 */
export function topShares<T extends { krw: bigint }>(rows: readonly T[], n = 6): { top: T[]; rest: { count: number; krw: bigint } } {
  const sorted = rows.filter((r) => r.krw > 0n).sort((a, b) => (a.krw === b.krw ? 0 : a.krw > b.krw ? -1 : 1))
  const rest = sorted.slice(n)
  return { top: sorted.slice(0, n), rest: { count: rest.length, krw: rest.reduce((s, r) => s + r.krw, 0n) } }
}

/**
 * 계약 기간 진행률(리뷰 R-155, 시안 `SoftwareDetailInfo` "가장 이른 갱신") — 시작일부터 끝(갱신일)까지 오늘이 몇 % 지났는지. 0 ~ 100 으로 자르고
 * 시작일이 끝보다 늦거나 같으면 null(그릴 막대가 없다). 날짜는 `yyyy-mm-dd`.
 */
export function termProgress(start: string, end: string, today: string): number | null {
  const total = daysBetween(start, end)
  if (total <= 0) return null
  return Math.max(0, Math.min(100, Math.round((daysBetween(start, today) / total) * 100)))
}

/**
 * 직무별 계정 수(리뷰 R-155, 시안 `SoftwareDetailInfo` "계정 n개 · 직무별") — 고를 수 있는 계정(`accountPool`)을 그 사용자가 재직자인 직무로 센다.
 * 직무로 고를 수 없는 계정(직무 없음 · 재직 중이 아님)은 `outside` 로 따로 센다 — 계정 표의 "직무로 고를 수 없는 계정 n건" 과 같은 셈이다.
 * 0 인 직무는 빼고 수가 많은 순(같으면 이름 순)이다.
 */
export function jobShares(
  pool: readonly { personId: string }[], roles: readonly { name: string; activePersonIds: readonly string[] }[],
): { roles: { name: string; n: number }[]; outside: number } {
  const roleOf = new Map<string, string>()
  for (const r of roles) for (const p of r.activePersonIds) if (!roleOf.has(p)) roleOf.set(p, r.name)
  const n = new Map<string, number>()
  let outside = 0
  for (const a of pool) {
    const name = roleOf.get(a.personId)
    if (name === undefined) outside += 1
    else n.set(name, (n.get(name) ?? 0) + 1)
  }
  return {
    roles: [...n].map(([name, k]) => ({ name, n: k })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'ko')),
    outside,
  }
}

/**
 * 미사용 시트 화면 축소 권고에 적을 플랜(03-decisions 13-247, 리뷰 R-182) — 한 달 값(연 결제는 ÷12)이 큰 순 셋. 금액을 볼 수 없거나 환율이 없으면 빈 시트 수로
 */
export function idleTop<T extends { seats: number; cycle: 'MONTHLY' | 'ANNUAL'; krw?: string | null }>(rows: readonly T[], n = 3): T[] {
  const perMonth = (r: T) => (r.krw ? BigInt(r.krw) / (r.cycle === 'ANNUAL' ? 12n : 1n) : -1n)
  return [...rows]
    .map((r, i) => ({ r, i, k: perMonth(r) }))
    .sort((a, b) => (a.k === b.k ? b.r.seats - a.r.seats || a.i - b.i : a.k > b.k ? -1 : 1))
    .slice(0, n)
    .map((x) => x.r)
}

// ── 구매 정보 가져오기(03-flows 14-2, 03-decisions 13-254, 리뷰 R-192) ──

/** 읽는 열 — 대조 열쇠는 자산번호. 예시 파일의 `이름` 열은 읽지 않는다 */
export const PURCHASE_IMPORT_COLUMNS = ['자산번호', '구매가', '취득일'] as const
export type PurchaseImportColumn = (typeof PURCHASE_IMPORT_COLUMNS)[number]
/** 예시 파일의 열 — 읽는 열 셋 사이에 `이름`(읽지 않음) */
export const PURCHASE_TEMPLATE_COLUMNS = ['자산번호', '이름', '구매가', '취득일'] as const
/** 구매가 상한 — 자산 상세 구매 정보 쓰기와 같다(13자리) */
export const PURCHASE_IMPORT_MAX_PRICE = 10n ** 12n

export function purchaseTemplateFilename(today: string): string {
  return `구매 정보 가져오기 예시_${today}.csv`
}

/** 머리글을 열 위치로. 모르는 열은 `unknown` — 예시 파일의 확인용 `이름` 열은 제외한다(리뷰 R-415) */
export function readPurchaseHeader(cells: readonly string[], rows: readonly (readonly string[])[] = []): { at: Record<PurchaseImportColumn, number>; unknown: UnknownColumn[] } | { missing: PurchaseImportColumn[] } {
  // 공백을 지우고 비교한다(flows/integrity 14, 리뷰 R-374)
  const names = cells.map(headerKey)
  const at = {} as Record<PurchaseImportColumn, number>
  const missing: PurchaseImportColumn[] = []
  for (const col of PURCHASE_IMPORT_COLUMNS) {
    const i = headerIndex(names, col)
    if (i < 0) missing.push(col)
    else at[col] = i
  }
  return missing.length > 0 ? { missing } : { at, unknown: unknownColumns(cells, Object.values(at), ['이름'], rows) }
}

/**
 * 구매가 칸 — 0 이상 원 단위 정수. 화면 칸과 같은 해석(`readMoneyInput` — 세 자리 쉼표 · `₩` · "원" · `.00` 을 제외, 13-440 · 리뷰 R-401)이고
 * 해석할 수 없으면(0이 아닌 소수 · 음수 · `1,2,3` 같은 쉼표) null
 */
export function parsePurchasePrice(v: string): string | null {
  const t = readMoneyInput(v, { currency: 'KRW', whole: true })
  if (!/^\d+$/.test(t)) return null
  const n = BigInt(t)
  return n < PURCHASE_IMPORT_MAX_PRICE ? n.toString() : null
}

/** 대조할 자산 한 대 — `writable` 은 `cost` 가 관리 책임자로 판정한 그 자산의 구매 정보 쓰기 */
export type PurchaseLookAsset = {
  id: string
  version: number
  assetNo: string
  purchasePrice: string | null
  purchasedAt: string | null
  writable: boolean
}

export type JudgedPurchaseRow =
  | { rowNo: number; kind: 'ERROR'; reasons: string[] }
  | { rowNo: number; kind: 'CONTRACT'; assetId: string }
  | { rowNo: number; kind: 'UNCHANGED'; assetId: string; version: number }
  | { rowNo: number; kind: 'UPDATE'; assetId: string; version: number; set: { purchasePrice: string | null; purchasedAt: string | null } }

/**
 * 줄마다 판정(03-flows 14-2 표). `rows` 는 머리글 다음 줄부터, 행 번호는 머리글이 1행. 읽는 칸이 모두 빈 줄은 건너뛴다.
 * 형식 오류 · 파일 안 중복 · 없는 자산번호가 먼저 오류이고, 그다음 계약 연동(계약이 이긴다, 03-decisions 7-3), 그다음 변경 · 그대로다.
 * 빈칸은 그 칸을 그대로 둔다 — 지우지 않는다. 쓸 권한이 없는 자산은 없는 자산번호와 같게 다룬다.
 */
export function judgePurchaseRows(
  at: Record<PurchaseImportColumn, number>,
  rows: readonly (readonly string[])[],
  look: { assets: readonly PurchaseLookAsset[]; contractLinked: ReadonlySet<string>; today: string },
): JudgedPurchaseRow[] {
  const cell = (r: readonly string[], c: PurchaseImportColumn) => (r[at[c]] ?? '').trim()
  const lines = rows
    .map((r, i) => ({ r, rowNo: i + 2 }))
    .filter(({ r }) => PURCHASE_IMPORT_COLUMNS.some((c) => cell(r, c) !== ''))
  const seen = new Map<string, number>()
  for (const { r } of lines) {
    const no = cell(r, '자산번호')
    if (no) seen.set(no, (seen.get(no) ?? 0) + 1)
  }
  const byNo = new Map(look.assets.filter((a) => a.writable).map((a) => [a.assetNo, a]))

  return lines.map(({ r, rowNo }): JudgedPurchaseRow => {
    // 수식 오류 값은 다른 오류보다 먼저 판정하고, 있으면 그 행은 오류다(flows/integrity 14, 13-455 · 리뷰 R-423)
    const sheet = sheetErrorsOf(r, at)
    if (sheet.length > 0) return { rowNo, kind: 'ERROR', reasons: sheet }
    const no = cell(r, '자산번호')
    const priceRaw = cell(r, '구매가')
    // 날짜 형식은 다섯 종류의 가져오기가 같다(03-decisions 13-402 ⑤ · R-355) — `2027/07/02` · 0시 시각도 받아 `YYYY-MM-DD` 로
    const dayCell = cell(r, '취득일')
    const dayRaw = dayCell === '' ? '' : readImportDay(dayCell) ?? dayCell
    const reasons: string[] = []
    if (!no) reasons.push(ko.purchaseImport.blank('자산번호'))
    const price = priceRaw === '' ? null : parsePurchasePrice(priceRaw)
    if (priceRaw !== '' && price === null) reasons.push(ko.purchaseImport.price)
    const dayProblem = dayRaw === '' ? null : acquiredDayProblem(dayRaw, look.today)
    if (dayProblem) reasons.push(ko.purchaseImport[dayProblem])
    if (no && (seen.get(no) ?? 0) > 1) reasons.push(ko.purchaseImport.twice)
    const a = no ? byNo.get(no) : undefined
    if (no && !a) reasons.push(ko.purchaseImport.noAsset(no))
    if (reasons.length > 0 || !a) return { rowNo, kind: 'ERROR', reasons }
    if (look.contractLinked.has(a.id)) return { rowNo, kind: 'CONTRACT', assetId: a.id }

    const next = { purchasePrice: price ?? a.purchasePrice, purchasedAt: dayRaw === '' ? a.purchasedAt : dayRaw }
    if (next.purchasePrice === a.purchasePrice && next.purchasedAt === a.purchasedAt) {
      return { rowNo, kind: 'UNCHANGED', assetId: a.id, version: a.version }
    }
    return { rowNo, kind: 'UPDATE', assetId: a.id, version: a.version, set: next }
  })
}

/** 건수 줄 · 결과 줄 — 변경 · 그대로 · 계약 연동 · 오류(13-239) */
export function countPurchaseJudged(rows: readonly JudgedPurchaseRow[]): { updated: number; unchanged: number; contract: number; error: number } {
  const n = (k: JudgedPurchaseRow['kind']) => rows.filter((r) => r.kind === k).length
  return { updated: n('UPDATE'), unchanged: n('UNCHANGED'), contract: n('CONTRACT'), error: n('ERROR') }
}

// ── 외부 계약 보안 조항(03-flows 44 · 26 "외부자 보안 이행 점검 줄", 03-decisions 13-323 · 리뷰 R-275) ─────────────────

export const SECURITY_RESULTS = ['INCLUDED', 'GENERAL', 'NONE', 'NOT_NEEDED'] as const
export type SecurityResult = (typeof SECURITY_RESULTS)[number]
/** 목록 · 점검 표의 결과 칸 — 기록이 없으면 `UNRECORDED` */
export type SecurityStatus = SecurityResult | 'UNRECORDED'
export const SECURITY_STATUSES: readonly SecurityStatus[] = ['INCLUDED', 'GENERAL', 'NOT_NEEDED', 'NONE', 'UNRECORDED']

/** 사유 길이 상한(02-data-model `contract_security.memo`) · 협약서 크기 상한(10MB, 첨부와 같음) */
export const SECURITY_MEMO_MAX = 200
export const SECURITY_FILE_MAX_BYTES = 10 * 1024 * 1024

/** 보안 조항 대상 계약 — 월 결제 · 연 결제. 일회 구매는 아니다(44 "대상") */
export function securityTarget(cycle: string): boolean {
  return cycle !== 'ONETIME'
}

/** 유효 계약 — 대상 계약 가운데 해지 · 보관하지 않았고 뒤 계약(갱신)이 없는 계약(44 "유효 계약"). 갱신 사슬은 맨 끝 하나로 센다 */
export function securityLive(c: { cycle: string; terminatedAt: unknown; archivedAt: unknown; renewed: boolean }): boolean {
  return securityTarget(c.cycle) && !c.terminatedAt && !c.archivedAt && !c.renewed
}

/** "보안 조항 확인 필요" — 없음 · 기록 없음 · 일반 조항만(44 "필터") */
export function securityNeedsCheck(s: SecurityStatus): boolean {
  return s === 'NONE' || s === 'UNRECORDED' || s === 'GENERAL'
}

/** 저장 값 검사 — 확인일 꼴 · 미래 · 해당 없음 사유. 오류 글 열쇠를 돌려준다 */
export function securityInputError(input: { checkedOn: string; result: string; memo?: string | null }, today: string): 'day' | 'future' | 'result' | 'reason' | 'memoLong' | null {
  if (!DAY_RE.test(input.checkedOn) || !isRealDay(input.checkedOn)) return 'day'
  if (input.checkedOn > today) return 'future'
  if (!(SECURITY_RESULTS as readonly string[]).includes(input.result)) return 'result'
  const memo = input.memo?.trim() ?? ''
  if (input.result === 'NOT_NEEDED' && memo === '') return 'reason'
  if (memo.length > SECURITY_MEMO_MAX) return 'memoLong'
  return null
}

/** 확인이 1년을 넘겼는가 — 확인일 + 365일이 오늘보다 앞(26 "확인 1년 지남") */
export function securityStale(checkedOn: string, today: string): boolean {
  return daysBetween(checkedOn, today) > 365
}

export type VendorSecurityCounts = {
  contracts: number; onetime: number; included: number; general: number; notNeeded: number; none: number; unrecorded: number; stale: number
}

/**
 * 외부자 보안 이행 점검 건수(26) — `rows` 는 모든 계약. 일회 구매는 해지 · 보관 · 갱신과 관계없이 `onetime` 으로만 센다(완료 창 "일회 구매 m건 제외").
 * 유효 계약만 결과별로 나눈다. `checkedOn` 은 이어받은 값까지 포함한 가장 늦은 확인일
 */
export function countVendorSecurity(
  rows: readonly { cycle: string; terminatedAt: unknown; archivedAt: unknown; renewed: boolean; status: SecurityStatus; checkedOn: string | null }[],
  today: string,
): VendorSecurityCounts {
  const out: VendorSecurityCounts = { contracts: 0, onetime: 0, included: 0, general: 0, notNeeded: 0, none: 0, unrecorded: 0, stale: 0 }
  for (const r of rows) {
    if (!securityTarget(r.cycle)) { out.onetime += 1; continue }
    if (!securityLive(r)) continue
    out.contracts += 1
    if (r.status === 'INCLUDED') out.included += 1
    else if (r.status === 'GENERAL') out.general += 1
    else if (r.status === 'NOT_NEEDED') out.notNeeded += 1
    else if (r.status === 'NONE') out.none += 1
    else out.unrecorded += 1
    if (r.checkedOn && securityStale(r.checkedOn, today)) out.stale += 1
  }
  return out
}

/**
 * 갱신 사슬로 이어받은 최근 기록(44 "이어받기") — 자기 기록이 없으면 `previousId` 를 거슬러 가장 가까운 앞 계약의 기록.
 * 고리가 생겨도 멈추도록 지나간 계약을 기억한다
 */
export function inheritedSecurity<T>(id: string, prevOf: ReadonlyMap<string, string | null>, latest: ReadonlyMap<string, T>): { record: T; from: string } | null {
  const seen = new Set<string>()
  let cur: string | null = id
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const hit = latest.get(cur)
    if (hit) return { record: hit, from: cur }
    cur = prevOf.get(cur) ?? null
  }
  return null
}

/** "계산 제외" 펼침 목록 한 쪽의 건수(03-decisions 13-363 ③) — 고르는 칸 없이 고정 */
export const EXCLUDED_PAGE_SIZE = 50

/**
 * "계산 제외" 펼침 목록의 한 쪽(13-363). 빠진 항목이 적은 순 → 이름 순 → id 순(같은 이름이어도 쪽이 겹치지 않게). 하나만 채우면 계산에
 * 들어가는 자산이 앞에 온다(⑤). `page` 가 null 이면 펼치지 않은 것 — 줄 없이 숫자만 보낸다(②).
 */
export function excludedPageOf<T extends { id: string; name: string; missing: readonly unknown[] }>(
  rows: T[], page: number | null,
): { excludedRows: T[]; excludedRange: PageRange | null } {
  if (page === null) return { excludedRows: [], excludedRange: null }
  const range = pageRange(rows.length, EXCLUDED_PAGE_SIZE, page)
  const sorted = [...rows].sort((a, b) =>
    a.missing.length - b.missing.length || a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id))
  return { excludedRows: sorted.slice(range.skip, range.skip + EXCLUDED_PAGE_SIZE), excludedRange: range }
}

/**
 * **관리용 월간 비용의 구성**(리뷰 R-156 · R-353) — 고른 주기별 금액 · 계약 수와 플랜 단가 줄의 합. 카드의 막대가 쓴다.
 * 플랜 단가는 총액에서 뺀 나머지가 아니라 **플랜 단가 줄의 합**이다(03-decisions 13-401) — 나머지로 세면 월 환산을 덜 읽었을 때
 * 모자란 금액이 "플랜 단가" 로 보인다. 플랜 단가 줄은 주기 "월 결제" 로 센다 — 주기를 골랐는데 월 결제가 없으면 넣지 않는다
 * (`getCostSummary` 와 같은 판정). 단가 플랜에 덮인 달은 세지 않고, 일부만 덮였으면 남은 몫을 센다(13-122 · 13-128).
 * 둘의 합은 `getCostSummary` 의 관리용 월간 비용과 같다 — DB 테스트가 대조한다.
 */
export function costParts(
  accruals: readonly { contractId: string; cycle: ContractCycle; amountKrw: string; countedKrw?: string; covered?: boolean; plan?: boolean }[],
  cycles: readonly ContractCycle[],
): { byCycle: { cycle: ContractCycle; krw: bigint; n: number }[]; planKrw: bigint } {
  const ALL: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']
  const picked = (c: ContractCycle) => cycles.length === 0 || cycles.includes(c)
  const krwOf = (a: (typeof accruals)[number]) => BigInt(a.countedKrw ?? a.amountKrw)
  const byCycle = ALL.filter(picked).map((cycle) => {
    const rows = accruals.filter((a) => !a.plan && a.cycle === cycle)
    return {
      cycle,
      krw: rows.filter((a) => !a.covered).reduce((t, a) => t + krwOf(a), 0n),
      n: new Set(rows.map((a) => a.contractId)).size,
    }
  }).filter((c) => c.krw > 0n)
  const planKrw = picked('MONTHLY') ? accruals.filter((a) => a.plan).reduce((t, a) => t + BigInt(a.amountKrw), 0n) : 0n
  return { byCycle, planKrw }
}

/**
 * 취득일 판정 — 있는 날짜인지, 오늘(KST)보다 뒤가 아닌지(03-decisions 13-254 · 13-427 · 리뷰 R-384). 구매 정보 일괄 등록 · 자산 등록 ·
 * 자산 상세 구매 정보가 이 함수 하나를 쓴다. 오늘은 허용한다. 구매 계약의 시작일은 이 판정을 거치지 않는다(13-427 ③ — 미래일 수 있다)
 */
export function acquiredDayProblem(day: string, today: string): 'day' | 'future' | null {
  if (!isRealDay(day)) return 'day'
  if (day > today) return 'future'
  return null
}
