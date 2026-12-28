import { describe, expect, it } from 'vitest'
import { screenSources, stripComments } from './source-text'

/**
 * 안내문 · 빈 화면 문구 · 오류 · 알림 제목은 합쇼체로 끝낸다(rulebook 04-ui "문구", 03-decisions 13-160 ① · 리뷰 R-67).
 * "~하세요 · ~해 주세요"(해요체)가 `modules/` · `core/` 의 테스트 아닌 `.ts` · `.tsx` 글자에 없다 — "~하십시오" 로 쓴다.
 *
 * 주석은 보지 않는다(TypeScript 파서로 가른다 — `source-text.ts`). 사람이 쓴 글을 흉내 낸 테스트 데이터는
 * 테스트 파일에 있으므로 보지 않는다(`core/domain/report-flags.test.ts` 등).
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 보는 파일이 없으면 빨갛다.
 */

const HAEYO = /세요/

/** `modules/` · `core/` 만 본다(R-67 완료 조건). `app/` 은 지금 해요체가 없고 이 가드의 범위 밖이다 */
const scanned = () => screenSources().filter((s) => s.file.startsWith('core/') || s.file.startsWith('modules/'))

describe('해요체로 끝나는 말이 없다(R-67)', () => {
  it('읽는 법부터 — 글자의 "세요" 는 잡고, 주석 · 문서 주석의 "세요" 는 잡지 않는다', () => {
    const src = [
      "// 새로 불러온 뒤 다시 하세요(주석)",
      "/** 문서 주석의 확인하세요 */",
      "const a = '주석 밖 글자'",
      "const b = `템플릿 ${a} 확인하세요`",
    ].join('\n')
    const kept = stripComments('sample.ts', src)
    const lines = kept.split('\n').flatMap((l, i) => (HAEYO.test(l) ? [i + 1] : []))
    expect(lines).toEqual([4])
    expect(HAEYO.test(stripComments('sample.tsx', 'const x = <p>시작하세요.</p>'))).toBe(true)
    expect(HAEYO.test('다시 저장하십시오.')).toBe(false)
  })

  it('modules · core 의 테스트 아닌 .ts · .tsx 에 "세요" 가 없다', () => {
    const sources = scanned()
    expect(sources.length).toBeGreaterThan(100)
    expect(sources.some((s) => s.file.startsWith('core/'))).toBe(true)
    expect(sources.some((s) => s.file.startsWith('modules/'))).toBe(true)
    expect(sources.every((s) => !/\.test\.tsx?$/.test(s.file))).toBe(true)

    const hits = sources.flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (HAEYO.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
