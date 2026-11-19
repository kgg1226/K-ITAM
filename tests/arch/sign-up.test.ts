// 가입 경로는 닫혀 있다(2026-11-19, 03-decisions S-1 · 07-pitfalls 74).
// 설정 글자를 읽지 않고 **운영 인스턴스(lib/auth.ts)에 가입을 실제로 시켜 본다** — 라이브러리가 옵션 이름을
// 바꾸면 글자 검사는 초록인 채 뚫린다(07-pitfalls 71). 가입은 DB 에 닿기 전에 거절되므로 DB 가 없어도 돈다.
// 실제 HTTP 주소로 거절되는지는 e2e/access.spec.ts 가 본다.
import { describe, expect, it } from 'vitest'

describe('가입 — 계정은 가입으로 생기지 않는다', () => {
  it('운영 인스턴스에 가입을 시키면 거절된다', async () => {
    // 연결 주소가 없으면 DB 모듈이 불러올 때 멈춘다. 닿지 않는 주소를 준다 — 가입은 DB 앞에서 거절된다.
    // 만약 DB 까지 갔다면 이 주소에서 연결 오류가 나고, 아래 비교가 'BAD_REQUEST' 와 달라 빨개진다.
    process.env.DATABASE_URL ??= 'postgresql://guard:guard@127.0.0.1:1/none'
    process.env.BETTER_AUTH_SECRET ??= 'sign-up-guard-not-a-secret-0123456789'
    const { auth } = await import('@/lib/auth')
    const tried = await auth.api
      .signUpEmail({ body: { email: 'sign-up-guard@asset-ledger.local', password: 'guard-password-123456', name: '가드' } })
      .then(() => 'created', (e: { status?: string; statusCode?: number }) => e.status ?? String(e.statusCode))
    expect(tried).toBe('BAD_REQUEST')
  })
})
