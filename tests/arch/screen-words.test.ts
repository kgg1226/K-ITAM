import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screenSources, stripComments } from './source-text'

/**
 * 화면 파일에 한국어 문구를 직접 쓰지 않는다(rulebook 04-ui "라벨", 03-decisions 13-294 · 리뷰 R-248).
 * `app` · `core` · `modules` 의 `.tsx`(테스트 · `locales` 밖)에서 주석이 아닌 곳의 한글을 찾는다. aria-label · title · placeholder 도 문구다.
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

/**
 * 화면 글에 설계 문서 번호를 넣지 않는다(2026-12-26 운영자 지적 — "처음 보는 운영자가 설명 없이 뜻을 아는가", 06-glossary v4.9).
 * `03-flows 11` · `13-279` · `R-34` 같은 번호는 개발 문서의 말이다. 화면 · 알림 · 오류 · 내보내기 글자(`app` · `core` · `modules` 의
 * `.ts` · `.tsx`, 주석 밖)에 있으면 실패한다.
 */
const DOC_REF = /\b0\d-(?:overview|data-model|flows|architecture|operations|tech-choices|permissions|cloud|structure|data|service|ui|test|glossary|pitfalls|decisions)\b|(?<![\w-])13-\d{2,3}(?![\w-])|(?<![\w-])R-\d{1,3}(?![\w-])/

describe('화면 글에 설계 문서 번호가 없다(2026-12-26)', () => {
  it('읽는 법부터 — 문서 번호는 잡고, 날짜 · 버전 · 코드는 잡지 않는다', () => {
    expect(DOC_REF.test("'기록은 쌓입니다(03-flows 11)'")).toBe(true)
    expect(DOC_REF.test("'R-34 계약 개월 수로'")).toBe(true)
    expect(DOC_REF.test("'13-279 기준'")).toBe(true)
    expect(DOC_REF.test("'2026-12-26' · 'v0.2.0' · 'ISO-8601' · 'UTF-8'")).toBe(false)
  })

  it('화면 글에 없다', () => {
    const bad = screenSources().flatMap((s) =>
      s.text.split('\n').flatMap((l, i) => (/[가-힣]/.test(l) && DOC_REF.test(l) && !DEV_ONLY.test(l) ? [`${s.file}:${i + 1}`] : [])))
    expect(bad).toEqual([])
  })
})

/**
 * 대시보드에서 삭제한 두 구획의 이름이 화면 글에 남지 않는다(03-decisions 13-393 ① · 리뷰 R-337). 재무 개요의 줄은 비용·계약 탭이,
 * 이번 달에 셀 비용 표는 비교 탭의 "이번 달 비용의 산출 근거" 가 대신한다. `app` · `core` · `modules` 의 주석 밖 글자에서 찾는다.
 */
const GONE = /재무 개요|이번 달에 셀 비용/

describe('삭제한 대시보드 구획의 이름이 화면 글에 없다(R-337)', () => {
  it('화면 글에 없다', () => {
    const bad = screenSources().flatMap((s) => s.text.split('\n').flatMap((l, i) => (GONE.test(l) ? [`${s.file}:${i + 1}`] : [])))
    expect(bad).toEqual([])
  })
})
