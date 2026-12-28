// 보안 교육 · 서약 자동 수집의 읽기 · 맞춤(03-flows 34 · 03-decisions 13-290 · 리뷰 R-244). 바깥 요청은 가짜 SyncFetch 로만 흉내 낸다.
import { describe, expect, it } from 'vitest'
import { generateKeyPairSync, createVerify } from 'node:crypto'
import {
  SyncAuthError, SyncConfigError, SyncHttpError, SyncParseError, XAPI_VERBS,
  docusignAssertion, docusignAuthHost, docusignBaseUri, docusignSession, emailOf, fetchDocusign, fetchXapi,
  matchRecords, parseDocusignPage, parseXapiPage, reasonOf, syncProvider, xapiNextUrl, type SyncFetch,
} from './sync'

const NOW = new Date('2026-12-23T00:00:00Z')

describe('공급자 · 이메일', () => {
  it('공급자는 정한 값만 — 비었거나 모르는 값이면 연동 안 함', () => {
    expect(syncProvider('TRAINING', { TRAINING_PROVIDER: 'xAPI' })).toBe('XAPI')
    expect(syncProvider('TRAINING', { TRAINING_PROVIDER: 'docusign' })).toBeNull()
    expect(syncProvider('PLEDGE', { PLEDGE_PROVIDER: ' Docusign ' })).toBe('DOCUSIGN')
    expect(syncProvider('PLEDGE', {})).toBeNull()
  })

  it('이메일은 mailto 를 떼고 소문자로, 꼴이 아니면 null', () => {
    expect(emailOf('mailto:Kim.Seojun@Example.com')).toBe('kim.seojun@example.com')
    expect(emailOf('not-an-email')).toBeNull()
    expect(emailOf(42)).toBeNull()
  })

  it('실패 까닭 코드 — 401 · 403 은 자격, 그 밖의 응답은 HTTP', () => {
    expect(reasonOf(new SyncHttpError(403))).toBe('AUTH')
    expect(reasonOf(new SyncHttpError(500))).toBe('HTTP')
    expect(reasonOf(new SyncConfigError())).toBe('CONFIG')
    expect(reasonOf(new SyncParseError())).toBe('PARSE')
    expect(reasonOf(new Error('x'))).toBe('NETWORK')
  })
})

describe('xAPI', () => {
  it('한 쪽에서 이메일 · 한국 날짜만 꺼내고 계정 꼴 행위자는 따로 센다', () => {
    const r = parseXapiPage({
      statements: [
        { actor: { mbox: 'mailto:a@example.com' }, timestamp: '2026-12-18T16:30:00Z', result: { score: { scaled: 0.9 } } },
        { actor: { account: { name: 'u1', homePage: 'https://lrs.example.com' } }, timestamp: '2026-12-18T01:00:00Z' },
        { actor: { mbox: 'mailto:b@example.com' }, stored: '2026-12-01T00:00:00Z' },
        { actor: { mbox: 'mailto:c@example.com' } },
      ],
      more: '/xapi/statements?more=abc',
    })
    // 16:30 UTC 는 한국 12/19
    expect(r.records).toEqual([{ email: 'a@example.com', day: '2026-12-19' }, { email: 'b@example.com', day: '2026-12-01' }])
    expect(r.noEmail).toBe(1)
    expect(r.more).toBe('/xapi/statements?more=abc')
  })

  it('statements 가 배열이 아니면 PARSE', () => {
    expect(() => parseXapiPage({ more: '' })).toThrow(SyncParseError)
  })

  it('다음 쪽은 LRS 와 같은 출처만 따른다', () => {
    expect(xapiNextUrl('https://lrs.example.com/xapi', '/xapi/statements?more=1')).toBe('https://lrs.example.com/xapi/statements?more=1')
    expect(() => xapiNextUrl('https://lrs.example.com/xapi', 'https://evil.example.net/steal')).toThrow(SyncParseError)
  })

  it('동사 둘 각각 쪽마다 받고, 자격은 Basic 머리에만 싣는다', async () => {
    const seen: { url: string; auth: string }[] = []
    const f: SyncFetch = async (req) => {
      seen.push({ url: req.url, auth: req.headers.authorization! })
      const u = new URL(req.url)
      if (u.searchParams.get('more')) return { statements: [{ actor: { mbox: 'mailto:z@example.com' }, timestamp: '2026-12-02T00:00:00Z' }] }
      return { statements: [{ actor: { mbox: 'mailto:y@example.com' }, timestamp: '2026-12-01T00:00:00Z' }], more: '/xapi/statements?more=2' }
    }
    const env = { XAPI_LRS_URL: 'https://lrs.example.com/xapi/', XAPI_LRS_KEY: 'k', XAPI_LRS_SECRET: 's', XAPI_COURSE_ID: 'https://lms.example.com/course/sec-2026' }
    const r = await fetchXapi(f, NOW, env)
    expect(seen).toHaveLength(4)
    expect(new URL(seen[0]!.url).searchParams.get('verb')).toBe(XAPI_VERBS[0])
    expect(new URL(seen[2]!.url).searchParams.get('verb')).toBe(XAPI_VERBS[1])
    expect(new URL(seen[0]!.url).searchParams.get('since')).toBe('2025-12-23T00:00:00.000Z')
    for (const s of seen) {
      expect(s.url).not.toContain('k:s')
      expect(s.auth).toBe('Basic ' + Buffer.from('k:s').toString('base64'))
    }
    expect(r.received).toBe(4)
  })

  it('https 가 아닌 LRS 주소 · 빈 자격은 CONFIG', async () => {
    const f: SyncFetch = async () => ({ statements: [] })
    await expect(fetchXapi(f, NOW, { XAPI_LRS_URL: 'http://lrs.example.com', XAPI_LRS_KEY: 'k', XAPI_LRS_SECRET: 's', XAPI_COURSE_ID: 'c' })).rejects.toThrow(SyncConfigError)
    await expect(fetchXapi(f, NOW, { XAPI_LRS_URL: 'https://lrs.example.com' })).rejects.toThrow(SyncConfigError)
  })

  it('401 은 자격 오류로 바뀐다', async () => {
    const f: SyncFetch = async () => { throw new SyncHttpError(401) }
    await expect(fetchXapi(f, NOW, { XAPI_LRS_URL: 'https://lrs.example.com', XAPI_LRS_KEY: 'k', XAPI_LRS_SECRET: 's', XAPI_COURSE_ID: 'c' })).rejects.toThrow(SyncAuthError)
  })
})

describe('Docusign', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()

  it('인증 호스트는 운영 · 테스트 둘만', () => {
    expect(docusignAuthHost({})).toBe('account.docusign.com')
    expect(docusignAuthHost({ DOCUSIGN_AUTH_HOST: 'account-d.docusign.com' })).toBe('account-d.docusign.com')
    expect(() => docusignAuthHost({ DOCUSIGN_AUTH_HOST: 'evil.example.com' })).toThrow(SyncConfigError)
  })

  it('assertion 은 RS256 으로 서명되고 .env 의 \\n 을 줄바꿈으로 읽는다', () => {
    const jwt = docusignAssertion({ integrationKey: 'ik', userId: 'uid', authHost: 'account-d.docusign.com', privateKey: pem.replace(/\n/g, '\\n') }, NOW)
    const [h, b, s] = jwt.split('.')
    const body = JSON.parse(Buffer.from(b!, 'base64url').toString())
    expect(body).toMatchObject({ iss: 'ik', sub: 'uid', aud: 'account-d.docusign.com', scope: 'signature impersonation' })
    expect(body.exp - body.iat).toBe(3600)
    expect(createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s!, 'base64url'))).toBe(true)
  })

  it('키를 읽지 못하면 CONFIG — 키 글자를 오류에 싣지 않는다', () => {
    try {
      docusignAssertion({ integrationKey: 'ik', userId: 'uid', authHost: 'account.docusign.com', privateKey: 'SECRET-NOT-A-KEY' }, NOW)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(SyncConfigError)
      expect(String((e as Error).message)).not.toContain('SECRET')
    }
  })

  it('base_uri 는 https 이고 .docusign.net 일 때만', () => {
    const info = (u: string) => ({ accounts: [{ account_id: 'acc', base_uri: u }] })
    expect(docusignBaseUri(info('https://demo.docusign.net'), 'acc')).toBe('https://demo.docusign.net')
    expect(() => docusignBaseUri(info('http://demo.docusign.net'), 'acc')).toThrow(SyncParseError)
    expect(() => docusignBaseUri(info('https://docusign.net.example.com'), 'acc')).toThrow(SyncParseError)
    expect(() => docusignBaseUri(info('https://demo.docusign.net'), 'other')).toThrow(SyncConfigError)
  })

  it('제목이 맞는 완료 봉투의 서명 마친 서명자만, 식별자는 봉투:서명자', () => {
    const r = parseDocusignPage({
      envelopes: [
        {
          envelopeId: 'e1', status: 'completed', emailSubject: '[예시회사] 정보보호 서약서 2026', completedDateTime: '2026-12-10T03:00:00Z',
          recipients: { signers: [
            { email: 'A@example.com', status: 'completed', recipientId: '1', signedDateTime: '2026-12-09T15:10:00Z' },
            { email: 'b@example.com', status: 'sent', recipientId: '2' },
          ] },
        },
        { envelopeId: 'e2', status: 'completed', emailSubject: '구매 계약서', recipients: { signers: [{ email: 'c@example.com', status: 'completed', recipientId: '1' }] } },
      ],
      totalSetSize: '2', endPosition: '1',
    }, '정보보호 서약서')
    expect(r.records).toEqual([{ email: 'a@example.com', day: '2026-12-10', externalId: 'e1:1', envelopeId: 'e1' }])
    expect(r.received).toBe(1)
    expect([r.total, r.end]).toEqual([2, 1])
  })

  it('토큰 → userinfo → 봉투 목록 쪽마다, 토큰은 base_uri 로만 보낸다', async () => {
    const urls: string[] = []
    const f: SyncFetch = async (req) => {
      urls.push(req.url)
      if (req.url.endsWith('/oauth/token')) {
        expect(req.body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer')
        return { access_token: 'tok' }
      }
      if (req.url.endsWith('/oauth/userinfo')) return { accounts: [{ account_id: 'acc', base_uri: 'https://demo.docusign.net' }] }
      const start = Number(new URL(req.url).searchParams.get('start_position'))
      const envs = start === 0 ? Array.from({ length: 100 }, (_, i) => ({ envelopeId: `e${i}`, status: 'completed', emailSubject: '서약서', recipients: { signers: [{ email: `p${i}@example.com`, status: 'completed', recipientId: 1, signedDateTime: '2026-12-01T00:00:00Z' }] } })) : []
      return { envelopes: envs, totalSetSize: '100', endPosition: String(start + envs.length - 1) }
    }
    const env = { DOCUSIGN_ACCOUNT_ID: 'acc', DOCUSIGN_INTEGRATION_KEY: 'ik', DOCUSIGN_USER_ID: 'uid', DOCUSIGN_PRIVATE_KEY: pem, DOCUSIGN_PLEDGE_SUBJECT: '서약서' }
    const s = await docusignSession(f, NOW, env)
    expect(s).toEqual({ base: 'https://demo.docusign.net', accountId: 'acc', token: 'tok' })
    const r = await fetchDocusign(f, s, NOW, env)
    expect(r.records).toHaveLength(100)
    expect(urls[0]).toBe('https://account.docusign.com/oauth/token')
    expect(urls[2]).toContain('https://demo.docusign.net/restapi/v2.1/accounts/acc/envelopes?')
    expect(new URL(urls[2]!).searchParams.get('from_date')).toBe('12/23/2025')
    expect(urls).toHaveLength(3)
  })

  it('토큰 요청의 400 은 자격 오류', async () => {
    const f: SyncFetch = async () => { throw new SyncHttpError(400) }
    const env = { DOCUSIGN_ACCOUNT_ID: 'acc', DOCUSIGN_INTEGRATION_KEY: 'ik', DOCUSIGN_USER_ID: 'uid', DOCUSIGN_PRIVATE_KEY: pem }
    await expect(docusignSession(f, NOW, env)).rejects.toThrow(SyncAuthError)
  })
})

describe('맞춤', () => {
  it('대소문자를 무시해 맞추고, 퇴사자는 세기만, 원장에 없는 이메일은 이메일마다 건수', () => {
    const people = [
      { id: 'p1', email: 'Kim@Example.com', status: 'ACTIVE' },
      { id: 'p2', email: 'left@example.com', status: 'LEFT' },
    ]
    const r = matchRecords([
      { email: 'kim@example.com', day: '2026-12-01' },
      { email: 'left@example.com', day: '2026-12-01' },
      { email: 'who@example.com', day: '2026-12-01' },
      { email: 'who@example.com', day: '2026-12-02' },
    ], people)
    expect(r.matched).toBe(2)
    expect(r.toAdd).toEqual([{ email: 'kim@example.com', day: '2026-12-01', personId: 'p1' }])
    expect([...r.unknown]).toEqual([['who@example.com', 2]])
  })
})
