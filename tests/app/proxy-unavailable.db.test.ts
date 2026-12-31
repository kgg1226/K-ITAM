// 요청 입구 검사의 조회가 실패하면 503 으로 응답하고 요청을 통과시키지 않는다(docs/screens/core-login.md "오류 화면",
// 03-decisions 13-404 · 리뷰 R-357). 데이터베이스 연결 실패를 첫 조회(차단 IP)의 예외로 재현한다.
// 화면은 텍스트 한 줄, api 는 `{ code: 'SERVER_UNAVAILABLE', message }`. 오류 내용(주소 · 포트)은 응답에 싣지 않는다
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const fail = { blocked: false }
vi.mock('@/core/app/access/guard', async (orig) => {
  const real = await orig<typeof import('@/core/app/access/guard')>()
  return {
    ...real,
    isBlockedIp: async (ip: string | null) => {
      if (fail.blocked) throw new Error("Can't reach database server at 10.0.0.1:5432")
      return real.isBlockedIp(ip)
    },
  }
})

const { proxy } = await import('@/proxy')
const req = (path: string) => new NextRequest(`http://localhost:3000${path}`, { headers: { 'x-real-ip': '192.0.2.5' } })

afterEach(() => {
  fail.blocked = false
})

describe('입구 검사의 조회 실패 → 503', () => {
  it('화면 요청은 텍스트 한 줄 503 이고 다음 단계로 넘기지 않는다', async () => {
    fail.blocked = true
    const res = await proxy(req('/ko/assets'))
    expect(res.status).toBe(503)
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/)
    expect(res.headers.get('x-middleware-next')).toBeNull()
    const body = await res.text()
    expect(body).toBe('화면을 표시하지 못했습니다. 잠시 뒤 다시 시도하십시오.')
    expect(body).not.toMatch(/10\.0\.0\.1|5432|database/)
  })

  it('api 요청은 코드를 단 JSON 503', async () => {
    fail.blocked = true
    const res = await proxy(req('/api/assets'))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ code: 'SERVER_UNAVAILABLE', message: '처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.' })
  })

  it('조회가 정상이면 503 이 아니다 — 로그인하지 않은 화면 요청은 로그인 화면으로 보낸다', async () => {
    const res = await proxy(req('/ko/assets'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toMatch(/\/ko\/login/)
  })
})
