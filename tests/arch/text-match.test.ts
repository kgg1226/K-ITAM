import { describe, expect, it } from 'vitest'
import { escapeLike, partText, sameText } from '@/core/infra/text-match'
import { screenSources } from './source-text'

/**
 * 대소문자를 구분하지 않는 조회(rulebook 02-data · 03-decisions 13-437 · 리뷰 R-396).
 * Prisma 는 `mode: 'insensitive'` 의 `equals` · `contains` 를 이스케이프 없는 `ILIKE` 로 만든다 — `_` · `%` 가 와일드카드가 된다.
 * 조건은 `core/infra/text-match.ts` 의 `sameText` · `partText` 로만 만든다. 이 파일 밖에서 `mode: 'insensitive'` 와
 * `contains` · `startsWith` · `endsWith` 를 직접 쓰면 실패한다(주석은 지우고 본다).
 */
const HELPER = 'core/infra/text-match.ts'
const RAW = /mode:\s*['"]insensitive['"]|\b(?:contains|startsWith|endsWith):/

describe('조회 조건은 공용 함수로만 만든다', () => {
  const sources = screenSources((file, raw) => file !== HELPER && (RAW.test(raw) || raw.includes('text-match')))

  it('공용 함수 밖에서 mode insensitive · contains 를 직접 쓰지 않는다', () => {
    const bad = sources.flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (RAW.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : [])),
    )
    expect(bad).toEqual([])
  })

  it('공용 함수를 쓰는 곳이 있다(가드가 빈 목록을 보지 않는다)', () => {
    const uses = sources.filter(({ text }) => /\b(?:sameText|partText)\(/.test(text)).length
    expect(uses).toBeGreaterThanOrEqual(15)
  })
})

describe('공용 함수', () => {
  it('정확히 일치는 in 으로 — 값을 이스케이프하지 않는다', () => {
    expect(sameText('do_yun@example.com')).toEqual({ in: ['do_yun@example.com'], mode: 'insensitive' })
    expect(sameText(['a_b', 'c%d'])).toEqual({ in: ['a_b', 'c%d'], mode: 'insensitive' })
  })

  it('일부 일치는 \\ · % · _ 앞에 \\ 를 붙인다', () => {
    expect(escapeLike('a_b%c\\d')).toBe('a\\_b\\%c\\\\d')
    expect(partText('50%')).toEqual({ contains: '50\\%', mode: 'insensitive' })
    expect(partText('x_y', { caseSensitive: true })).toEqual({ contains: 'x\\_y' })
  })
})
