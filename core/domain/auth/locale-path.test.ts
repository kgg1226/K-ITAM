import { describe, expect, it } from 'vitest'
import { isLocale, isUnknownLocalePath, LOCALES } from './locale-path'

describe('주소의 언어 확인(07-permissions-session "요청 입구 검사의 적용 범위", 리뷰 R-376)', () => {
  it('지원하는 언어는 ko 하나다', () => {
    expect(LOCALES).toEqual(['ko'])
    expect(isLocale('ko')).toBe(true)
    expect(isLocale('en')).toBe(false)
    expect(isLocale(undefined)).toBe(false)
  })

  it('첫 경로가 ko 인 화면 · api · 첫 화면은 통과한다', () => {
    for (const p of ['/ko', '/ko/', '/ko/people', '/ko/login', '/api/health', '/api/directory/people', '/']) {
      expect(isUnknownLocalePath(p), p).toBe(false)
    }
  })

  it('첫 경로가 지원하는 언어가 아니면 404 대상이다 — 점이 든 경로 · Next.js 이름 · 다른 언어 · 대문자', () => {
    for (const p of ['/en/people', '/KO/people', '/kor/people', '/x.y/people', '/_next/people', '/robots.txt', '/apix/people', '/__nextjs_font/x']) {
      expect(isUnknownLocalePath(p), p).toBe(true)
    }
  })

  it('개발 서버의 도구 주소는 개발에서만 통과한다', () => {
    expect(isUnknownLocalePath('/__nextjs_original-stack-frames', { dev: true })).toBe(false)
    expect(isUnknownLocalePath('/x.y/people', { dev: true })).toBe(true)
  })
})
