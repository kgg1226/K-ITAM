import { describe, expect, it } from 'vitest'
import { screenSources } from './source-text'

/**
 * 입력 글자의 정규화는 정해진 네 위치에서만(rulebook 03-service "입력 글자의 정규화", 03-decisions 13-436 · 리뷰 R-395).
 * `core/domain/text-normalize.ts` 의 함수를 표에 없는 파일이 부르거나, 파일 이름을 따로 정리하거나(`split(/[\\/]/)`),
 * 저장 값을 `normalize()` 로 직접 바꾸면 실패한다. 판정용 비교의 NFKC(`unlisted-apps.ts` · `report-flags.ts`)는 예외다.
 */
const HELPER = 'core/domain/text-normalize.ts'
const CALLERS: Record<string, readonly string[]> = {
  normalizeText: ['core/domain/multi-filter.ts', 'core/domain/csv/parse.ts'],
  normalizeJson: ['core/http/respond.ts'],
}
const NFKC_ONLY = ['modules/account/unlisted-apps.ts', 'core/domain/report-flags.ts']

describe('입력 글자의 정규화 위치', () => {
  const sources = screenSources((file, raw) => file !== HELPER && /normalize|split\(\/\[\\\\\/\]\/\)/.test(raw))

  it('normalizeText · normalizeJson 은 표의 위치에서만 부른다', () => {
    const bad = sources.flatMap(({ file, text }) =>
      Object.entries(CALLERS).flatMap(([fn, allowed]) =>
        new RegExp(`\\b${fn}\\(`).test(text) && !allowed.includes(file) ? [`${file} ${fn}`] : [],
      ),
    )
    expect(bad).toEqual([])
  })

  it('표의 위치가 실제로 부른다', () => {
    const missing = Object.entries(CALLERS).flatMap(([fn, allowed]) =>
      allowed.filter((file) => !sources.some((s) => s.file === file && new RegExp(`\\b${fn}\\(`).test(s.text))).map((f) => `${f} ${fn}`),
    )
    expect(missing).toEqual([])
  })

  it('파일 이름을 따로 정리하지 않는다 — cleanFileName 하나', () => {
    const bad = sources.filter(({ text }) => /split\(\/\[\\\\\/\]\/\)/.test(text)).map((s) => s.file)
    expect(bad).toEqual([])
  })

  it('normalize() 를 직접 쓰는 곳은 판정용 NFKC 뿐이다', () => {
    const bad = sources.flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => {
        const m = /\.normalize\(\s*(['"]\w+['"])?\s*\)/.exec(line)
        if (!m) return []
        return NFKC_ONLY.includes(file) && /NFK[CD]/.test(m[1] ?? '') ? [] : [`${file}:${i + 1} ${line.trim()}`]
      }),
    )
    expect(bad).toEqual([])
  })
})
