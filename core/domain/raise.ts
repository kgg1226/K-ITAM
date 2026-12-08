// 내년 예상 인상률(03-flows 13 "재무 개요와 상세" 표 "내년 예상 비용", 03-decisions 13-189, 리뷰 R-101). 순수 함수만 — 외부 라이브러리를 쓰지 않는다.
//
// 내년 예상 = 올해 금액(지금 월간 비용 × 12) × (1 + 예상 인상률). 좌석 변화 · 환율은 넣지 않는다. 인상률은 아래 순서로 처음 있는 것을 쓴다.
//   관리자 값(`software.expectedRaisePct`) → 이 소프트웨어 갱신 기록(사슬의 가장 최근 두 계약, 주기가 같을 때만 — 13-174 ⑤)
//   → 회사 평균(갱신 기록 3건 이상의 평균) → 소비자물가(`cpi_rate` 가장 최근 줄) → 없음(0%).
// 인상률은 소수 한 자리 % 다(관리자 값과 같은 자리). 안에서는 10분의 1 % 정수로 센다 — 부동소수 오차로 0.1 이 어긋나지 않게.

/** 인상률을 정한 근거 — 화면의 "인상률 근거"(관리자 값 · 이 소프트웨어 갱신 기록 · 회사 평균 · 소비자물가 · 없음) */
export type RaiseSource = 'ADMIN' | 'CHAIN' | 'COMPANY' | 'CPI' | 'NONE'

/** 회사 평균을 쓰는 데 필요한 갱신 기록 수(13-189 "갱신 기록 3건 이상") */
export const COMPANY_MIN_PAIRS = 3

/** % 를 10분의 1 % 정수로 — 소수 둘째 자리에서 0 에서 먼 쪽으로 반올림 */
function tenthsOf(pct: number): number {
  const t = Math.round(Math.abs(pct) * 10)
  return pct < 0 ? -t : t
}

/** a / b 를 0 에서 먼 쪽으로 반올림한 정수(b > 0) */
function roundDiv(a: bigint, b: bigint): bigint {
  const twice = (a * 2n) / b
  return (twice + (twice >= 0n ? 1n : -1n)) / 2n
}

/** 갱신 사슬의 계약 한 줄 — 원화 금액은 그 계약의 환율로 바꾼 값(연도별 비용과 같은 `toKrw`) */
export type ChainContract = {
  id: string
  previousId: string | null
  cycle: string
  krw: bigint
  /** YYYY-MM-DD */
  startDate: string
  /** 같은 날 시작한 계약은 먼저 만든 것이 앞 */
  createdAt: number
}

/**
 * 앞 계약 → 이 계약의 인상률(%, 소수 한 자리). **주기가 같을 때만** 견준다(13-174 ⑤ — 연도별 비용의 전년 대비와 같다). 앞 금액이 0 이하면 없다.
 */
export function pairRaise(prev: { cycle: string; krw: bigint }, cur: { cycle: string; krw: bigint }): number | null {
  if (prev.cycle !== cur.cycle || prev.krw <= 0n) return null
  return Number(roundDiv((cur.krw - prev.krw) * 1000n, prev.krw)) / 10
}

/** 가장 최근 계약 — 시작일이 늦은 것, 같으면 늦게 만든 것 */
function latestOf(list: readonly ChainContract[]): ChainContract | null {
  let best: ChainContract | null = null
  for (const c of list) {
    if (!best || c.startDate > best.startDate || (c.startDate === best.startDate && c.createdAt > best.createdAt)) best = c
  }
  return best
}

/**
 * 이 소프트웨어 갱신 기록의 인상률 — 그 소프트웨어 계약 가운데 가장 최근 계약과 그 앞 계약(`previousId`)의 인상률.
 * 가장 최근 계약에 앞 계약이 없거나(목록 밖 포함), 주기가 다르거나, 앞 금액이 0 이면 없다(다음 근거로 넘어간다).
 */
export function chainRaise(contracts: readonly ChainContract[]): number | null {
  const last = latestOf(contracts)
  if (!last?.previousId) return null
  const prev = contracts.find((c) => c.id === last.previousId)
  return prev ? pairRaise(prev, last) : null
}

/**
 * 갱신 기록 하나하나의 인상률 — 앞 계약이 목록 안에 있고 주기가 같은 계약마다 하나. 회사 평균의 재료다.
 */
export function pairRaises(contracts: readonly ChainContract[]): number[] {
  const byId = new Map(contracts.map((c) => [c.id, c]))
  const out: number[] = []
  for (const c of contracts) {
    const prev = c.previousId ? byId.get(c.previousId) : undefined
    const pct = prev ? pairRaise(prev, c) : null
    if (pct !== null) out.push(pct)
  }
  return out
}

/** 회사 평균 — 갱신 기록이 `COMPANY_MIN_PAIRS` 건 이상일 때 그 인상률의 평균(소수 한 자리, 0 에서 먼 쪽 반올림). 모자라면 없다 */
export function companyRaise(pcts: readonly number[]): number | null {
  if (pcts.length < COMPANY_MIN_PAIRS) return null
  const sum = pcts.reduce((s, p) => s + BigInt(tenthsOf(p)), 0n)
  return Number(roundDiv(sum, BigInt(pcts.length))) / 10
}

/**
 * 예상 인상률과 근거 — 관리자 값 → 이 소프트웨어 갱신 기록 → 회사 평균 → 소비자물가 순으로 처음 있는 것. 넷 다 없으면 0% 와 "없음".
 */
export function expectedRaise(v: {
  admin: number | null
  chain: number | null
  company: number | null
  cpi: number | null
}): { pct: number; source: RaiseSource } {
  if (v.admin !== null) return { pct: tenthsOf(v.admin) / 10, source: 'ADMIN' }
  if (v.chain !== null) return { pct: tenthsOf(v.chain) / 10, source: 'CHAIN' }
  if (v.company !== null) return { pct: tenthsOf(v.company) / 10, source: 'COMPANY' }
  if (v.cpi !== null) return { pct: tenthsOf(v.cpi) / 10, source: 'CPI' }
  return { pct: 0, source: 'NONE' }
}

/** 내년 예상 금액 = 올해 금액 × (1 + 인상률). 원 단위 내림(0 쪽으로) — 팀별 1인당 · 감가상각과 같은 자리 맞춤 */
export function raisedAmount(krw: bigint, pct: number): bigint {
  return (krw * BigInt(1000 + tenthsOf(pct))) / 1000n
}

/** 관리자 값의 범위(02-data-model `expectedRaisePct` — −50 ~ 100, 소수 한 자리) */
export const RAISE_MIN = -50
export const RAISE_MAX = 100

/**
 * 관리자 값 칸의 글을 읽는다 — 빈 칸은 null(자동으로 정한다), `5` · `3.1` · `-2.5` 는 그 값, 범위 밖 · 소수 둘째 자리 · 숫자가 아니면 `undefined`(틀림).
 */
export function parseRaise(text: string): number | null | undefined {
  const t = text.trim()
  if (t === '') return null
  if (!/^-?\d{1,3}(\.\d)?$/.test(t)) return undefined
  const v = Number(t)
  return v >= RAISE_MIN && v <= RAISE_MAX ? v : undefined
}
