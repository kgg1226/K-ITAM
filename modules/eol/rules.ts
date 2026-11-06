// 보안 지원 종료 판정. **순수 함수다** — DB·외부 라이브러리를 모른다.
// 판정 흐름의 정본은 docs/design/03-flows.md 의 7 이다.

/** `NONE` 조치 없음 · `UPGRADE` OS 업그레이드 · `REPLACE` 기기 교체 · `HOLD` 판정 보류 */
export type Verdict = 'NONE' | 'UPGRADE' | 'REPLACE' | 'HOLD'

export type EolFact = {
  /** 'YYYY-MM-DD'. 그 OS 의 보안 지원 종료일. **null 은 미수집**이다. */
  eolDate: string | null
  /** 이 하드웨어가 올라갈 수 있는 가장 높은 OS. **null 은 미등록**이다. */
  maxOsEolDate: string | null
  /** `hw_support` 에 그 모델이 있는지. 없으면 판정을 보류한다. */
  modelKnown: boolean
}

/**
 * ```
 * 설치된 OS 가 지원 종료인가?
 * ├ 아니오 → 조치 없음
 * └ 예 → 모델이 hw_support 에 있는가?
 *         ├ 아니오 → 판정 보류
 *         └ 예 → 상위 OS 가 아직 지원 중인가?
 *                 ├ 예   → OS 업그레이드 필요
 *                 └ 아니오 → 기기 교체
 * ```
 *
 * **보류 갈래는 설계가 적지 않았다.** `hw_support` 는 수동 등록이라 비어 있는 것이
 * 정상 초기 상태다. 없을 때 교체로 떨어뜨리면 **등록을 안 했다는 이유로 예산이
 * 잡힌다**(step-5.md 5-B).
 *
 * 종료일이 오늘이면 **종료된 것으로 본다.** 그날부터 패치가 오지 않는다.
 */
export function decide(fact: EolFact, today: string): Verdict {
  if (!fact.eolDate) return 'NONE'          // 미수집 — 알 수 없는 것을 종료로 보지 않는다
  if (fact.eolDate > today) return 'NONE'   // 아직 지원 중
  if (!fact.modelKnown) return 'HOLD'
  // 상위 OS 의 종료일을 모르면(그 릴리스가 미수집) 올릴 수 있다고 본다 —
  // 수집이 안 됐다는 이유로 교체 예산을 잡지 않는다.
  if (!fact.maxOsEolDate) return 'UPGRADE'
  return fact.maxOsEolDate > today ? 'UPGRADE' : 'REPLACE'
}

/** 판정이 교체·업그레이드인 것만 목록에 올린다. 보류도 올린다 — 등록을 유도해야 한다. */
export function needsAction(v: Verdict): boolean {
  return v !== 'NONE'
}

/**
 * `hw_support.maxOs` 는 `windows 11-24h2` 처럼 제품과 릴리스를 함께 적는다.
 * 에디션은 적지 않는다 — 올릴 수 있는 한계는 하드웨어의 성질이고 에디션과 무관하다.
 */
export function parseMaxOs(raw: string | null): { product: string; release: string } | null {
  if (!raw) return null
  const m = /^\s*(\S+)\s+(\S+)\s*$/.exec(raw)
  return m ? { product: m[1]!.toLowerCase(), release: m[2]! } : null
}

/**
 * 그 자산의 OS 에 맞는 종료일을 고른다.
 *
 * **에디션이 비어 있으면 그 릴리스의 가장 이른 종료일을 쓴다**(03-flows 7).
 * 늦게 경고하는 쪽이 위험하다 — 먼저 끝나는 쪽으로 잡으면 실제보다 일찍 뜨고,
 * 담당자가 에디션을 적어 넣으면 정확해진다.
 */
export function pickEol(
  rows: { edition: string; eolDate: string; label: string; policyLink: string | null }[],
  edition: string,
): { eolDate: string; label: string; policyLink: string | null; guessed: boolean } | null {
  if (rows.length === 0) return null
  if (edition) {
    const hit = rows.find((r) => r.edition === edition)
    return hit ? { ...hit, guessed: false } : null
  }
  const earliest = rows.reduce((a, b) => (a.eolDate <= b.eolDate ? a : b))
  return { ...earliest, guessed: rows.length > 1 }
}
