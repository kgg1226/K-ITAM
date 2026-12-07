// 하드웨어 감가상각 — 정액법 · 잔존가 0(03-flows 13 "하드웨어 감가상각" 1 ~ 7, 03-decisions 13-187, 리뷰 R-99).
// 순수 함수만 둔다(절대 규칙 5 — 외부 라이브러리 없음). 금액은 원 단위 정수(bigint), 달은 'YYYY-MM', 날짜는 'YYYY-MM-DD'.
// 관리용 추정치다 — 회계 장부의 감가상각(잔존가 설정 · 세법 내용연수)과 다를 수 있다(화면에 적는다).

/** 'YYYY-MM' 를 한 줄 정수로 — 달 사이 거리를 셀 때만 쓴다. */
function monthIndex(period: string): number {
  return Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1
}

/**
 * 분류의 내용연수(년) — 상위에서 물려받고 하위가 이긴다(02-data-model `classification.usefulLifeYears`, 속성 상속과 같은 방향).
 * `chain` 은 대 → 중 → 소 차례의 각 분류 값(없으면 null). 어디에도 없으면 null.
 */
export function inheritedLifeYears(chain: readonly (number | null)[]): number | null {
  for (let i = chain.length - 1; i >= 0; i--) {
    const v = chain[i]
    if (v !== null && v !== undefined) return v
  }
  return null
}

/**
 * 자산 등록 때 미리 채우는 "내용연수 만료" — 취득일 + 연수(같은 달 같은 날, 2월 29일이 없는 해는 2월 28일).
 * 연수가 없으면 null(채우지 않는다).
 */
export function lifeEndOf(acquiredOn: string, years: number | null): string | null {
  if (years === null || !/^\d{4}-\d{2}-\d{2}$/.test(acquiredOn)) return null
  const y = Number(acquiredOn.slice(0, 4)) + years
  const md = acquiredOn.slice(5)
  if (md === '02-29') {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    return `${y}-02-${leap ? '29' : '28'}`
  }
  return `${y}-${md}`
}

/**
 * 내용연수 개월 수(03-flows 13 "하드웨어 감가상각" 3). 자산의 `eolUntil` 이 있으면 취득일 ~ `eolUntil` 의 달 수(날이 취득일의 날보다
 * 앞이면 한 달 덜 — 다 채운 달만), 없으면 분류 연수 × 12. 셋째 칸까지 없거나 0 이하면 null — "셈에서 빠짐".
 */
export function lifeMonths(acquiredOn: string, eolUntil: string | null, classYears: number | null): number | null {
  if (eolUntil) {
    let n = monthIndex(eolUntil.slice(0, 7)) - monthIndex(acquiredOn.slice(0, 7))
    if (Number(eolUntil.slice(8, 10)) < Number(acquiredOn.slice(8, 10))) n -= 1
    return n > 0 ? n : null
  }
  if (classYears === null || classYears <= 0) return null
  return classYears * 12
}

/** 감가상각 한 대의 재료. `endedOn` — 폐기 · 분실 확정 가운데 먼저 온 날(없으면 null). */
export type DepreciationAsset = {
  /** 취득가(원) */
  cost: bigint
  /** 취득일 'YYYY-MM-DD' — 취득한 달부터 센다(그달 1일 취득과 말일 취득을 가르지 않는다) */
  acquiredOn: string
  /** 내용연수 개월 수(`lifeMonths`) */
  months: number
  endedOn: string | null
}

/** 취득 달부터 `period` 까지 몇 번째 달인가(0 부터). 취득 전이면 음수. */
function nth(a: DepreciationAsset, period: string): number {
  return monthIndex(period) - monthIndex(a.acquiredOn.slice(0, 7))
}

/** n 번째 달(0 부터)의 감가액 — 원 단위 내림, 마지막 달에 나머지(4). 기간 밖이면 0. */
function slice(a: DepreciationAsset, n: number): bigint {
  if (n < 0 || n >= a.months) return 0n
  const each = a.cost / BigInt(a.months)
  return n === a.months - 1 ? a.cost - each * BigInt(a.months - 1) : each
}

/** `period` 까지(그달 포함) 감가액 합 — 처분과 상관없이 셈만(내부용). */
function depreciatedThrough(a: DepreciationAsset, period: string): bigint {
  const n = Math.min(nth(a, period), a.months - 1)
  if (n < 0) return 0n
  const each = a.cost / BigInt(a.months)
  return n === a.months - 1 ? a.cost : each * BigInt(n + 1)
}

/** 폐기 · 분실 확정한 달부터 합계에서 빠진다(6). */
function gone(a: DepreciationAsset, period: string): boolean {
  return a.endedOn !== null && a.endedOn.slice(0, 7) <= period
}

/** 그달 감가액(전체 월 비용의 하드웨어 몫). 내용연수 밖 · 처분한 달부터는 0. */
export function monthlyDepreciation(a: DepreciationAsset, period: string): bigint {
  if (gone(a, period)) return 0n
  return slice(a, nth(a, period))
}

/**
 * 그달 말의 감가액(누계) · 잔존가(5). 취득가 = 감가액 + 잔존가. 처분한 달부터는 `null` — 합계에 넣지 않는다.
 * 취득 전 달이면 감가액 0 · 잔존가 = 취득가(아직 없는 자산이지만 셈은 이렇게 둔다 — 부르는 쪽이 고른다).
 */
export function residualAt(a: DepreciationAsset, period: string): { accumulatedDepreciation: bigint; residualValue: bigint } | null {
  if (gone(a, period)) return null
  const accumulatedDepreciation = depreciatedThrough(a, period)
  return { accumulatedDepreciation, residualValue: a.cost - accumulatedDepreciation }
}

/**
 * 처분 손실(6) — 폐기 · 분실 확정한 달에 그때의 잔존가를 한 번. 그달의 감가액은 세지 않으므로 앞 달까지의 누계를 뺀다.
 * 처분하지 않았거나 이미 다 상각했으면 null. 취득한 달보다 먼저 처분했으면 취득가 그대로.
 */
export function disposalLoss(a: DepreciationAsset): { period: string; krw: bigint } | null {
  if (a.endedOn === null) return null
  const period = a.endedOn.slice(0, 7)
  const before = nth(a, period) - 1
  const done = before < 0 ? 0n : depreciatedThrough(a, `${addMonthText(a.acquiredOn.slice(0, 7), before)}`)
  const krw = a.cost - done
  return krw > 0n ? { period, krw } : null
}

/** 'YYYY-MM' + n 달 — 이 파일 안에서만 쓴다. */
function addMonthText(period: string, n: number): string {
  const i = monthIndex(period) + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

/**
 * 폐기 · 분실 확정 가운데 먼저 온 날(6 — "둘 중 먼저"). 둘 다 없으면 null.
 */
export function endedOnOf(disposedOn: string | null, lostOn: string | null): string | null {
  if (disposedOn && lostOn) return disposedOn < lostOn ? disposedOn : lostOn
  return disposedOn ?? lostOn
}
