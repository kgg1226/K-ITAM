import { describe, expect, it } from 'vitest'
import { screenSources, stripComments, type Source } from './source-text'

/**
 * 남은 날 · 갱신 창(03-decisions 13-68 · 13-103 · 13-104, 리뷰 R-49).
 *
 * - 남은 날은 사건의 말을 앞에 적는다 — "갱신 31일 전" · "만료 3일 지남". **"D-31" · "D+3" 꼴을 화면 글자로 만들지 않는다.**
 *   사람이 보는 글자는 `core/domain/day.ts` 의 `daysLeftText` 하나가 만든다. 06-glossary "쓰지 않는 말" 표는 한글 낱말만 받아
 *   이 꼴을 그 표에 넣을 수 없다 — 그래서 따로 본다.
 * - 갱신 임박의 날 수는 `RENEW_SOON_DAYS` 하나다. 갱신 목록(`listRenewals` · `countRenewals`)에 날 수를 **숫자로** 넘기지 않는다 —
 *   60 이 일곱 곳에 따로 있어 한 곳만 바뀌는 일이 생겼다. 급한 일의 창(오늘 할 일 30일)도 이름 붙은 상수로 넘긴다.
 * 주석은 지우고 읽는다(`stripComments`).
 */

/** "D-31" · "D+3" 을 만드는 글자 — 템플릿 `D-${…}` · 따옴표 안의 "D-" 숫자 · `'D-' +` */
const DDAY = /D[-+]\$\{|['"`]D[-+]\d|['"`]D[-+]['"`]\s*\+/g
/** 갱신 목록에 숫자로 넘긴 날 수 — `listRenewals(ctx, 60)` */
const LITERAL_WINDOW = /\b(listRenewals|countRenewals)\(\s*[^,()]+,\s*\d+\s*\)/g
/** 갱신 임박 상수를 새로 정의한 곳 */
const DEFINE = /\bconst\s+RENEW_SOON_DAYS\s*=/g

function find(sources: Source[], re: RegExp): string[] {
  const out: string[] = []
  for (const s of sources) {
    for (const m of s.text.matchAll(re)) {
      const line = s.text.slice(0, m.index).split('\n').length
      out.push(`${s.file}:${line} — ${m[0]}`)
    }
  }
  return out
}

describe('남은 날 · 갱신 창 — "D-n" 꼴이 없고, 갱신 창은 상수 하나(리뷰 R-49)', () => {
  const sources = screenSources()

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(sources.length, '읽은 파일이 너무 적다').toBeGreaterThan(200)
    // 바꾼 뒤의 말을 만드는 곳이 읽은 글자에 있어야 한다 — 없으면 이 가드가 그 파일을 못 읽고 있다
    expect(find(sources, /\bdaysLeftText\(/g).length).toBeGreaterThan(5)
    expect(find(sources, /\bRENEW_SOON_DAYS\b/g).length).toBeGreaterThan(3)
  })

  it('화면 글자에 "D-n" · "D+n" 을 만드는 곳이 없다(13-104)', () => {
    expect(find(sources, DDAY)).toEqual([])
  })

  it('갱신 목록에 날 수를 숫자로 넘기는 곳이 없다 · RENEW_SOON_DAYS 는 core/domain/day.ts 하나(13-103)', () => {
    expect(find(sources, LITERAL_WINDOW)).toEqual([])
    expect(find(sources, DEFINE).map((x) => x.split(':')[0])).toEqual(['core/domain/day.ts'])
  })

  it('검사가 일한다 — 예전 꼴을 잡고, 주석은 보지 않는다', () => {
    const sample: Source[] = [{
      file: 'sample.tsx',
      text: stripComments('sample.tsx', [
        'const a = `D-${days}`',
        "const b = 'D+3'",
        "const c = 'D-' + days",
        'listRenewals(ctx, 60)',
        '// listRenewals(ctx, 90) · `D-${n}` 는 주석이라 보지 않는다',
        'listRenewals(ctx, RENEW_SOON_DAYS)',
        "const d = daysLeftText(ko.dayEvent.renew, days)",
      ].join('\n')),
    }]
    expect(find(sample, DDAY)).toEqual(['sample.tsx:1 — D-${', "sample.tsx:2 — 'D+3", "sample.tsx:3 — 'D-' +"])
    expect(find(sample, LITERAL_WINDOW)).toEqual(['sample.tsx:4 — listRenewals(ctx, 60)'])
  })

  it('무상 수리 만료는 오래 지나도 "n일 지남" — "무상 수리 끝남" 으로 바꾸는 곳이 없다(13-409 · 리뷰 R-362)', () => {
    expect(find(sources, /무상 수리 끝남/g)).toEqual([])
    expect(find(sources, /\blongPast\b/g)).toEqual([])
  })
})
