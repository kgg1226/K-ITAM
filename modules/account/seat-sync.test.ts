import { describe, expect, it } from 'vitest'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import {
  googleAssertion, msNextUrl, overPlans, parseGooglePage, parseMsSkus, parseMsUsers, parseSeatConn, reconcileSeats, seatHintOf,
  verifySeatConn, SeatHttpError, SeatParseError, type SeatAccount, type SeatFetch, type SeatPerson, type SeatSnapshot,
} from './seat-sync'

// 업무 도구 시트 자동 반영의 대조 규칙 표(03-flows 41 "대조 규칙", 13-349 ④) — 줄마다 하나씩. 예시는 example.com · 지어낸 이름뿐
const SKU = 'Google-Apps/1010020027'
const PLAN = 'plan-1'
const links = new Map([[SKU, PLAN]])
const people: SeatPerson[] = [
  { id: 'p-a', email: 'mina@example.com', status: 'ACTIVE' },
  { id: 'p-b', email: 'jun@example.com', status: 'ON_LEAVE' },
  { id: 'p-left', email: 'left@example.com', status: 'LEFT' },
  { id: 'p-d1', email: 'dup@example.com', status: 'ACTIVE' },
  { id: 'p-d2', email: 'DUP@example.com', status: 'ACTIVE' },
]
const snap = (emails: string[], skus = [{ skuKey: SKU, name: 'Business Standard', assigned: emails.length, purchased: null }]): SeatSnapshot => ({
  skus, assignments: emails.map((email) => ({ email, skuKey: SKU })),
})
const acc = (id: string, personId: string, over: Partial<SeatAccount> = {}): SeatAccount => ({
  id, personId, planId: PLAN, autoProvider: null, autoOff: false, autoMissingAt: null, ...over,
})
const run = (s: SeatSnapshot, accounts: SeatAccount[] = [], remembered = new Map<string, string>()) =>
  reconcileSeats({ provider: 'GOOGLE', snapshot: s, links, people, remembered, accounts })

describe('대조 규칙 — 공급자 할당 → 원장', () => {
  it('재직 · 휴직자 한 명과 같고 열린 할당이 없음 → 자동 할당', () => {
    const r = run(snap(['mina@example.com', 'jun@example.com']))
    expect(r.assign.map((a) => a.personId)).toEqual(['p-a', 'p-b'])
  })

  it('이미 열린 할당이 있음 → 그대로(자동 할당이면 시각만 새로)', () => {
    const r = run(snap(['mina@example.com']), [acc('a1', 'p-a', { autoProvider: 'GOOGLE' })])
    expect(r.assign).toEqual([])
    expect(r.keep).toEqual([{ accountId: 'a1', auto: true }])
  })

  it('퇴사자 이메일과만 같음 → 할당 · 해제하지 않음(회수 대기 유지)', () => {
    const r = run(snap(['left@example.com', 'mina@example.com']), [acc('a-left', 'p-left', { autoProvider: 'GOOGLE' })])
    expect(r.assign.map((a) => a.personId)).toEqual(['p-a'])
    expect(r.release).toEqual([])
    expect(r.leftOnly).toBe(1)
  })

  it('재직자 둘과 같음(대소문자 무시) → 확인 필요 "이메일 중복"', () => {
    const r = run(snap(['dup@example.com']))
    expect(r.unmatched).toEqual([{ email: 'dup@example.com', skuKey: SKU, reason: 'DUPLICATE' }])
    expect(r.assign).toEqual([])
  })

  it('어느 임직원과도 같지 않음 → 확인 필요 "사람 없음"', () => {
    const r = run(snap(['shared-box@example.com']))
    expect(r.unmatched).toEqual([{ email: 'shared-box@example.com', skuKey: SKU, reason: 'NO_PERSON' }])
  })

  it('기억한 연결이 있으면 그 사람 — 다시 묻지 않음', () => {
    const r = run(snap(['alias@example.com']), [], new Map([['alias@example.com', 'p-a']]))
    expect(r.unmatched).toEqual([])
    expect(r.assign.map((a) => a.personId)).toEqual(['p-a'])
  })

  it('연결하지 않은 SKU 는 읽기만 — 반영 · 확인 필요 없이 "연결 안 된 라이선스" 로', () => {
    const s: SeatSnapshot = { skus: [], assignments: [{ email: 'mina@example.com', skuKey: 'Google-Apps/other' }] }
    const r = run(s)
    expect(r.assign).toEqual([])
    expect(r.unmatched).toEqual([])
    expect(r.unlinked).toEqual(['Google-Apps/other'])
  })

  it('같은 (이메일, SKU) 가 두 번 와도 한 번만 할당', () => {
    expect(run(snap(['mina@example.com', 'mina@example.com'])).assign).toHaveLength(1)
  })
})

describe('대조 규칙 — 원장 쪽(공급자 할당에 없음)', () => {
  it('자동으로 들어왔고 직접 수정하지 않은 할당 → 자동 해제', () => {
    const r = run(snap(['jun@example.com']), [acc('a1', 'p-a', { autoProvider: 'GOOGLE' })])
    expect(r.release).toEqual([{ accountId: 'a1', personId: 'p-a', planId: PLAN }])
    expect(r.missing).toEqual([])
  })

  it('직접 수정한 자동 할당 → 해제하지 않고 "연동에 없음"', () => {
    const r = run(snap(['jun@example.com']), [acc('a1', 'p-a', { autoProvider: 'GOOGLE', autoOff: true })])
    expect(r.release).toEqual([])
    expect(r.missing).toEqual([{ accountId: 'a1' }])
  })

  it('직접 넣은 할당 → 해제하지 않고 "연동에 없음"(이미 표시했으면 다시 쓰지 않음)', () => {
    expect(run(snap(['jun@example.com']), [acc('a1', 'p-a')]).missing).toEqual([{ accountId: 'a1' }])
    expect(run(snap(['jun@example.com']), [acc('a1', 'p-a', { autoMissingAt: new Date() })]).missing).toEqual([])
  })

  it('"연동에 없음" 이던 할당이 다시 보이면 표시를 지움', () => {
    const r = run(snap(['mina@example.com']), [acc('a1', 'p-a', { autoMissingAt: new Date() })])
    expect(r.found).toEqual([{ accountId: 'a1' }])
  })

  it('다른 공급자가 넣은 자동 할당은 이 공급자가 해제하지 않음', () => {
    const r = run(snap(['jun@example.com']), [acc('a1', 'p-a', { autoProvider: 'MICROSOFT' })])
    expect(r.release).toEqual([])
  })

  it('할당이 하나도 오지 않은 날(빈 응답)은 해제 쪽 대조를 하지 않음', () => {
    const r = run(snap([]), [acc('a1', 'p-a', { autoProvider: 'GOOGLE' }), acc('a2', 'p-b')])
    expect(r.release).toEqual([])
    expect(r.missing).toEqual([])
  })

  it('연결한 SKU 가 응답에 없으면 그 플랜은 해제하지 않음', () => {
    const s: SeatSnapshot = { skus: [], assignments: [{ email: 'mina@example.com', skuKey: 'Google-Apps/other' }] }
    expect(run(s, [acc('a1', 'p-b', { autoProvider: 'GOOGLE' })]).release).toEqual([])
  })
})

describe('상한을 넘긴 플랜 — 막지 않고 "n시트 초과" 로 드러냄', () => {
  it('상한이 있는 플랜만, 넘긴 것만', () => {
    const seats = new Map([['p1', { total: 10, used: 12 }], ['p2', { total: 10, used: 10 }], ['p3', { total: null, used: 99 }]])
    expect(overPlans(seats)).toEqual(['p1'])
  })
})

describe('응답 읽기', () => {
  it('Google LicenseAssignmentList — userId 를 이메일로, nextPageToken', () => {
    const r = parseGooglePage({
      items: [{ userId: 'Mina@Example.com', skuId: '1010020027', skuName: 'Google Workspace Business Standard' }, { userId: 'x', skuId: '1' }],
      nextPageToken: 'n2',
    })
    expect(r.rows).toEqual([{ email: 'mina@example.com', skuId: '1010020027', skuName: 'Google Workspace Business Standard' }])
    expect(r.next).toBe('n2')
    expect(parseGooglePage({}).rows).toEqual([])
    expect(() => parseGooglePage({ items: 'x' })).toThrow(SeatParseError)
  })

  it('Microsoft subscribedSkus — 사용자 SKU 만, 구매 수 prepaidUnits.enabled', () => {
    const skus = parseMsSkus({ value: [
      { skuId: 'C7DF2760-2C81-4EF7-B578-5B5392B571DF', skuPartNumber: 'ENTERPRISEPREMIUM', consumedUnits: 14, prepaidUnits: { enabled: 25 }, appliesTo: 'User' },
      { skuId: 'aaaa', skuPartNumber: 'X', appliesTo: 'Company' },
    ] })
    expect(skus).toEqual([{ skuKey: 'c7df2760-2c81-4ef7-b578-5b5392b571df', name: 'ENTERPRISEPREMIUM', assigned: 14, purchased: 25 }])
  })

  it('Microsoft users — mail 이 비면 userPrincipalName, 다음 쪽은 Graph 출처만', () => {
    const r = parseMsUsers({
      value: [
        { mail: null, userPrincipalName: 'jun@example.com', assignedLicenses: [{ skuId: 'C7DF2760-2C81-4EF7-B578-5B5392B571DF' }] },
        { mail: 'mina@example.com', assignedLicenses: [] },
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/users?$skiptoken=abc',
    })
    expect(r.rows).toEqual([{ email: 'jun@example.com', skuKey: 'c7df2760-2c81-4ef7-b578-5b5392b571df' }])
    expect(msNextUrl(r.next!)).toContain('graph.microsoft.com')
    expect(() => msNextUrl('https://evil.example.com/v1.0/users')).toThrow(SeatParseError)
  })
})

describe('연결 정보', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const key = JSON.stringify({ type: 'service_account', client_email: 'sync@demo-project.iam.gserviceaccount.com', private_key: pem, private_key_id: 'abcd1234ef' })

  it('Google — 키 JSON · 대리 관리자 · 고객 ID, 끝 4자리 힌트는 키 ID', () => {
    const r = parseSeatConn('GOOGLE', { serviceAccountKey: key, adminEmail: 'license-admin@example.com', customerId: 'C01abc234' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(seatHintOf(r.conn)).toBe('34ef')
    expect(parseSeatConn('GOOGLE', { serviceAccountKey: '{', adminEmail: 'a@example.com', customerId: 'C01abc234' })).toEqual({ ok: false, field: 'serviceAccountKey' })
    expect(parseSeatConn('GOOGLE', { serviceAccountKey: key, adminEmail: 'nope', customerId: 'C01abc234' })).toEqual({ ok: false, field: 'adminEmail' })
    expect(parseSeatConn('GOOGLE', { serviceAccountKey: key, adminEmail: 'a@example.com', customerId: 'example.com' })).toEqual({ ok: false, field: 'customerId' })
  })

  it('Microsoft — 테넌트 · 클라이언트 ID 는 GUID, 힌트는 클라이언트 ID 끝 4자리', () => {
    const ok = parseSeatConn('MICROSOFT', { tenantId: '11111111-2222-3333-4444-555555555555', clientId: '66666666-7777-8888-9999-00000000ab12', clientSecret: 'secret-value' })
    expect(ok.ok && seatHintOf(ok.conn)).toBe('ab12')
    expect(parseSeatConn('MICROSOFT', { tenantId: 'x', clientId: 'y', clientSecret: 'z' })).toEqual({ ok: false, field: 'tenantId' })
  })

  it('서비스 계정 JWT — RS256 · 범위 apps.licensing 하나 · sub 는 대리 관리자 · 1시간', () => {
    const r = parseSeatConn('GOOGLE', { serviceAccountKey: key, adminEmail: 'license-admin@example.com', customerId: 'C01abc234' })
    if (!r.ok || r.conn.provider !== 'GOOGLE') throw new Error('연결 정보를 읽지 못했다')
    const now = new Date('2026-12-23T00:00:00Z')
    const [h, c, sig] = googleAssertion(r.conn, now).split('.')
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toMatchObject({ alg: 'RS256', typ: 'JWT' })
    const claims = JSON.parse(Buffer.from(c!, 'base64url').toString())
    expect(claims).toMatchObject({ sub: 'license-admin@example.com', scope: 'https://www.googleapis.com/auth/apps.licensing', aud: 'https://oauth2.googleapis.com/token' })
    expect(claims.exp - claims.iat).toBe(3600)
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(sig!, 'base64url'))).toBe(true)
  })

  it('저장 전 확인 — Microsoft 사용자 읽기 권한이 없으면 저장하지 않고, SKU 쪽만 없으면 빠진 권한을 남긴다', async () => {
    const conn = { provider: 'MICROSOFT' as const, tenantId: 't', clientId: 'c', clientSecret: 's' }
    const fake = (deny: 'users' | 'skus'): SeatFetch => async (req) => {
      if (req.method === 'POST') return { access_token: 'tok' }
      if (req.url.includes(deny === 'users' ? '/users' : '/subscribedSkus')) throw new SeatHttpError(403)
      return { value: [] }
    }
    expect(await verifySeatConn(fake('users'), conn, new Date())).toEqual({ ok: false, missing: ['User.Read.All'] })
    expect(await verifySeatConn(fake('skus'), conn, new Date())).toEqual({ ok: true, missing: ['LicenseAssignment.Read.All'] })
  })
})
