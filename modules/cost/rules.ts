// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
// 월 환산을 나누는 규칙이 여기 있다 — DB 없이 돌려 확인할 수 있어야 한다.
import { DAY_RE } from '@/core/domain/day'
import type { ContractCycle, PlanRenewalDto } from './dto'

/** 'YYYY-MM-DD' → 'YYYY-MM' */
export function monthOf(day: string): string {
  return day.slice(0, 7)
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

