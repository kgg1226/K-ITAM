import { describe, expect, it } from 'vitest'
import { isCrossOriginWrite, type OriginCheck } from './origin'

/** 원장 주소는 예시 값(문서용 도메인) */
const APP = 'https://asset.example'
const req = (over: Partial<OriginCheck>): OriginCheck => ({
  method: 'POST', pathname: '/api/classification/classes', secFetchSite: null, origin: null, appOrigin: APP, ...over,
})

describe('변경 api 는 같은 출처만(03-decisions 13-46)', () => {
  it('조회는 출처를 보지 않는다 — GET · HEAD · OPTIONS', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(isCrossOriginWrite(req({ method, secFetchSite: 'cross-site', origin: 'https://evil.example' }))).toBe(false)
    }
  })

  it('/api/auth/* 와 /api 밖의 경로는 보지 않는다 — Better Auth 와 화면이 따로 본다', () => {
    for (const pathname of ['/api/auth/sign-in/email', '/api/auth/sign-out', '/ko/assets', '/apix/assets']) {
      expect(isCrossOriginWrite(req({ pathname, secFetchSite: 'cross-site', origin: 'https://evil.example' }))).toBe(false)
    }
  })

  it('Sec-Fetch-Site 가 same-origin · none 이면 통과(대소문자 · 앞뒤 빈칸 무시)', () => {
    for (const secFetchSite of ['same-origin', 'none', ' Same-Origin ', 'NONE']) {
      expect(isCrossOriginWrite(req({ secFetchSite }))).toBe(false)
    }
  })

  it('same-site · cross-site 는 막는다 — Origin 이 다르면', () => {
    expect(isCrossOriginWrite(req({ secFetchSite: 'same-site', origin: 'https://wiki.example' }))).toBe(true)
    expect(isCrossOriginWrite(req({ secFetchSite: 'cross-site', origin: 'https://evil.example' }))).toBe(true)
    expect(isCrossOriginWrite(req({ secFetchSite: 'same-site' }))).toBe(true)
  })

  it('Sec-Fetch-Site 가 없으면 Origin 이 원장 출처와 같을 때만 통과 — 끝 / · 대소문자 · 기본 포트는 맞춘다', () => {
    for (const origin of [APP, `${APP}/`, 'HTTPS://ASSET.EXAMPLE', 'https://asset.example:443']) {
      expect(isCrossOriginWrite(req({ origin }))).toBe(false)
    }
  })

  it('다른 포트 · 다른 호스트 · 다른 스킴 · null · 빈 값 · 읽을 수 없는 값은 막는다', () => {
    for (const origin of ['https://asset.example:8443', 'https://other.example', 'http://asset.example', 'null', '', 'not a url']) {
      expect(isCrossOriginWrite(req({ origin }))).toBe(true)
    }
  })

  it('둘 다 없으면 막는다 — 브라우저가 아닌 호출', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'delete']) {
      expect(isCrossOriginWrite(req({ method }))).toBe(true)
    }
  })

  it('원장 주소를 모르면 Sec-Fetch-Site 로만 통과한다', () => {
    expect(isCrossOriginWrite(req({ appOrigin: null, origin: APP }))).toBe(true)
    expect(isCrossOriginWrite(req({ appOrigin: null, secFetchSite: 'same-origin' }))).toBe(false)
  })
})
