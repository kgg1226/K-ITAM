import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AUTH_DEFAULT_LIMIT, BURST_LIMIT, BURST_WINDOW_MS, CHANGE_PASSWORD_LIMIT, COMPANY_SIGN_IN_LIMIT, SIGN_IN_LIMIT, type Limit,
} from '@/core/domain/access/limits'
import { readDoc } from './doc-text'

/**
 * 로그인 속도 값 — R-9. **정본은 docs/design/03-flows.md 1절 "로그인 속도" 의 표다.**
 *
 * 단계 1 골격부터 `rateLimit { window: 10, max: 20 }` 이 근거 없이 있었고, `customRules` 가 없어
 * 로그인이 실제로 몇 회인지 코드만 읽어서는 알 수 없었다 — 라이브러리의 경로 기본값(10초 3회)이
 * 조용히 이기고 있었다. 심사에서 "로그인 시도 제한이 어떻게 됩니까" 에 코드를 가리킬 수 없었다.
 *
 * 그래서 세 가지를 본다.
 * 1. 문서 표의 숫자 = `core/domain/access/limits.ts` 의 값
 * 2. `lib/auth.ts` 가 그 상수로 경로마다 규칙을 명시한다 — 숫자를 다시 적지 않는다
 * 3. proxy 가 버스트를 `isBurst()`(3회 **이상**)로 판정한다
 */

const ROOT = process.cwd()
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8')
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')

type Row = { key: string; windowSec: number; max: number }

/** 03-flows 1절 "로그인 속도" 표. 첫 칸이 자리, 둘째 칸이 창(N초), 셋째 칸이 횟수. */
function declared(): Map<string, Row> {
  const md = readDoc('docs/design/03-flows.md')
  const section = /### 로그인 속도[^\n]*\n([\s\S]*?)\n(?:#{2,3} |\*\*|출처 IP)/.exec(md)
  if (!section) throw new Error('03-flows.md 에서 "로그인 속도" 절을 찾지 못했다')
  const out = new Map<string, Row>()
  for (const line of section[1]!.split('\n')) {
    const cells = line.split('|').map((c) => c.trim())
    if (cells.length < 5 || /^-+$/.test(cells[1]!) || cells[1] === '자리') continue
    const win = /^(\d+)\s*초$/.exec(cells[2]!)
    const max = /^(\d+)/.exec(cells[3]!)
    if (!win || !max) throw new Error(`"로그인 속도" 표의 행을 읽지 못했다: ${line}`)
    const key = cells[1]!.replace(/`/g, '')
    out.set(key, { key, windowSec: Number(win[1]), max: Number(max[1]) })
  }
  return out
}

const asRow = (l: Limit) => ({ windowSec: l.window, max: l.max })

describe('로그인 속도 값은 03-flows 의 표와 같다 (R-9)', () => {
  const rows = declared()

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect([...rows.keys()].sort()).toEqual(['/change-password', '/sign-in/email', '/sign-in/social', '그 밖의 인증 api', '버스트'].sort())
  })

  it('코드의 값이 문서 표의 숫자와 같다 — 한쪽만 고치면 빨갛다', () => {
    const pick = (k: string) => {
      const r = rows.get(k)!
      return { windowSec: r.windowSec, max: r.max }
    }
    expect(asRow(SIGN_IN_LIMIT), '/sign-in/email').toEqual(pick('/sign-in/email'))
    expect(asRow(CHANGE_PASSWORD_LIMIT), '/change-password').toEqual(pick('/change-password'))
    expect(asRow(COMPANY_SIGN_IN_LIMIT), '/sign-in/social').toEqual(pick('/sign-in/social'))
    expect(asRow(AUTH_DEFAULT_LIMIT), '그 밖의 인증 api').toEqual(pick('그 밖의 인증 api'))
    expect({ windowSec: BURST_WINDOW_MS / 1000, max: BURST_LIMIT }, '버스트').toEqual(pick('버스트'))
  })

  it('lib/auth.ts 는 경로마다 그 상수로 명시한다 — 라이브러리 기본값에 기대지 않는다 (07-pitfalls 53)', () => {
    const src = stripComments(read('lib/auth.ts'))
    const block = /rateLimit\s*:\s*\{([\s\S]*?)\n\s{2}\},/.exec(src)?.[1]
    expect(block, 'lib/auth.ts 에서 rateLimit 블록을 못 찾았다').toBeTruthy()
    expect(block).toMatch(/window\s*:\s*AUTH_DEFAULT_LIMIT\.window/)
    expect(block).toMatch(/max\s*:\s*AUTH_DEFAULT_LIMIT\.max/)
    expect(block).toMatch(/customRules\s*:\s*\{/)
    expect(block).toMatch(/['"]\/sign-in\/email['"]\s*:\s*SIGN_IN_LIMIT/)
    expect(block).toMatch(/['"]\/change-password['"]\s*:\s*CHANGE_PASSWORD_LIMIT/)
    expect(block).toMatch(/['"]\/sign-in\/social['"]\s*:\s*COMPANY_SIGN_IN_LIMIT/)
    // 숫자를 다시 적으면 문서와 맞춰 보는 값과 실제 값이 갈린다
    expect(block!.replace(/\b\w+_LIMIT\b/g, ''), 'rateLimit 안에 숫자를 직접 적었다').not.toMatch(/\b\d+\b/)
  })

  it('proxy 는 버스트를 isBurst() 로 판정한다 — "3회 이상" 을 "초과" 로 읽지 않게', () => {
    const src = stripComments(read('proxy.ts'))
    expect(src).toMatch(/isBurst\(\s*n\s*\)/)
    expect(src, 'proxy 가 BURST_LIMIT 와 직접 비교한다').not.toMatch(/BURST_LIMIT/)
  })
})
