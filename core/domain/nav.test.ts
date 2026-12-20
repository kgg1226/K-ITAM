import { describe, expect, it } from 'vitest'
import { currentMatch, currentRoot, stripLocale } from './nav'

const M = [
  { href: '/', root: '/' },
  { href: '/assets', root: '/assets' },
  { href: '/incidents', root: '/assets', trail: ['자산', '보안 사고'] },
  { href: '/incidents/report', root: '/assets', trail: ['자산', '보안 사고 신고'] },
  { href: '/software', root: '/software' },
  { href: '/costs', root: '/costs' },
  { href: '/contracts', root: '/costs' },
  { href: '/settings', root: '/settings' },
  { href: '/settings/changes', root: '/settings/changes' },
  { href: '/settings/login-log', root: '/settings/login-log' },
  { href: '/settings/ip', root: '/settings/login-log' },
]

describe('지금 위치 — 경로의 앞이 가장 길게 맞는 메뉴의 root', () => {
  it('목록은 그 항목', () => {
    expect(currentRoot('/assets', M)).toBe('/assets')
    expect(currentRoot('/software', M)).toBe('/software')
  })

  it('상세·등록·수정은 그 목록의 항목', () => {
    expect(currentRoot('/software/8f0c', M)).toBe('/software')
    expect(currentRoot('/assets/new', M)).toBe('/assets')
    expect(currentRoot('/assets/8f0c/edit', M)).toBe('/assets')
  })

  it('탭으로 든 화면은 묶음의 상위 항목 — 상세도 같다', () => {
    expect(currentRoot('/contracts', M)).toBe('/costs')
    expect(currentRoot('/contracts/8f0c', M)).toBe('/costs')
    expect(currentRoot('/incidents/report', M)).toBe('/assets')
    expect(currentRoot('/settings/ip', M)).toBe('/settings/login-log')
  })

  it('가장 긴 것이 이긴다 — /settings/changes 는 일반 설정이 아니다', () => {
    expect(currentRoot('/settings/changes', M)).toBe('/settings/changes')
    expect(currentRoot('/settings', M)).toBe('/settings')
  })

  it('대시보드는 / 일 때만 — 다른 경로를 삼키지 않는다', () => {
    expect(currentRoot('/', M)).toBe('/')
    expect(currentRoot('/password', M)).toBeNull()
  })

  it('마디 단위로 맞춘다 — /assets-old 는 /assets 가 아니다', () => {
    expect(currentRoot('/assets-old', M)).toBeNull()
    expect(currentRoot('/software/', M)).toBe('/software')
  })

  it('볼 수 없는 메뉴는 표에 없으므로 고르지 않는다', () => {
    expect(currentRoot('/contracts', M.filter((m) => m.root !== '/costs'))).toBeNull()
  })
})

describe('상단 경로 — 메뉴 아래 이름이 다른 화면', () => {
  it('분실 신고 화면은 경로 끝이 화면 제목과 같다(R-215)', () => {
    expect(currentMatch('/incidents/report', M)?.trail?.at(-1)).toBe('보안 사고 신고')
    expect(currentMatch('/incidents/8f0c', M)?.trail?.at(-1)).toBe('보안 사고')
  })

  it('목록을 볼 수 없어도 신고 화면의 경로는 남는다', () => {
    const noList = M.filter((m) => m.href !== '/incidents')
    expect(currentMatch('/incidents/report', noList)?.trail).toEqual(['자산', '보안 사고 신고'])
  })
})

describe('로캘 마디 떼기', () => {
  it('앞의 두 글자 마디만 뗀다', () => {
    expect(stripLocale('/ko/software/1')).toBe('/software/1')
    expect(stripLocale('/ko')).toBe('/')
    expect(stripLocale('/ko/')).toBe('/')
    expect(stripLocale('/software')).toBe('/software')
    expect(stripLocale('/kor/x')).toBe('/kor/x')
  })
})

describe('지금 위치의 경로 — 가장 길게 맞는 화면의 trail', () => {
  const T = [
    { href: '/', root: '/', trail: ['대시보드'] },
    { href: '/assets', root: '/assets', trail: ['자산 관리', '자산'] },
    { href: '/eol', root: '/assets', trail: ['자산 관리', '자산', '지원 종료'] },
    { href: '/settings', root: '/settings', trail: ['일반 설정'] },
    { href: '/settings/changes', root: '/settings/changes', trail: ['기록', '변경 이력'] },
  ]
  it('상세는 목록의 경로, 탭은 탭 이름까지', () => {
    expect(currentMatch('/assets/8f0c', T)?.trail).toEqual(['자산 관리', '자산'])
    expect(currentMatch('/eol', T)?.trail).toEqual(['자산 관리', '자산', '지원 종료'])
  })
  it('/settings/changes 는 일반 설정이 아니라 변경 이력', () => {
    expect(currentMatch('/settings/changes', T)?.trail).toEqual(['기록', '변경 이력'])
  })
  it('맞는 것이 없으면 null', () => {
    expect(currentMatch('/login', T)).toBeNull()
  })
})
