import { describe, expect, it } from 'vitest'
import { SECURITY_MARK, compareVersions, judgeReleases, parseReleases, releaseRepoOf, storedReleases } from './release'

/** 03-decisions 13-315 · 리뷰 R-267 — 공개 버전 목록 판정 */
const rel = (tag: string, at: string, body = '', extra: Record<string, unknown> = {}) => ({ tag_name: tag, published_at: at, body, draft: false, prerelease: false, ...extra })

describe('compareVersions', () => {
  it('자리마다 숫자로 비교한다 — 0.10.0 이 0.9.0 보다 높다, 꼴이 틀리면 null', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.1.0', '0.2.0')).toBeLessThan(0)
    expect(compareVersions('v0.1.0', '0.2.0')).toBeNull()
    expect(compareVersions('0.1', '0.2.0')).toBeNull()
  })
})

describe('parseReleases — 받은 JSON 을 믿지 않는다', () => {
  it('정식 버전만, 초안 · 미리보기 · 꼴이 틀린 태그는 뺀다. 새 버전이 앞, 본문은 담지 않고 보안 표시만', () => {
    const out = parseReleases([
      rel('v0.2.0', '2026-12-10T00:00:00Z', `${SECURITY_MARK}\n# v0.2.0`),
      rel('v0.10.0', '2026-12-20T00:00:00Z', '# 내역'),
      rel('v0.3.0', '2026-12-15T00:00:00Z', '', { draft: true }),
      rel('v0.4.0-rc1', '2026-12-16T00:00:00Z'),
      rel('v0.5.0', '2026-12-17T00:00:00Z', '', { prerelease: true }),
      rel('nightly', '2026-12-17T00:00:00Z'),
      rel('v0.6.0', 'not-a-date'),
      'x', null,
    ])
    expect(out).toEqual([
      { version: '0.10.0', publishedAt: '2026-12-20T00:00:00.000Z', security: false },
      { version: '0.2.0', publishedAt: '2026-12-10T00:00:00.000Z', security: true },
    ])
  })
  it('배열이 아니면 null(확인 실패), 최대 30개', () => {
    expect(parseReleases({ message: 'rate limited' })).toBeNull()
    const many = Array.from({ length: 40 }, (_, i) => rel(`v0.${i}.0`, '2026-12-01T00:00:00Z'))
    expect(parseReleases(many)).toHaveLength(30)
    expect(parseReleases(many)![0]!.version).toBe('0.39.0')
  })
  it('보안 표시는 본문 첫머리에 있을 때만', () => {
    expect(parseReleases([rel('v1.0.0', '2026-12-01T00:00:00Z', `# 내역\n${SECURITY_MARK}`)])![0]!.security).toBe(false)
    expect(parseReleases([rel('v1.0.0', '2026-12-01T00:00:00Z', `\n  ${SECURITY_MARK}`)])![0]!.security).toBe(true)
  })
  it('저장해 둔 목록에서 꼴이 틀린 항목은 버린다', () => {
    expect(storedReleases([{ version: '0.2.0', publishedAt: 'x', security: true }, { version: 'v1', publishedAt: 'x', security: true }, 3])).toHaveLength(1)
    expect(storedReleases(null)).toEqual([])
  })
})

describe('judgeReleases — 설치 버전과 맞댐', () => {
  const now = new Date('2026-12-22T00:00:00Z')
  const list = [
    { version: '0.4.0', publishedAt: '2026-12-21T00:00:00Z', security: false },
    { version: '0.3.0', publishedAt: '2026-12-10T00:00:00Z', security: true },
    { version: '0.2.0', publishedAt: '2026-12-01T00:00:00Z', security: true },
  ]
  it('새 버전 = 가장 높은 버전이 설치보다 높을 때', () => {
    expect(judgeReleases('0.3.0', list, now).newer?.version).toBe('0.4.0')
    expect(judgeReleases('0.4.0', list, now).newer).toBeNull()
    expect(judgeReleases('0.4.0', list, now).latest?.version).toBe('0.4.0')
  })
  it('보안 수정 — 설치보다 높고 공개 7일이 넘은 것 중 가장 오래된 버전과 날수', () => {
    expect(judgeReleases('0.1.0', list, now).securityLate).toEqual({ version: '0.2.0', days: 21 })
    expect(judgeReleases('0.2.0', list, now).securityLate).toEqual({ version: '0.3.0', days: 12 })
    expect(judgeReleases('0.3.0', list, now).securityLate).toBeNull()
    // 7일째는 아직 아니다
    expect(judgeReleases('0.2.0', list, new Date('2026-12-17T23:00:00Z')).securityLate).toBeNull()
    expect(judgeReleases('0.2.0', list, new Date('2026-12-18T00:00:00Z')).securityLate).toEqual({ version: '0.3.0', days: 8 })
  })
  it('목록이 비거나 설치 버전 꼴이 틀리면 비교하지 않는다', () => {
    expect(judgeReleases('0.1.0', [], now)).toEqual({ latest: null, newer: null, securityLate: null })
    expect(judgeReleases('dev', list, now).newer).toBeNull()
  })
})

describe('releaseRepoOf — UPDATE_CHECK', () => {
  it('비면 기본 저장소, off 면 끔, 꼴이 틀리면 끔', () => {
    expect(releaseRepoOf(undefined)).toBe('kgg1226/K-ITAM')
    expect(releaseRepoOf(' ')).toBe('kgg1226/K-ITAM')
    expect(releaseRepoOf('OFF')).toBeNull()
    expect(releaseRepoOf('example-org/k-itam')).toBe('example-org/k-itam')
    expect(releaseRepoOf('https://github.com/x/y')).toBeNull()
    expect(releaseRepoOf('x/../y')).toBeNull()
  })
})
