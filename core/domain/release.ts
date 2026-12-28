// 버전 비교 · 공개 버전 목록 판정(03-decisions 13-315 · 리뷰 R-267, 05-operations "버전 내기와 업데이트 확인").
// 외부 라이브러리 없이 — 받은 JSON 을 믿지 않고 꼴만 보고 거른다.

import { INTEGRATION_FAIL_WARN_DAYS } from './integration'

/** 정식 버전 `주.부.수`(앞 `v` 없음). 의견함 묶음 `고침 vX.Y.Z` 와 같은 꼴 */
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/

export const isVersion = (v: unknown): v is string => typeof v === 'string' && VERSION.test(v)

/** 버전 둘의 크기 — 음수면 a 가 낮다. 꼴이 틀리면 null(13-131 ⑤ — 의견함과 같은 함수) */
export function compareVersions(a: string, b: string): number | null {
  if (!isVersion(a) || !isVersion(b)) return null
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

/** 릴리스 본문 첫머리의 보안 수정 표시(05-operations "버전 내기") */
export const SECURITY_MARK = '<!-- k-itam:security -->'
/** 남기는 버전 수 */
export const RELEASES_MAX = 30
/** 보안 수정 버전을 이 날수 넘게 적용하지 않으면 오늘 할 일 원(13-315 ③) */
export const SECURITY_GRACE_DAYS = 7
/** 확인 실패가 이 날수를 넘으면 주황(외부 연동 줄과 같다) */
export const RELEASE_FAIL_WARN_DAYS = INTEGRATION_FAIL_WARN_DAYS

export type ReleaseItem = { version: string; publishedAt: string; security: boolean }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * GitHub 릴리스 목록 응답 → 정식 버전만(초안 · 미리보기 · 꼴이 틀린 태그는 뺌), 새 버전이 앞, 최대 30개.
 * 배열이 아니면 null(응답 꼴이 틀림 — 확인 실패로 센다). 본문은 보안 표시만 보고 담지 않는다.
 */
export function parseReleases(json: unknown): ReleaseItem[] | null {
  if (!Array.isArray(json)) return null
  const out: ReleaseItem[] = []
  for (const r of json) {
    if (!isObj(r) || r.draft === true || r.prerelease === true) continue
    const tag = typeof r.tag_name === 'string' ? r.tag_name : ''
    const version = tag.startsWith('v') ? tag.slice(1) : ''
    const at = typeof r.published_at === 'string' ? new Date(r.published_at) : null
    if (!isVersion(version) || !at || Number.isNaN(at.getTime())) continue
    if (out.some((o) => o.version === version)) continue
    const body = typeof r.body === 'string' ? r.body : ''
    out.push({ version, publishedAt: at.toISOString(), security: body.trimStart().startsWith(SECURITY_MARK) })
  }
  out.sort((a, b) => compareVersions(b.version, a.version)!)
  return out.slice(0, RELEASES_MAX)
}

/** 저장해 둔 목록(JSON 칸)을 다시 읽는다 — 꼴이 틀린 항목은 버린다 */
export function storedReleases(json: unknown): ReleaseItem[] {
  if (!Array.isArray(json)) return []
  return json.filter((r): r is ReleaseItem =>
    isObj(r) && isVersion(r.version) && typeof r.publishedAt === 'string' && typeof r.security === 'boolean')
}

export type ReleaseVerdict = {
  /** 공개 목록의 가장 높은 버전 — 목록이 비면 null */
  latest: ReleaseItem | null
  /** 설치 버전보다 높으면 latest 와 같다. 아니면 null */
  newer: ReleaseItem | null
  /** 설치 버전보다 높은 보안 수정 버전 중 공개된 지 7일이 넘은 가장 오래된 것과 그 날수 */
  securityLate: { version: string; days: number } | null
}

/**
 * 설치 버전과 공개 목록을 맞댄다. `now` 기준 날수는 24시간 단위(공개 시각부터). 설치 버전의 꼴이 틀리면 비교하지 않는다.
 */
export function judgeReleases(installed: string, releases: readonly ReleaseItem[], now: Date): ReleaseVerdict {
  const latest = releases.reduce<ReleaseItem | null>((a, r) => (!a || compareVersions(r.version, a.version)! > 0 ? r : a), null)
  if (!isVersion(installed)) return { latest, newer: null, securityLate: null }
  const newer = latest && compareVersions(latest.version, installed)! > 0 ? latest : null
  const days = (r: ReleaseItem) => Math.floor((now.getTime() - new Date(r.publishedAt).getTime()) / 86_400_000)
  const late = releases
    .filter((r) => r.security && compareVersions(r.version, installed)! > 0 && days(r) > SECURITY_GRACE_DAYS)
    .sort((a, b) => compareVersions(a.version, b.version)!)[0]
  return { latest, newer, securityLate: late ? { version: late.version, days: days(late) } : null }
}

/** `UPDATE_CHECK` — 비면 기본 저장소, `off` · 꼴이 틀리면 끔(null) */
export const DEFAULT_RELEASE_REPO = 'kgg1226/K-ITAM'
export function releaseRepoOf(v: string | undefined): string | null {
  const s = (v ?? '').trim()
  if (s === '') return DEFAULT_RELEASE_REPO
  if (s.toLowerCase() === 'off') return null
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(s) && !s.endsWith('/.') && !s.includes('/..') ? s : null
}
