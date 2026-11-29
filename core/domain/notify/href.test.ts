import { describe, expect, it } from 'vitest'
import { APP_PATH_MAX, inboxHref, isAppPath } from './href'

describe('알림을 누르면 갈 곳 — 앱 안 경로만(03-decisions 13-29)', () => {
  it('화면 경로 · id · 쿼리는 받는다', () => {
    for (const ok of ['/', '/incidents', '/software/0f8b2c1e-1a2b-4c3d-9e8f-0123456789ab', '/assets?status=WIPE_REQUIRED', '/people?status=LEFT']) {
      expect(isAppPath(ok), ok).toBe(true)
    }
  })

  it('앱 밖으로 나가거나 개인정보 · 거슬러 오르기 · 언어 앞머리가 있으면 막는다', () => {
    const bad = [
      '', 'incidents', '//evil.example/x', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)',
      '/x:y', '/people?email=a@b.c', '/assets/../admin', '/assets /1', '/임직원', '/ko/incidents', '/en', '/ko?x=1',
      '/' + 'a'.repeat(APP_PATH_MAX),
    ]
    for (const b of bad) expect(isAppPath(b), b).toBe(false)
    expect(isAppPath(null)).toBe(false)
    expect(isAppPath(42)).toBe(false)
  })

  it('화면은 앱 안 경로에만 언어 앞머리를 붙이고, 아니면 링크를 만들지 않는다', () => {
    expect(inboxHref('ko', '/incidents')).toBe('/ko/incidents')
    expect(inboxHref('ko', null)).toBeNull()
    expect(inboxHref('ko', '//evil.example')).toBeNull()
  })
})
