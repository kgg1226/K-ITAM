import { describe, expect, it } from 'vitest'
import { SeatHttpError, SeatParseError, type MicrosoftConn, type SeatFetch } from '@/core/app/workspace/http'
import {
  autoLinkOf, fetchUnlistedApps, groupGrants, isOwnApp, MS_FIRST_PARTY_TENANTS, normalizeAppName, parseGrantsPage, parseServicePrincipal,
  similarSoftware, softwareIndex,
} from './unlisted-apps'

// 원장에 없는 업무 도구(03-flows 47 · 13-359 · 리뷰 R-301). 응답 모양은 Microsoft Graph 문서의 예시
// ("List oauth2PermissionGrants" · "Get servicePrincipal")를 줄인 것이다 — 실제 테넌트로는 돌리지 않았다.

const TENANT = '11111111-2222-3333-4444-555555555555'
const conn: MicrosoftConn = { provider: 'MICROSOFT', tenantId: TENANT, clientId: '99999999-8888-7777-6666-555555555555', clientSecret: 'x' }
const ID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const USER = (n: number) => `aaaaaaaa-0000-0000-0000-${String(n).padStart(12, '0')}`

/** 주소마다 응답 — 토큰 · 목록 쪽 · 서비스 주체. 부른 주소를 모은다 */
function fake(routes: Record<string, unknown | Error>): { f: SeatFetch; calls: { url: string; method: string }[] } {
  const calls: { url: string; method: string }[] = []
  const f: SeatFetch = async (req) => {
    calls.push({ url: req.url, method: req.method })
    if (req.method === 'POST') return { access_token: 't' }
    const hit = Object.entries(routes).find(([k]) => req.url.includes(k))
    if (!hit) throw new SeatHttpError(404)
    if (hit[1] instanceof Error) throw hit[1]
    return hit[1]
  }
  return { f, calls }
}

describe('위임 권한 부여 목록 읽기', () => {
  it('앱 열쇠 · 동의 종류 · 사용자를 읽고, 꼴이 틀린 줄은 버린다', () => {
    const { rows, next } = parseGrantsPage({
      value: [
        { clientId: ID(1), consentType: 'AllPrincipals', principalId: null, scope: 'User.Read' },
        { clientId: ID(2), consentType: 'Principal', principalId: USER(1) },
        { clientId: 'not-a-guid', consentType: 'Principal', principalId: USER(2) },
        { clientId: ID(3), consentType: 'Principal' },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/oauth2PermissionGrants?$skiptoken=x',
    })
    expect(rows).toEqual([{ clientId: ID(1), all: true, principalId: null }, { clientId: ID(2), all: false, principalId: USER(1) }])
    expect(next).toContain('$skiptoken')
  })
  it('value 가 배열이 아니면 읽지 못한 것', () => {
    expect(() => parseGrantsPage({ error: {} })).toThrow(SeatParseError)
  })
})

describe('사용자 수 — AllPrincipals 는 "전체", 아니면 서로 다른 사용자', () => {
  it('같은 앱은 한 줄로 묶는다', () => {
    const g = groupGrants([
      { clientId: ID(1), all: false, principalId: USER(1) },
      { clientId: ID(1), all: false, principalId: USER(1) },
      { clientId: ID(1), all: false, principalId: USER(2) },
      { clientId: ID(2), all: false, principalId: USER(1) },
      { clientId: ID(2), all: true, principalId: null },
    ])
    expect(g.get(ID(1))).toEqual({ allUsers: false, userCount: 2 })
    expect(g.get(ID(2))).toEqual({ allUsers: true, userCount: 1 })
  })
})

describe('공급자 자체 앱 · 자기 테넌트 앱 빼기(13-359 ②)', () => {
  it('Microsoft 두 테넌트 · 설치처 테넌트는 뺀다. 소유 조직이 없으면 넣는다', () => {
    for (const t of MS_FIRST_PARTY_TENANTS) expect(isOwnApp(t.toUpperCase(), TENANT)).toBe(true)
    expect(isOwnApp(TENANT, TENANT)).toBe(true)
    expect(isOwnApp('cccccccc-0000-0000-0000-000000000000', TENANT)).toBe(false)
    expect(isOwnApp(null, TENANT)).toBe(false)
  })
  it('이름은 displayName, 없으면 appId', () => {
    expect(parseServicePrincipal({ displayName: '일정 공유 도구', appOwnerOrganizationId: TENANT })).toEqual({ name: '일정 공유 도구', owner: TENANT })
    expect(parseServicePrincipal({ appId: ID(9) }).name).toBe(ID(9))
    expect(() => parseServicePrincipal({})).toThrow(SeatParseError)
  })
})

describe('하루 수집', () => {
  const page1 = {
    value: [
      { clientId: ID(1), consentType: 'Principal', principalId: USER(1) },
      { clientId: ID(2), consentType: 'AllPrincipals', principalId: null },
    ],
    '@odata.nextLink': 'https://graph.microsoft.com/v1.0/oauth2PermissionGrants?$skiptoken=p2',
  }
  const page2 = { value: [{ clientId: ID(1), consentType: 'Principal', principalId: USER(2) }, { clientId: ID(3), consentType: 'Principal', principalId: USER(1) }, { clientId: ID(4), consentType: 'Principal', principalId: USER(1) }] }
  const sp = {
    [`servicePrincipals/${ID(1)}`]: { displayName: '일정 공유 도구(예시)', appOwnerOrganizationId: 'cccccccc-0000-0000-0000-000000000001' },
    [`servicePrincipals/${ID(2)}`]: { displayName: '전자서명 도구(예시)', appOwnerOrganizationId: 'cccccccc-0000-0000-0000-000000000002' },
    [`servicePrincipals/${ID(3)}`]: { displayName: 'Microsoft 자체 앱', appOwnerOrganizationId: MS_FIRST_PARTY_TENANTS[0] },
    // ID(4) 는 없음(404) — 그 앱만 뺀다
  }

  it('목록 끝까지 · 앱마다 한 번 · GET 만 — 자체 앱 · 없는 앱은 빠진다', async () => {
    const { f, calls } = fake({ '$skiptoken=p2': page2, '/oauth2PermissionGrants': page1, ...sp })
    const apps = await fetchUnlistedApps(f, conn)
    expect(apps.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { appKey: ID(1), name: '일정 공유 도구(예시)', allUsers: false, userCount: 2 },
      { appKey: ID(2), name: '전자서명 도구(예시)', allUsers: true, userCount: 0 },
    ])
    expect(calls.filter((c) => c.method === 'POST').every((c) => c.url.startsWith('https://login.microsoftonline.com/'))).toBe(true)
    expect(calls.filter((c) => c.method !== 'POST').every((c) => c.method === 'GET' && c.url.startsWith('https://graph.microsoft.com/v1.0/'))).toBe(true)
  })

  it('일부만 받은 날은 던진다 — 그날 판정을 건너뛴다(13-359 ③)', async () => {
    const { f } = fake({ '$skiptoken=p2': new SeatHttpError(503), '/oauth2PermissionGrants': page1, ...sp })
    await expect(fetchUnlistedApps(f, conn)).rejects.toBeInstanceOf(SeatHttpError)
    const { f: f2 } = fake({ '$skiptoken=p2': page2, '/oauth2PermissionGrants': page1, ...sp, [`servicePrincipals/${ID(2)}`]: new SeatHttpError(403) })
    await expect(fetchUnlistedApps(f2, conn)).rejects.toBeInstanceOf(SeatHttpError)
  })

  it('다음 쪽 주소가 다른 출처면 따르지 않는다(토큰을 다른 곳으로 보내지 않는다)', async () => {
    const { f } = fake({ '/oauth2PermissionGrants': { ...page1, '@odata.nextLink': 'https://example.com/steal' }, ...sp })
    await expect(fetchUnlistedApps(f, conn)).rejects.toBeInstanceOf(SeatParseError)
  })

  it('앱 수 상한을 넘으면 받지 못한 날', async () => {
    const { f } = fake({ '$skiptoken=p2': page2, '/oauth2PermissionGrants': page1, ...sp })
    await expect(fetchUnlistedApps(f, conn, { maxApps: 2 })).rejects.toBeInstanceOf(SeatParseError)
  })
})

describe('원장 대조 — 정규화 이름 완전 일치만 잇는다(13-359 ⑤)', () => {
  const sw = [
    { id: 's1', name: 'Pixelwave' },
    { id: 's2', name: 'Sketch Line Pro' },
    { id: 's3', name: 'Docuworks' },
    { id: 's4', name: 'docu-works' },
  ]
  const idx = softwareIndex(sw)
  it('대소문자 · 공백 · 문장 부호 · 기호 · 전각을 무시한다', () => {
    expect(normalizeAppName(' Pixel-Wave™ ')).toBe('pixelwave')
    expect(normalizeAppName('Ｐｉｘｅｌｗａｖｅ')).toBe('pixelwave')
    expect(autoLinkOf('PIXELWAVE', idx)).toBe('s1')
    expect(autoLinkOf('Sketch-Line (Pro)', idx)).toBe('s2')
  })
  it('부분 일치 · 비슷한 이름은 잇지 않는다', () => {
    expect(autoLinkOf('Pixelwave for Teams', idx)).toBeNull()
    expect(autoLinkOf('Sketch Line', idx)).toBeNull()
    expect(autoLinkOf('', idx)).toBeNull()
  })
  it('같은 정규화 이름이 둘 이상이면 잇지 않는다', () => {
    expect(autoLinkOf('Docuworks', idx)).toBeNull()
  })
  it('비슷한 이름은 등록 창 맨 위 후보로만 — 서로 포함, 최대 다섯', () => {
    expect(similarSoftware('Pixelwave for Teams', sw).map((s) => s.id)).toEqual(['s1'])
    expect(similarSoftware('Sketch Line', sw).map((s) => s.id)).toEqual(['s2'])
    expect(similarSoftware('x', sw)).toEqual([])
  })
})
