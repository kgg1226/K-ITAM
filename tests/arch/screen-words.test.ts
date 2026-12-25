import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screenSources, stripComments } from './source-text'

/**
 * 화면 파일에 한국어 문구를 직접 쓰지 않는다(rulebook 04-ui "라벨", 03-decisions 13-294 · 리뷰 R-248).
 * `app` · `core` · `modules` 의 `.tsx`(시험 · `locales` 밖)에서 주석이 아닌 곳의 한글을 찾는다. aria-label · title · placeholder 도 문구다.
 * 예외는 둘 — 개발자에게만 보이는 로그(`log.*`)와 내부 오류 문장(`throw new Error`)이 있는 줄.
 *
 * 주석은 TypeScript 파서로 지운다(`source-text.ts`). **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 보는 파일이 없으면 빨갛다.
 */

const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/
const DEV_ONLY = /\blog\.(trace|debug|info|warn|error|fatal)\(|throw new Error\(/

const isScreenFile = (file: string) => file.endsWith('.tsx') && !/\/locales\//.test(file)

/** 주석을 지운 글에서 한글이 남은 줄 번호 — 예외 줄은 뺀다 */
function hangulLines(file: string, text: string): number[] {
  return stripComments(file, text).split('\n').flatMap((l, i) => (HANGUL.test(l) && !DEV_ONLY.test(l) ? [i + 1] : []))
}

describe('화면 파일에 한국어 문구가 없다(13-294 · R-248)', () => {
  it('읽는 법부터 — 글자 · 속성 · JSX 글의 한글은 잡고, 주석 · 로그 · 내부 오류는 잡지 않는다', () => {
    const src = [
      "// 주석의 한글",
      "/** 문서 주석의 한글 */",
      "const a = '저장'",
      "const b = <p aria-label=\"주 메뉴\">x</p>",
      "const c = <p>{/* JSX 주석 */}변경</p>",
      "log.warn('개발자만 보는 로그')",
      "throw new Error('내부 오류 문장')",
      "const d = ko.save",
      "const e = <input placeholder=\"이름\" title={`${n}건`} />",
    ].join('\n')
    expect(hangulLines('sample.tsx', src)).toEqual([3, 4, 5, 9])
  })

  it('옮긴 문구를 다시 쓰면 잡는다 — 변경 이력 화면의 "모두 보기"', () => {
    const file = 'app/[locale]/settings/changes/page.tsx'
    const text = readFileSync(join(process.cwd(), file), 'utf8')
    expect(text).toContain('{w.showAll}')
    expect(hangulLines(file, text)).toEqual([])
    expect(hangulLines(file, text.replace('{w.showAll}', '모두 보기')).length).toBe(1)
  })

  it('화면 파일의 한글이 locales 에 있다', () => {
    const files = screenSources().filter((s) => isScreenFile(s.file))
    expect(files.length).toBeGreaterThan(100)
    const bad = files.flatMap((s) =>
      s.text.split('\n').flatMap((l, i) => (HANGUL.test(l) && !DEV_ONLY.test(l) ? [`${s.file}:${i + 1}`] : [])))
    expect(bad).toEqual([])
  })
})
