/**
 * 요청 입구 검사의 적용 범위(07-permissions-session "요청 입구 검사의 적용 범위", 03-decisions 13-420 · 리뷰 R-376).
 *
 * IP 자동 차단 · 허용 IP · 세션의 8시간 제한 · 비밀번호 변경 강제 · 꺼진 기능은 모두 `proxy.ts` 한 곳에서 본다.
 * 이 함수를 거치지 않는 주소가 있으면 다섯 규칙이 함께 빠진다. 판정은 Next.js 의 함수(`unstable_doesMiddlewareMatch`)로 한다 —
 * 정규식을 손으로 흉내 내면 Next.js 가 경로를 읽는 방식과 어긋날 수 있다.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// next/experimental/testing/server 는 불러올 때 전역 AsyncLocalStorage 를 찾는다(Next.js 서버가 채우는 값)
;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
const { unstable_doesMiddlewareMatch: doesMatch } = await import('next/experimental/testing/server')

/** proxy.ts 의 matcher — Next.js 가 빌드 때 글자 그대로 읽는 값이라, 파일을 불러오지 않고 글자로 읽는다(불러오면 DB 연결까지 따라온다) */
function matcherOfProxy(): string[] {
  const src = readFileSync('proxy.ts', 'utf8')
  const m = /matcher:\s*(\[[^\]]*\])/.exec(src)
  if (!m) throw new Error('proxy.ts 에서 matcher 를 찾지 못했습니다')
  return JSON.parse(m[1]!.replace(/'/g, '"')) as string[]
}

const matcher = matcherOfProxy()
const hits = (url: string) => doesMatch({ config: { matcher }, nextConfig: {}, url })

/** app 의 모든 화면(page.tsx) · api(route.ts) 주소 — 동적 칸은 예시 값으로 채운다 */
function appUrls(dir = 'app', base = ''): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      const seg = name.startsWith('(') ? '' : name === '[locale]' ? '/ko' : /^\[\[?\.\.\./.test(name) ? '/a/b' : name.startsWith('[') ? '/x1' : `/${name}`
      out.push(...appUrls(p, base + seg))
    } else if (/^(page\.tsx|route\.ts)$/.test(name)) {
      out.push(base || '/')
    }
  }
  return out
}

describe('요청 입구 검사의 적용 범위', () => {
  it('app 의 모든 화면 · api 주소가 대상이다', () => {
    const urls = appUrls()
    expect(urls.length).toBeGreaterThan(100)
    expect(urls.filter((u) => !hits(u))).toEqual([])
  })

  it('제외는 Next.js 의 정적 파일 · 개발 서버의 자동 새로 고침 · favicon.ico 뿐이다', () => {
    for (const u of ['/_next/static/chunks/main.js', '/_next/static/css/app.css', '/_next/image', '/_next/hmr', '/_next/webpack-hmr', '/favicon.ico']) {
      expect(hits(u), u).toBe(false)
    }
  })

  it('이름이 비슷한 주소 · 점이 든 주소 · `_next` 의 다른 주소는 대상이다', () => {
    for (const u of ['/x.y/people', '/ko/people.x', '/_next/people', '/_next/x1/people', '/_next/imagex/people', '/favicon.ico/people', '/favicon.icox/people', '/robots.txt', '/']) {
      expect(hits(u), u).toBe(true)
    }
  })
})
