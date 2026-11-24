// 대시보드 비용의 계산 규칙(03-flows 13 "대시보드의 비용", 05-questions U7-1 ~ U7-5, 단계 U-7). 순수 함수만 둔다 —
// Prisma · zod · next 를 import 하지 않는다. 금액은 원 단위 bigint 로 센다(부동소수점을 거치지 않는다).
import { monthOf, monthsBetween } from './rules'
import type { ContractCycle } from './dto'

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

/** 라벨의 날짜 — "26.11.01~27.10.31"(03-flows 13 "연 비용 (YY.MM.DD~YY.MM.DD 예상금액)"). */
export function windowLabel(months: readonly string[]): string {
  const short = (day: string) => `${day.slice(2, 4)}.${day.slice(5, 7)}.${day.slice(8, 10)}`
  return `${short(`${months[0]}-01`)}~${short(lastDayOf(months[months.length - 1]!))}`
}

// ── 계약의 달마다 금액 (U7-5 (가)) ─────────────────────────────

export type ContractFacts = {
  id: string
  cycle: ContractCycle
  /** 계약 금액을 원화로 바꾼 값(외화면 계약의 환율). */
  amountKrw: bigint
  startDay: string
  endDay: string
  autoRenew: boolean
  terminatedDay: string | null
  /** 저장된 월 환산(`cost_accrual`) — 나머지 · 손 보정 · 해지 0 이 들어 있다. */
  accruals: ReadonlyMap<string, bigint>
}

/**
 * 이어 붙일 때 쓰는 **기본 월액** — 나머지 · 보정 전의 값(05-questions U7-5 (가)). 월간 계약은 월 금액 그대로,
 * 연간 · 일회성은 금액 ÷ 기간 달 수(내림).
 */
export function baseMonthly(c: Pick<ContractFacts, 'cycle' | 'amountKrw' | 'startDay' | 'endDay'>): bigint {
  if (c.cycle === 'MONTHLY') return c.amountKrw
  const n = BigInt(Math.max(monthsBetween(c.startDay, c.endDay).length, 1))
  return c.amountKrw / n
}

/**
 * 그 달에 셀 금액(03-flows 13, 05-questions U7-5 (가)).
 * - 저장된 월 환산이 있으면 그 값(보정 · 해지 0 포함).
 * - 해지한 계약은 그 밖의 달에 0 — 이어 붙이지 않는다.
 * - **자동 갱신이고 기간이 끝난 뒤의 달**이면 기본 월액을 이어 붙인다. 갱신일이 이미 지난 자동 갱신 계약도 이번 달부터
 *   이어 붙는다 — 그래야 월 환산 · 지난달 대비 · 1석 비용이 0 으로 떨어지지 않는다.
 */
export function monthlyAt(c: ContractFacts, period: string): bigint {
  const saved = c.accruals.get(period)
  if (saved !== undefined) return saved
  if (c.terminatedDay) return 0n
  if (c.autoRenew && period > monthOf(c.endDay)) return baseMonthly(c)
  return 0n
}

// ── 여러 대상을 덮는 계약 (U7-3 (가)) ─────────────────────────────

/** 금액을 대상 수로 똑같이 나눈다. 원 단위 내림, 나머지는 **첫 대상**에(05-questions U7-3 (가)). */
export function splitAcrossTargets<T>(amount: bigint, targets: readonly T[]): { target: T; amount: bigint }[] {
  if (targets.length === 0) return []
  const n = BigInt(targets.length)
  const each = amount / n
  const rest = amount - each * n
  return targets.map((target, i) => ({ target, amount: i === 0 ? each + rest : each }))
}

// ── 소프트웨어 — 좌석으로 나누기 (03-flows 13, 05-questions U7-2 (가)) ─────────────────

export type PlanFacts = { id: string; seatTotal: number | null }
/** 좌석을 쓰는 계정 하나(`consumesSeat`, 해제하지 않은 것). 공용 계정은 사람이 없다. */
export type SeatFacts = { planId: string | null; personId: string | null; shared: boolean }
/** 그 소프트웨어를 가리키는 계약 몫 하나(대상으로 나눈 뒤, 이번 달). `planId` 가 비면 소프트웨어 전체 계약이다. */
export type SoftwareShare = { planId: string | null; amount: bigint }

export type Allocation = {
  total: bigint
  /** 사람 몫 — personId → 금액 */
  byPerson: Map<string, bigint>
  /** 빈 좌석의 비용(미사용 좌석) */
  unused: bigint
  unusedSeats: number
  /** 사람에게 나누지 않는 몫 — 상한 없는 플랜 · 공용 계정 · 분모 0 · 내림 나머지 */
  common: bigint
  /** 상한 있는 플랜의 좌석 합 · 쓰는 좌석 · 넘긴 좌석(화면의 "좌석 42 / 45 · 1석 넘침") */
  seatCap: number
  seatUsed: number
  seatOver: number
  /** 상한 있는 플랜이 하나도 없다(사용량 기준 · 전사 계약) */
  usageBased: boolean
}

/**
 * 한 소프트웨어의 이번 달 금액을 좌석으로 나눈다(05-questions U7-2 (가)).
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
  let whole = 0n
  let common = 0n
  for (const s of shares) {
    if (s.planId && known.has(s.planId)) {
      pool.set(s.planId, (pool.get(s.planId) ?? 0n) + s.amount)
      contracted.add(s.planId)
    } else if (s.planId) {
      common += s.amount // 없는 플랜을 가리킨다 — 나눌 좌석이 없다
    } else {
      whole += s.amount
    }
  }

  const used = (planId: string) => seats.filter((x) => x.planId === planId).length
  const capped = plans.filter((p) => p.seatTotal !== null)
  const denom = new Map(capped.map((p) => [p.id, Math.max(p.seatTotal!, used(p.id))]))

  // 1 · 전체 계약을 플랜 계약이 없는 상한 있는 플랜에 좌석 비율로
  const receivers = capped.filter((p) => !contracted.has(p.id))
  const weight = receivers.reduce((s, p) => s + BigInt(denom.get(p.id)!), 0n)
  if (whole > 0n) {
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
  }

  // 2 · 플랜마다 1석 비용
  const byPerson = new Map<string, bigint>()
  let unused = 0n
  let unusedSeats = 0
  for (const p of plans) {
    const money = pool.get(p.id) ?? 0n
    const d = denom.get(p.id)
    if (d === undefined) { common += money; continue } // 상한 없는 플랜
    if (d === 0) { common += money; continue }
    const perSeat = money / BigInt(d)
    let spent = 0n
    for (const s of seats.filter((x) => x.planId === p.id)) {
      spent += perSeat
      if (s.personId && !s.shared) byPerson.set(s.personId, (byPerson.get(s.personId) ?? 0n) + perSeat)
      else common += perSeat // 공용 계정 · 사람 없는 좌석은 팀 · 직무가 없다
    }
    const empty = d - used(p.id)
    unusedSeats += empty
    unused += perSeat * BigInt(empty)
    common += money - spent - perSeat * BigInt(empty)
  }

  const seatCap = capped.reduce((s, p) => s + p.seatTotal!, 0)
  const seatUsed = capped.reduce((s, p) => s + used(p.id), 0)
  const seatOver = capped.reduce((s, p) => s + Math.max(used(p.id) - p.seatTotal!, 0), 0)
  return { total, byPerson, unused, unusedSeats, common, seatCap, seatUsed, seatOver, usageBased: capped.length === 0 }
}

// ── 하드웨어 — 구매가 (02-data-model "contract", 03-decisions 7-3, 05-questions U7-5) ─────────────────

export type HwAssetFacts = {
  id: string
  holderId: string | null
  classId: string | null
  eolUntil: string | null
  purchasePrice: bigint | null
}

/** 일회성 계약 하나 — 원화 금액과 대상 순서(자산 · 소프트웨어가 섞일 수 있다). */
export type OneTimeFacts = { amountKrw: bigint; targets: readonly { assetId: string | null }[] }

export type PurchaseSource = 'CONTRACT' | 'MANUAL'
export type Purchase = { amount: bigint; source: PurchaseSource }

/**
 * 한 대의 구매가. 연동한 일회성 계약을 **대상 수로 똑같이 나눈 값**(나머지는 첫 대상), 없으면 개별 입력(`asset.purchasePrice`).
 * 둘 다 있으면 계약이 이긴다(03-decisions 7-3). 어느 값을 썼는지(`source`)를 함께 돌려준다.
 */
export function purchaseOf(assets: readonly HwAssetFacts[], oneTimes: readonly OneTimeFacts[]): Map<string, Purchase> {
  const fromContract = new Map<string, bigint>()
  for (const c of oneTimes) {
    for (const { target, amount } of splitAcrossTargets(c.amountKrw, c.targets)) {
      if (target.assetId) fromContract.set(target.assetId, (fromContract.get(target.assetId) ?? 0n) + amount)
    }
  }
  const out = new Map<string, Purchase>()
  for (const a of assets) {
    const c = fromContract.get(a.id)
    if (c !== undefined) out.set(a.id, { amount: c, source: 'CONTRACT' })
    else if (a.purchasePrice !== null) out.set(a.id, { amount: a.purchasePrice, source: 'MANUAL' })
  }
  return out
}

export type HardwareSummary = {
  heldCount: number
  heldPrice: bigint
  /** 구매가를 모르는 대수 — 임대 · 유지보수 계약의 대상은 세지 않는다(U7-5 (가)) */
  noPriceCount: number
  replacementCount: number
  replacementPrice: bigint
  /** 교체 예정 가운데 내용연수가 이미 지난 대수(U7-5 (가) — 가장 급한 자산이 빠지지 않게) */
  replacementOverdue: number
}

/**
 * 보유 자산 구매가 · 교체 예정(03-flows 13 "하드웨어 비용"). `held` 는 폐기하지 않은 자산이다 — 분실 자산도 폐기 전까지 센다.
 * 교체 예정은 내용연수가 **기간 끝 이전**인 자산(이미 지난 것 포함, `replacementOverdue` 로 따로 센다).
 */
export function summarizeHardware(
  held: readonly HwAssetFacts[],
  prices: ReadonlyMap<string, Purchase>,
  leased: ReadonlySet<string>,
  window: readonly string[],
): HardwareSummary {
  const start = `${window[0]}-01`
  const end = lastDayOf(window[window.length - 1]!)
  let heldPrice = 0n
  let noPriceCount = 0
  let replacementCount = 0
  let replacementPrice = 0n
  let replacementOverdue = 0
  for (const a of held) {
    const p = prices.get(a.id)
    if (p) heldPrice += p.amount
    else if (!leased.has(a.id)) noPriceCount += 1
    if (a.eolUntil && a.eolUntil <= end) {
      replacementCount += 1
      replacementPrice += p?.amount ?? 0n
      if (a.eolUntil < start) replacementOverdue += 1
    }
  }
  return { heldCount: held.length, heldPrice, noPriceCount, replacementCount, replacementPrice, replacementOverdue }
}

// ── 나눠 보기 ─────────────────────────────────────────

/** 같은 열쇠끼리 금액과 개수를 더한다. 금액이 큰 순, 같으면 이름 순. */
export function groupSum<K extends string>(
  rows: readonly { key: K; label: string; amount: bigint; count?: number }[],
): { key: K; label: string; amount: bigint; count: number }[] {
  const m = new Map<K, { key: K; label: string; amount: bigint; count: number }>()
  for (const r of rows) {
    const cur = m.get(r.key) ?? { key: r.key, label: r.label, amount: 0n, count: 0 }
    cur.amount += r.amount
    cur.count += r.count ?? 1
    m.set(r.key, cur)
  }
  return [...m.values()].sort((a, b) => (a.amount === b.amount ? a.label.localeCompare(b.label, 'ko') : a.amount > b.amount ? -1 : 1))
}

/** 비율(%) — 소수 첫째 자리. 합계가 0 이면 0. */
export function percentOf(part: bigint, total: bigint): number {
  if (total === 0n) return 0
  return Number((part * 1000n) / total) / 10
}
