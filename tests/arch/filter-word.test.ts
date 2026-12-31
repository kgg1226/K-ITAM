import { describe, expect, it } from 'vitest'
import { screenSources, stripComments } from './source-text'

/**
 * 화면에 보이는 글자는 "거르기" 대신 **"필터"** 를 쓴다(03-decisions 13-164 · 리뷰 R-70) — "필터 해제" · "결과 필터" · "플랜 필터".
 * 화면 글자 파일(`modules/**\/locales` · `core/locales` · `core/domain/change-words.ts`)의 테스트 아닌 글자에 "거르기" 가 없다.
 *
 * 주석은 보지 않는다(TypeScript 파서로 가른다 — `source-text.ts`). 설계 문서 · 코드 주석의 "거르기"(동작 이름)는 그대로 둔다 — 화면 글자만이다.
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 보는 파일이 없으면 빨갛다.
 */

const RETIRED = /거르기/

/** 화면 글자 파일만 본다(R-70 완료 조건) */
const isScreenWords = (file: string) =>
  /^(core|modules\/[^/]+)\/locales\//.test(file) || file === 'core/domain/change-words.ts'

// 대상 파일을 먼저 고르고 해석한다 — 전체를 해석한 뒤 고르면 제한 시간에 가까워진다(리뷰 R-364)
const scanned = () => screenSources((file) => isScreenWords(file))

describe('화면 글자에 "거르기" 가 없다(13-164 · R-70)', () => {
  it('읽는 법부터 — 글자의 "거르기" 는 잡고, 주석 · 문서 주석의 "거르기" 는 잡지 않는다', () => {
    const src = [
      '// 거르기 풀기(주석)',
      '/** 문서 주석의 거르기 */',
      "const a = '필터 해제'",
      "const b = `결과로 거르기 ${a}`",
    ].join('\n')
    const kept = stripComments('sample.ts', src)
    const lines = kept.split('\n').flatMap((l, i) => (RETIRED.test(l) ? [i + 1] : []))
    expect(lines).toEqual([4])
    expect(RETIRED.test('필터 해제')).toBe(false)
  })

  it('보는 파일이 맞다 — core 의 화면 글자 · 모듈마다의 화면 글자 · 변경 이력의 말', () => {
    const files = scanned().map((s) => s.file)
    expect(files).toContain('core/locales/ko.ts')
    expect(files).toContain('core/domain/change-words.ts')
    expect(files).toContain('modules/ip-guard/locales/ko.ts')
    expect(files.filter((f) => f.startsWith('modules/')).length, '모듈의 locales 를 읽지 못했다').toBeGreaterThan(10)
    expect(files.every((f) => isScreenWords(f))).toBe(true)
  })

  it('화면 글자 파일의 테스트 아닌 글자에 "거르기" 가 없다 — "필터" 로 쓴다', () => {
    const hits = scanned().flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (RETIRED.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
