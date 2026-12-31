// endoflife.date v1 응답을 읽는 순수 부분. **DB 를 import 하지 않는다** —
// 섞어 두면 파싱 하나를 보려고 DB 를 띄워야 한다(4-E 에서 환율 파싱이 그랬다).

/**
 * 확인한 스키마 버전은 `1.2.1` (2026-11-06). **major 만 고정한다.**
 * minor·patch 는 칸이 늘어나는 변화라 읽는 쪽이 깨지지 않지만, major 가 바뀌면
 * 구조가 달라져 조용히 빈 값을 저장하게 된다.
 */
export const SCHEMA_MAJOR = 1

/**
 * 릴리스 이름에 붙는 에디션 접미사. **긴 것부터 검사한다** —
 * `11-24h2-e-lts` 를 `e` 로 먼저 보면 `e-lts` 를 못 뗀다.
 *
 * Windows 릴리스 49건에서 확인한 전부다(2026-11-06). macOS·Ubuntu 는 접미사가 없다.
 */
export const EDITION_SUFFIXES = ['iot-lts', 'e-lts', 'iot', 'e', 'w'] as const

/** `11-24h2-e` → release `11-24h2` · edition `e`. 접미사가 없으면 edition 은 빈 값. */
export function splitEdition(name: string): { release: string; edition: string } {
  const n = name.trim()
  for (const suf of EDITION_SUFFIXES) {
    if (n.endsWith(`-${suf}`)) {
      return { release: n.slice(0, -(suf.length + 1)), edition: suf }
    }
  }
  return { release: n, edition: '' }
}

export type ParsedRelease = {
  release: string
  edition: string
  label: string
  /** 'YYYY-MM-DD'. 보안 지원 종료일. **null 은 아직 발표되지 않은 것**(지원 중) */
  eolDate: string | null
}

/** 응답에서 우리가 보는 부분만. 나머지 칸은 읽지 않는다. */
type Payload = {
  schema_version?: unknown
  result?: {
    links?: { releasePolicy?: unknown } | null
    releases?: unknown
  } | null
}

export class SchemaChanged extends Error {}

/**
 * `schema_version` 을 확인한다. major 가 다르면 던진다 —
 * 구조가 바뀐 채로 긁으면 **조용히 0건 성공으로 끝난다**(05-operations).
 */
export function assertSchema(version: unknown): void {
  if (typeof version !== 'string' || !/^\d+\./.test(version)) {
    throw new SchemaChanged(`schema_version 을 읽을 수 없습니다: ${String(version)}`)
  }
  const major = Number(version.split('.')[0])
  if (major !== SCHEMA_MAJOR) {
    throw new SchemaChanged(
      `endoflife.date 스키마 버전이 변경되었습니다(${version}). 수집 코드를 맞춘 뒤 다시 켭니다.`,
    )
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * 저장할 행만 골라낸다.
 *
 * **`eolFrom` 이 null 인 릴리스는 종료일 null 로 남긴다**(13-417 ④ · 리뷰 R-373). 종료일이 아직 발표되지 않은 것이며
 * (macOS 26·27 등) 지원 중이다. 버리면 수집하지 못한 릴리스와 구분할 수 없어 최신 OS 자산이
 * "판정하지 못했습니다" 건수에 들어간다. 날짜 모양이 아닌 값(boolean · 다른 글자)은 읽을 수 없는 행이라 버린다.
 *
 * `eoasFrom`(일반 지원)·`eoesFrom`(ESU)는 읽지 않는다. 판정은 보안 지원 종료
 * 한 지점으로만 한다(03-flows 7).
 */
export function pickReleases(payload: unknown): ParsedRelease[] {
  const p = payload as Payload
  assertSchema(p?.schema_version)

  const rows = p?.result?.releases
  if (!Array.isArray(rows)) throw new SchemaChanged('result.releases 가 배열이 아닙니다')

  const out: ParsedRelease[] = []
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const row = r as Record<string, unknown>
    const name = typeof row.name === 'string' ? row.name : ''
    const eolFrom = row.eolFrom
    if (!name || !(eolFrom === null || (typeof eolFrom === 'string' && DAY.test(eolFrom)))) continue
    const { release, edition } = splitEdition(name)
    out.push({
      release,
      edition,
      label: typeof row.label === 'string' && row.label ? row.label : name,
      eolDate: eolFrom as string | null,
    })
  }
  return out
}

/** `result.links.releasePolicy`. 교체 판정을 벤더 문서로 확인할 때 누른다. */
export function pickPolicyLink(payload: unknown): string | null {
  const v = (payload as Payload)?.result?.links?.releasePolicy
  return typeof v === 'string' && /^https:\/\//.test(v) ? v : null
}
