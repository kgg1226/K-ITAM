// 임직원 자동 반영의 읽기 · 판정(03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300). 바깥 요청은 가짜 SeatFetch 로만 흉내 낸다.
import { describe, expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { SeatParseError, type GoogleConn, type MicrosoftConn, type SeatFetch, type SeatProvider } from '@/core/app/workspace/http'
import {
  fetchGooglePeople, fetchMicrosoftPeople, judgePeople, parseGoogleUsers, parseMsPeople,
  type ProviderUser, type SyncPerson,
} from './people-sync'

const NOW = new Date('2026-12-25T00:00:00Z')
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const G: GoogleConn = {
  provider: 'GOOGLE', clientEmail: 'sync@project.example.com', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  privateKeyId: 'kid0001', adminEmail: 'admin@example.com', customerId: 'C0abc123',
}
const M: MicrosoftConn = { provider: 'MICROSOFT', tenantId: '00000000-0000-0000-0000-000000000001', clientId: '00000000-0000-0000-0000-000000000002', clientSecret: 'x' }

const u = (email: string, o: Partial<ProviderUser> = {}): ProviderUser => ({
  email, aliases: [], name: email.split('@')[0], active: true, licensed: true, department: null, title: null, ...o,
})
const person = (id: string, email: string, status: SyncPerson['status'] = 'ACTIVE', disposed = false): SyncPerson => ({ id, email, status, disposed })
const judge = (lists: [SeatProvider, ProviderUser[]][], people: SyncPerson[], seen: string[] = [], excluded: string[] = [], orgs: { id: string; name: string }[] = []) =>
  judgePeople({ lists: new Map(lists), people, seen: new Set(seen), excluded: new Set(excluded), orgs })

describe('판정 표 여덟 줄(13-357 ②)', () => {
  it('① 활성 · 라이선스 1개 이상 · 원장에 없음 → 재직으로 등록, 조직이 맞지 않으면 비움', () => {
    const r = judge([['GOOGLE', [u('new@example.com', { name: '한지우', department: '영업팀', title: '선임' }), u('x@example.com', { department: '없는 팀' })]]], [],
      [], [], [{ id: 'o1', name: ' 영업팀 ' }])
    expect(r.create).toEqual([
      { email: 'new@example.com', name: '한지우', title: '선임', orgId: 'o1', provider: 'GOOGLE' },
      { email: 'x@example.com', name: 'x', title: null, orgId: null, provider: 'GOOGLE' },
    ])
  })

  it('조직 이름이 둘 이상 같으면 연결하지 않는다(정규화 — 앞뒤 공백 · 대소문자)', () => {
    const r = judge([['GOOGLE', [u('a@example.com', { department: 'Sales' })]]], [], [], [], [{ id: 'o1', name: 'sales' }, { id: 'o2', name: 'SALES ' }])
    expect(r.create[0]!.orgId).toBeNull()
  })

  it('② 활성 · 라이선스 0 · 원장에 없음 → 등록하지 않음(공용 메일함 · 회의실)', () => {
    expect(judge([['GOOGLE', [u('room@example.com', { licensed: false })]]], []).create).toEqual([])
  })

  it('③ 활성 · 재직 · 휴직 → 그대로', () => {
    const r = judge([['GOOGLE', [u('a@example.com'), u('b@example.com')]]], [person('p1', 'a@example.com'), person('p2', 'B@example.com', 'ON_LEAVE')])
    expect(r.create).toEqual([])
    expect(r.checks).toEqual([])
  })

  it('④ 활성 · 퇴사(파기 전) → 퇴사자 계정 활성. 파기한 사람은 보지 않는다', () => {
    const r = judge([['MICROSOFT', [u('gone@example.com'), u('masked@example.com')]]], [person('p1', 'gone@example.com', 'LEFT'), person('p2', 'masked@example.com', 'LEFT', true)])
    expect(r.checks).toEqual([{ personId: 'p1', reason: 'LEFT_ACTIVE', provider: 'MICROSOFT' }])
    // 파기한 사람의 이메일은 원장에 있는 것으로 본다 — 다시 등록하지 않는다
    expect(r.create).toEqual([])
  })

  it('⑤ 정지 · 보관 · 재직 → 공급자에서 정지', () => {
    const r = judge([['GOOGLE', [u('a@example.com', { active: false })]]], [person('p1', 'a@example.com')])
    expect(r.checks).toEqual([{ personId: 'p1', reason: 'SUSPENDED', provider: 'GOOGLE' }])
  })

  it('⑥ 정지 · 보관 · 휴직 → 표시하지 않음', () => {
    expect(judge([['GOOGLE', [u('a@example.com', { active: false })]]], [person('p1', 'a@example.com', 'ON_LEAVE')]).checks).toEqual([])
  })

  it('⑦ 목록에 없음 · 전에 보인 적 있음 · 재직 → 공급자에서 정지', () => {
    const r = judge([['GOOGLE', []]], [person('p1', 'a@example.com')], ['GOOGLE|a@example.com'])
    expect(r.checks).toEqual([{ personId: 'p1', reason: 'SUSPENDED', provider: 'GOOGLE' }])
  })

  it('⑧ 목록에 없음 · 전에 보인 적 없음 → 표시하지 않음(회사 계정이 없는 임직원)', () => {
    expect(judge([['GOOGLE', []]], [person('p1', 'a@example.com'), person('p2', 'b@example.com', 'ON_LEAVE')]).checks).toEqual([])
  })
})

describe('별칭 · 두 공급자 · 기억', () => {
  it('별칭도 원장 이메일과 비교한다 — 별칭으로 원장에 있으면 등록하지 않고 상태를 본다', () => {
    const r = judge([['GOOGLE', [u('jiwoo.han@example.com', { aliases: ['jiwoo@example.com'], active: false })]]], [person('p1', 'jiwoo@example.com')])
    expect(r.create).toEqual([])
    expect(r.checks).toEqual([{ personId: 'p1', reason: 'SUSPENDED', provider: 'GOOGLE' }])
    // 보인 주소는 별칭까지 — 다음 날 목록에서 빠지면 "전에 보인 적 있음" 이 된다
    expect(r.seen.map((s) => s.email).sort()).toEqual(['jiwoo.han@example.com', 'jiwoo@example.com'])
  })

  it('두 공급자에 같은 이메일이면 한 사람 — 한 번만 등록, 라이선스는 어느 쪽이든', () => {
    const r = judge([
      ['GOOGLE', [u('a@example.com', { licensed: false, name: '구글 이름' })]],
      ['MICROSOFT', [u('a@example.com', { licensed: true, name: 'MS 이름', title: '팀장' })]],
    ], [])
    expect(r.create).toEqual([{ email: 'a@example.com', name: '구글 이름', title: '팀장', orgId: null, provider: 'GOOGLE' }])
  })

  it('한쪽에서만 정지이고 다른 쪽에서 활성이면 표시하지 않는다', () => {
    const r = judge([['GOOGLE', [u('a@example.com', { active: false })]], ['MICROSOFT', [u('a@example.com')]]], [person('p1', 'a@example.com')])
    expect(r.checks).toEqual([])
  })

  it('한쪽이라도 활성이면 활성 — 두 쪽 모두 정지일 때만 등록하지 않는다', () => {
    expect(judge([['GOOGLE', [u('a@example.com', { active: false })]], ['MICROSOFT', [u('a@example.com')]]], []).create).toHaveLength(1)
    expect(judge([['GOOGLE', [u('a@example.com', { active: false })]], ['MICROSOFT', [u('a@example.com', { active: false })]]], []).create).toHaveLength(0)
  })

  it('[대상 아님] 으로 둔 이메일(별칭 포함)은 다시 등록하지 않는다', () => {
    expect(judge([['GOOGLE', [u('bot@example.com')]]], [], [], ['bot@example.com']).create).toEqual([])
    expect(judge([['GOOGLE', [u('bot2@example.com', { aliases: ['ops@example.com'] })]]], [], [], ['ops@example.com']).create).toEqual([])
  })

  it('목록을 받지 못한 공급자는 판정에서 빠진다 — 그 공급자의 "목록에 없음" 을 판정하지 않는다', () => {
    // Google 을 받지 못한 날: Microsoft 만 받았고 이 사람은 Microsoft 에 없음 · 전에 Google 에서만 보임
    const r = judge([['MICROSOFT', []]], [person('p1', 'a@example.com')], ['GOOGLE|a@example.com'])
    expect(r.checks).toEqual([])
    expect(r.seen).toEqual([])
  })
})

describe('공급자 목록 읽기', () => {
  it('Google — 정지 · 보관은 비활성, 별칭 · 주 조직 부서 · 직책, 라이선스는 따로 받은 이메일', () => {
    const r = parseGoogleUsers({
      users: [
        { primaryEmail: 'A@Example.com', aliases: ['a2@example.com', 'A@example.com'], name: { fullName: '한지우' }, suspended: false, organizations: [{ department: '보조' }, { primary: true, department: '영업팀', title: '선임' }] },
        { primaryEmail: 'b@example.com', name: { fullName: '오세린' }, archived: true },
        { primaryEmail: 'not-email' },
      ],
      nextPageToken: 'n2',
    }, new Set(['a@example.com']))
    expect(r.next).toBe('n2')
    expect(r.rows).toEqual([
      { email: 'a@example.com', aliases: ['a2@example.com'], name: '한지우', active: true, licensed: true, department: '영업팀', title: '선임' },
      { email: 'b@example.com', aliases: [], name: '오세린', active: false, licensed: false, department: null, title: null },
    ])
    expect(() => parseGoogleUsers({ users: 'x' }, new Set())).toThrow(SeatParseError)
  })

  it('Microsoft — 구성원만, smtp: 별칭, accountEnabled, 라이선스 수', () => {
    const r = parseMsPeople({
      value: [
        { displayName: '문서준', mail: null, userPrincipalName: 'Seo@example.com', proxyAddresses: ['SMTP:seo@example.com', 'smtp:seo.old@example.com', 'x500:/o=x'], accountEnabled: false, userType: 'Member', department: '개발팀', jobTitle: '책임', assignedLicenses: [{ skuId: 's' }] },
        { displayName: '손님', mail: 'guest@example.org', userType: 'Guest', accountEnabled: true, assignedLicenses: [] },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/users?$skiptoken=x',
    })
    expect(r.rows).toEqual([{ email: 'seo@example.com', aliases: ['seo.old@example.com'], name: '문서준', active: false, licensed: true, department: '개발팀', title: '책임' }])
    expect(r.next).toContain('skiptoken')
  })

  it('조회만 부른다 — 토큰 둘(POST) 뒤 GET 만, 범위는 라이선스 · 사용자 읽기 전용', async () => {
    const calls: { url: string; method: string; body?: string }[] = []
    const f: SeatFetch = async (req) => {
      calls.push({ url: req.url, method: req.method, body: req.body })
      if (req.method === 'POST') return { access_token: 't' }
      if (req.url.includes('licensing')) return { items: [{ userId: 'a@example.com' }] }
      return { users: [{ primaryEmail: 'a@example.com', name: { fullName: '가' } }] }
    }
    const r = await fetchGooglePeople(f, G, NOW)
    expect(r).toEqual([expect.objectContaining({ email: 'a@example.com', licensed: true })])
    expect(calls.filter((c) => c.method === 'POST').every((c) => c.url === 'https://oauth2.googleapis.com/token')).toBe(true)
    expect(calls.filter((c) => c.method !== 'POST').every((c) => c.method === 'GET')).toBe(true)
    const scopes = calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(Buffer.from(new URLSearchParams(c.body).get('assertion')!.split('.')[1]!, 'base64url').toString()).scope)
    expect(scopes).toEqual(['https://www.googleapis.com/auth/apps.licensing', 'https://www.googleapis.com/auth/admin.directory.user.readonly'])
    const users = calls.find((c) => c.url.startsWith('https://admin.googleapis.com/admin/directory/v1/users?'))!
    expect(new URL(users.url).searchParams.get('projection')).toBe('basic')
    expect(new URL(users.url).searchParams.get('customer')).toBe('C0abc123')
  })

  it('쪽 수 상한을 넘으면 목록을 끝까지 받지 못한 것 — 예외(그날 판정에서 뺀다)', async () => {
    const f: SeatFetch = async (req) => (req.method === 'POST' ? { access_token: 't' } : { value: [], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/users?$skiptoken=again' })
    await expect(fetchMicrosoftPeople(f, M, { maxPages: 3 })).rejects.toBeInstanceOf(SeatParseError)
  })

  it('다음 쪽이 다른 출처면 따르지 않는다', async () => {
    const f: SeatFetch = async (req) => (req.method === 'POST' ? { access_token: 't' } : { value: [], '@odata.nextLink': 'https://evil.example.com/users' })
    await expect(fetchMicrosoftPeople(f, M)).rejects.toBeInstanceOf(SeatParseError)
  })
})
