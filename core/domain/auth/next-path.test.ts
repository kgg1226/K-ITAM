// R-356 · 13-403 — 로그인한 뒤 표시할 화면의 허용 판정
import { describe, expect, it } from 'vitest'
import { NEXT_PATH_MAX, safeNextPath } from './next-path'

describe('safeNextPath — 허용', () => {
  it.each([
    ['/ko', '/ko'],
    ['/ko/assets', '/ko/assets'],
    ['/ko/assets?status=IN_USE&status=LOST&q=abc', '/ko/assets?status=IN_USE&status=LOST&q=abc'],
    ['/ko/notifications', '/ko/notifications'],
    ['/ko/people/0f4a6f3e-2d1c-4b8a-9a77-0c1d2e3f4a5b?tab=licenses', '/ko/people/0f4a6f3e-2d1c-4b8a-9a77-0c1d2e3f4a5b?tab=licenses'],
    ['/ko/assets#top', '/ko/assets#top'],
    // 로그인 화면 이름으로 시작하지만 하위 경로 · 다른 화면이면 허용
    ['/ko/settings/password-policy', '/ko/settings/password-policy'],
  ])('%s', (raw, want) => {
    expect(safeNextPath(raw)).toBe(want)
  })

  it('한글 질의는 인코딩해 그대로 연다', () => {
    const got = safeNextPath('/ko/assets?q=노트북 1')
    expect(got).toBe(`/ko/assets?q=${encodeURIComponent('노트북')}%201`)
    expect(new URL(got!, 'http://x').searchParams.get('q')).toBe('노트북 1')
    // 이미 인코딩한 값은 바꾸지 않는다
    expect(safeNextPath('/ko/assets?q=%EB%85%B8%ED%8A%B8%EB%B6%81')).toBe('/ko/assets?q=%EB%85%B8%ED%8A%B8%EB%B6%81')
  })

  it('`..` 를 정리한 뒤의 경로로 판정한다', () => {
    expect(safeNextPath('/ko/assets/../contracts')).toBe('/ko/contracts')
  })
})

describe('safeNextPath — 거부', () => {
  it.each([
    ['다른 출처', 'https://evil.example/ko'],
    ['스킴 없는 다른 출처', '//evil.example/ko'],
    ['역슬래시', '/\\evil.example/ko'],
    ['역슬래시(경로 안)', '/ko\\..\\api'],
    ['인코딩한 역슬래시', '/%5cevil.example'],
    ['인코딩한 역슬래시(대문자)', '/ko/%5C/evil'],
    ['인코딩한 슬래시', '/%2fevil.example'],
    ['인코딩한 슬래시(경로 안)', '/ko/assets%2F..%2F..%2Fapi'],
    ['탭', '/\t/evil.example'],
    ['줄 바꿈', '/ko/assets\n'],
    ['NUL', '/ko/\u0000assets'],
    ['DEL', '/ko/\u007f'],
    ['javascript 스킴', 'javascript:alert(1)'],
    ['상대 경로', 'ko/assets'],
    ['api', '/api/assets'],
    ['api(정리 뒤)', '/ko/../api/assets'],
    ['로그인 화면', '/ko/login'],
    ['로그인 화면(질의)', '/ko/login?next=/ko/assets'],
    ['기기 등록 화면', '/ko/device-register'],
    ['비밀번호 변경 화면', '/ko/password'],
    ['지원하지 않는 언어', '/en/assets'],
    ['언어 없음', '/'],
    ['빈 값', ''],
  ])('%s', (_name, raw) => {
    expect(safeNextPath(raw)).toBeNull()
  })

  it('문자열이 아니면 거부(같은 이름 두 번 · 없음)', () => {
    expect(safeNextPath(['/ko/assets', '/ko'])).toBeNull()
    expect(safeNextPath(undefined)).toBeNull()
    expect(safeNextPath(null)).toBeNull()
  })

  it(`${NEXT_PATH_MAX.toLocaleString()}자 초과는 거부, 그 이하는 허용`, () => {
    const at = (n: number) => `/ko/assets?q=${'a'.repeat(n - '/ko/assets?q='.length)}`
    expect(safeNextPath(at(NEXT_PATH_MAX))).toBe(at(NEXT_PATH_MAX))
    expect(safeNextPath(at(NEXT_PATH_MAX + 1))).toBeNull()
  })
})
