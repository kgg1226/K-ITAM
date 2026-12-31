import { describe, expect, it } from 'vitest'
import { screenFiles, screenSources, stripComments } from './source-text'

/**
 * 화면 표기는 **"공용 계정"**(띄어 씀) 하나다(06-glossary "소프트웨어와 계약" · "항목 이름", 리뷰 R-230 · QA 2026-12-20 #3).
 * 화면에 나가는 글자(라벨 파일 · 메뉴 · service 의 오류 문구)의 테스트 아닌 글자에 붙여 쓴 "공용계정" 이 없다.
 * 주석 · 코드 이름(`sharedAccount`)은 보지 않는다. **판정하지 못한 입력은 위반이다**(07-pitfalls 56).
 */

const JOINED = /공용계정/

/** 보는 파일 — 화면에 나가는 글자가 있는 곳 전부(테스트 파일 · tests 폴더 제외, screenFiles) */
const files = () => screenFiles()
// 원문에 붙여 쓴 말이 있는 파일만 해석한다 — 주석을 지워도 글자가 늘지 않으므로 원문에 없으면 위반도 없다(리뷰 R-364)
const scanned = () => screenSources((_, raw) => JOINED.test(raw))

describe('화면 글자에 "공용계정"(붙여 씀)이 없다(R-230)', () => {
  it('읽는 법부터 — 글자의 "공용계정" 은 잡고 주석은 잡지 않는다', () => {
    const src = ['// 공용계정(주석)', "const a = '공용 계정 등록'", "const b = '공용계정 등록'"].join('\n')
    const kept = stripComments('sample.ts', src)
    expect(kept.split('\n').flatMap((l, i) => (JOINED.test(l) ? [i + 1] : []))).toEqual([3])
  })

  it('보는 파일에 라벨 파일과 계정 service 가 있다', () => {
    const seen = files()
    expect(seen).toContain('core/locales/ko.ts')
    expect(seen).toContain('modules/account/locales/ko.ts')
    expect(seen).toContain('modules/account/service.ts')
    expect(seen.some((f) => /\.test\.tsx?$/.test(f) || f.includes('/tests/'))).toBe(false)
  })

  it('화면 글자에 붙여 쓴 "공용계정" 이 없다 — "공용 계정" 으로 쓴다', () => {
    const hits = scanned().flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (JOINED.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
