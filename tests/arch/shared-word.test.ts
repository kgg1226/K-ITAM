import { describe, expect, it } from 'vitest'
import { screenSources, stripComments } from './source-text'

/**
 * 화면 표기는 **"공용 계정"**(띄어 씀) 하나다(06-glossary "소프트웨어와 계약" · "항목 이름", 리뷰 R-230 · QA 2026-12-20 #3).
 * 화면에 나가는 글자(라벨 파일 · 메뉴 · service 의 오류 문구)의 테스트 아닌 글자에 붙여 쓴 "공용계정" 이 없다.
 * 주석 · 코드 이름(`sharedAccount`)은 보지 않는다. **판정하지 못한 입력은 위반이다**(07-pitfalls 56).
 */

const JOINED = /공용계정/

const scanned = () => screenSources().filter((s) => !/\.test\.tsx?$/.test(s.file) && !s.file.includes('/tests/'))

describe('화면 글자에 "공용계정"(붙여 씀)이 없다(R-230)', () => {
  it('읽는 법부터 — 글자의 "공용계정" 은 잡고 주석은 잡지 않는다', () => {
    const src = ['// 공용계정(주석)', "const a = '공용 계정 등록'", "const b = '공용계정 등록'"].join('\n')
    const kept = stripComments('sample.ts', src)
    expect(kept.split('\n').flatMap((l, i) => (JOINED.test(l) ? [i + 1] : []))).toEqual([3])
  })

  it('보는 파일에 라벨 파일과 계정 service 가 있다', () => {
    const files = scanned().map((s) => s.file)
    expect(files).toContain('core/locales/ko.ts')
    expect(files).toContain('modules/account/locales/ko.ts')
    expect(files).toContain('modules/account/service.ts')
  })

  it('화면 글자에 붙여 쓴 "공용계정" 이 없다 — "공용 계정" 으로 쓴다', () => {
    const hits = scanned().flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (JOINED.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
