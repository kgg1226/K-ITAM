// 테스트용 가짜 회사 계정 공급자(OIDC) — 리뷰 R-236. 같은 서버 안(127.0.0.1)에서만 뜬다. 사람 · 이메일은 example.com 지어낸 값만 쓴다.
// 발견 문서 · 서명 키(JWKS) · 로그인(authorize — 바로 되돌림 주소로 보낸다) · 토큰 · 사용자 정보 다섯 주소를 둔다.
// 서명은 Node 내장 crypto 의 RS256 — 라이브러리를 들이지 않는다. DB 테스트(tests/app/company-login.db.test.ts)과 e2e(r236)가 같이 쓴다.

import { createServer, type Server } from 'node:http'
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'

/** `emailVerified` 를 빼면 참, `null` 이면 `email_verified` 클레임 자체를 싣지 않는다(리뷰 296 테스트) */
export type MockProfile = { sub: string; email: string; name: string; emailVerified?: boolean | null; picture?: string }

const verifiedClaim = (p: MockProfile) =>
  p.emailVerified === null ? {} : { email_verified: p.emailVerified ?? true }

export type MockOidc = {
  issuer: string
  /** 다음 로그인에서 공급자가 돌려줄 사람 */
  setNextUser: (p: MockProfile) => void
  close: () => Promise<void>
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

function jwt(key: KeyObject, kid: string, claims: Record<string, unknown>): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }))
  const body = b64url(JSON.stringify(claims))
  const sig = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key)
  return `${head}.${body}.${b64url(sig)}`
}

export async function startMockOidc(port = 0, clientId = 'k-itam-test'): Promise<MockOidc> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const kid = randomBytes(6).toString('hex')
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, string>), kid, alg: 'RS256', use: 'sig' }
  let next: MockProfile = { sub: 'mock-1', email: 'user@example.com', name: '테스트 사용자' }
  /** 발급한 코드 → 사람 · nonce · PKCE */
  const codes = new Map<string, { p: MockProfile; nonce: string | null; challenge: string | null; redirect: string }>()
  const tokens = new Map<string, MockProfile>()
  let issuer = ''

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', issuer || 'http://127.0.0.1')
    const json = (status: number, v: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(v))
    }
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        userinfo_endpoint: `${issuer}/userinfo`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
        code_challenge_methods_supported: ['S256'],
        scopes_supported: ['openid', 'email', 'profile'],
      })
    }
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] })
    if (url.pathname === '/authorize') {
      const redirect = url.searchParams.get('redirect_uri') ?? ''
      const code = randomBytes(12).toString('hex')
      codes.set(code, { p: next, nonce: url.searchParams.get('nonce'), challenge: url.searchParams.get('code_challenge'), redirect })
      const back = new URL(redirect)
      back.searchParams.set('code', code)
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      back.searchParams.set('iss', issuer)
      res.writeHead(302, { location: back.toString() })
      return res.end()
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const form = new URLSearchParams(raw)
        const got = codes.get(form.get('code') ?? '')
        if (!got) return json(400, { error: 'invalid_grant' })
        codes.delete(form.get('code') ?? '')
        const verifier = form.get('code_verifier')
        if (got.challenge && (!verifier || createHash('sha256').update(verifier).digest('base64url') !== got.challenge)) {
          return json(400, { error: 'invalid_grant' })
        }
        const access = randomBytes(16).toString('hex')
        tokens.set(access, got.p)
        const now = Math.floor(Date.now() / 1000)
        const id = jwt(privateKey, kid, {
          iss: issuer, sub: got.p.sub, aud: clientId, iat: now, exp: now + 600,
          ...(got.nonce ? { nonce: got.nonce } : {}),
          email: got.p.email, ...verifiedClaim(got.p), name: got.p.name, ...(got.p.picture ? { picture: got.p.picture } : {}),
        })
        json(200, { access_token: access, token_type: 'Bearer', expires_in: 600, id_token: id, scope: 'openid email profile' })
      })
      return
    }
    if (url.pathname === '/userinfo') {
      const p = tokens.get((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''))
      if (!p) return json(401, { error: 'invalid_token' })
      return json(200, { sub: p.sub, email: p.email, ...verifiedClaim(p), name: p.name, ...(p.picture ? { picture: p.picture } : {}) })
    }
    json(404, { error: 'not_found' })
  })

  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok))
  const addr = server.address()
  issuer = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : port}`
  return {
    issuer,
    setNextUser: (p) => { next = p },
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  }
}
