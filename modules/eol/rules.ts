// 보안 지원 종료 판정. **순수 함수다** — DB·외부 라이브러리를 모른다.
// 판정 흐름의 정본은 docs/design/03-flows.md 의 7 이다.

import { isOsEdition, splitMaxOs } from '@/core/domain/os-name'

/** `NONE` 조치 없음 · `UPGRADE` OS 업그레이드 · `REPLACE` 기기 교체 · `HOLD` 판정 보류 */
export type Verdict = 'NONE' | 'UPGRADE' | 'REPLACE' | 'HOLD'

export type EolFact = {
  /** 'YYYY-MM-DD'. 그 OS 의 보안 지원 종료일. **null 은 미수집**이다. */
  eolDate: string | null
  /** 이 하드웨어가 올라갈 수 있는 가장 높은 OS. **null 은 미등록**이다. */
  maxOsEolDate: string | null
  /** `hw_support` 에 그 모델이 있는지. 없으면 판정을 보류한다. */
  modelKnown: boolean
  /**
   * PC 관리 프로그램의 기기 값(13-366 ② · 리뷰 R-302). `capable` · `notCapable` 만 판정에 쓰고 모델 값보다 앞선다.
   * 그 밖(`unknown` · `upgraded` · 없음 · macOS)은 모델 값으로 판정한다. 없으면 예전 판정 그대로
   */
  device?: string | null
}

/** 판정의 출처 — `DEVICE` 기기 값 · `MODEL` 모델 값(`hw_support`). 보류 · 조치 없음은 null */
export type VerdictSource = 'DEVICE' | 'MODEL' | null

/** 기기 값으로 판정하는가 */
export const deviceDecides = (device: string | null | undefined): device is 'capable' | 'notCapable' =>
  device === 'capable' || device === 'notCapable'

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
  // 기기 값이 앞선다 — 같은 모델 안의 메모리 · 보안 칩 차이는 기기 값만 반영한다(13-366 ②)
  if (fact.device === 'capable') return 'UPGRADE'
  if (fact.device === 'notCapable') return 'REPLACE'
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
 * `hw_support.maxOs` 는 `windows 11-24h2` 처럼 제품과 릴리스를 함께 적는다. `windows 11 23h2` · `Windows 11 23H2` 도
 * 같은 값으로 읽는다(flows/eol "입력한 표기의 대조" — 해석하지 못하면 교체 대상이 업그레이드로 표시된다, 리뷰 R-372).
 * 에디션은 적지 않는다 — 올릴 수 있는 한계는 하드웨어의 성질이고 에디션과 무관하다.
 */
export function parseMaxOs(raw: string | null): { product: string; release: string } | null {
  return splitMaxOs(raw)
}

/**
 * 그 자산의 OS 에 맞는 종료일을 고른다(flows/eol "에디션을 모를 때"). `edition` 은 `normalizeOs` 로 통일한 값이다.
 *
 * - 그 릴리스에 에디션 구분이 없다(`10-22h2`) → 그 릴리스의 종료일. 적은 에디션은 무시한다.
 * - 적은 에디션이 그 릴리스에 있다 → 그 종료일.
 * - 에디션이 비었거나 무엇인지 알 수 없다(수집한 값이 아님) → **그 릴리스의 가장 이른 종료일**, "에디션 미확인".
 *   늦게 경고하는 쪽이 위험하다 — 먼저 끝나는 쪽으로 잡으면 실제보다 일찍 뜨고, 담당자가 에디션을 적어 넣으면 정확해진다.
 * - 에디션을 알지만 그 릴리스에 없다(LTSC 등) → null(조치 없음, 요약 건수).
 * - 고른 행의 종료일이 null 이면 종료일 미발표(지원 중) — 조치 없음이고 요약 건수에도 들지 않는다(리뷰 R-373).
 */
export function pickEol(
  rows: { edition: string; eolDate: string | null; label: string; policyLink: string | null }[],
  edition: string,
): { eolDate: string | null; label: string; policyLink: string | null; guessed: boolean } | null {
  if (rows.length === 0) return null
  if (rows.every((r) => r.edition === '')) return { ...rows[0]!, guessed: false }
  if (isOsEdition(edition)) {
    const hit = rows.find((r) => r.edition === edition)
    return hit ? { ...hit, guessed: false } : null
  }
  // 미발표(null)는 발표된 어느 날보다 늦은 것으로 본다 — 가장 이른 것을 고를 때 발표된 날이 앞선다(리뷰 R-373)
  const earliest = rows.reduce((a, b) => (b.eolDate !== null && (a.eolDate === null || b.eolDate < a.eolDate) ? b : a))
  return { ...earliest, guessed: rows.length > 1 }
}

/** 업그레이드 불가 이유(06-glossary 화면 표기 단어집, 13-366 ③). 이 순서로 적는다 */
export const UPGRADE_REASONS = ['RAM', 'STORAGE', 'PROCESSOR', 'TPM', 'SECURE_BOOT', 'OS'] as const
export type UpgradeReason = (typeof UPGRADE_REASONS)[number]

/** 불가 항목(Intune 칸 이름) → 이유. 프로세서 네 항목은 하나로 합친다 */
const CHECK_REASON: Readonly<Record<string, UpgradeReason>> = {
  ramCheckFailed: 'RAM',
  storageCheckFailed: 'STORAGE',
  processorCoreCountCheckFailed: 'PROCESSOR',
  processorSpeedCheckFailed: 'PROCESSOR',
  processorFamilyCheckFailed: 'PROCESSOR',
  processor64BitCheckFailed: 'PROCESSOR',
  tpmCheckFailed: 'TPM',
  secureBootCheckFailed: 'SECURE_BOOT',
  osCheckFailed: 'OS',
}

/** 불가 항목 → 이유 목록(겹치지 않게, 정한 순서). 모르는 칸은 버린다 */
export function upgradeReasons(failed: readonly string[]): UpgradeReason[] {
  const got = new Set(failed.map((k) => CHECK_REASON[k]).filter((r): r is UpgradeReason => r !== undefined))
  return UPGRADE_REASONS.filter((r) => got.has(r))
}

/**
 * 판정 칸 둘째 줄 — " · " 로 잇고 둘을 넘으면 앞 둘 뒤 "외 n"(13-366 ③). 전체는 `full`(title).
 * 말은 부르는 쪽이 준다(화면 라벨은 모듈 locale)
 */
export function reasonLine(labels: readonly string[], more: (n: number) => string): { line: string; full: string } | null {
  if (labels.length === 0) return null
  const full = labels.join(' · ')
  return { line: labels.length > 2 ? `${labels.slice(0, 2).join(' · ')} ${more(labels.length - 2)}` : full, full }
}
