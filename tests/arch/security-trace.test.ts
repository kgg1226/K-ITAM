import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { readDoc } from './doc-text'

/**
 * 보안 요구사항 추적표 — R-247(03-decisions 13-293). **정본은 docs/design/07-permissions.md "보안 요구사항 추적표" 절이다.**
 *
 * 표가 코드와 어긋나지 않게 본다.
 * 1. 표의 백틱 경로(`a/b.ts` 꼴)가 모두 저장소에 있다 — 파일을 옮기거나 지우면 표도 고쳐야 한다
 * 2. CLAUDE.md 절대 규칙 1 ~ 10 이 모두 줄로 있고, 그 수가 CLAUDE.md 의 절대 규칙 수와 같다
 * 3. 줄마다 테스트 파일이 하나 이상이고, 그 파일은 테스트다(`*.test.ts` · `*.spec.ts`)
 */
const DOC = 'docs/design/07-permissions.md'
const HEAD = '## 보안 요구사항 추적표'

export type TraceRow = { req: string; defined: string[]; keepers: string[]; tests: string[] }

export function sectionOf(src: string): string {
  const at = src.indexOf(HEAD)
  if (at < 0) return ''
  const rest = src.slice(at + HEAD.length)
  const end = rest.search(/\n## /)
  return end < 0 ? rest : rest.slice(0, end)
}

const paths = (cell: string) => [...cell.matchAll(/`([^`\s]+\/[^`\s]*|[A-Za-z0-9._-]+\.(?:md|ts))`/g)].map((m) => m[1]!)

export function rowsOf(section: string): TraceRow[] {
  const out: TraceRow[] = []
  for (const line of section.split('\n')) {
    if (!line.startsWith('| ') || line.startsWith('| 요구사항') || line.startsWith('|---')) continue
    const c = line.split(' | ').map((x) => x.replace(/^\|\s*|\s*\|$/g, '').trim())
    if (c.length < 4) continue
    out.push({ req: c[0]!, defined: paths(c[1]!), keepers: paths(c[2]!), tests: paths(c[3]!) })
  }
  return out
}

export function problems(rows: TraceRow[], exists: (p: string) => boolean, ruleCount: number): string[] {
  const bad: string[] = []
  for (let n = 1; n <= ruleCount; n++) {
    if (!rows.some((r) => r.req.startsWith(`절대 규칙 ${n} —`))) bad.push(`절대 규칙 ${n} 줄 없음`)
  }
  for (const r of rows) {
    if (r.tests.length === 0) bad.push(`${r.req.slice(0, 20)} — 테스트 파일 없음`)
    for (const t of r.tests) if (!/\.(test|spec)\.ts$/.test(t)) bad.push(`${t} — 테스트 파일이 아님`)
    for (const p of [...r.defined, ...r.keepers, ...r.tests]) if (!exists(p)) bad.push(`${p} — 저장소에 없음`)
  }
  return bad
}

/** CLAUDE.md "## 절대 규칙" 아래 번호 줄의 수 */
function ruleCount(): number {
  const src = readFileSync('CLAUDE.md', 'utf8')
  const at = src.indexOf('## 절대 규칙')
  const rest = src.slice(at, at + src.slice(at + 3).search(/\n## /) + 3)
  return [...rest.matchAll(/^\d+\.\s/gm)].length
}

describe('07-permissions "보안 요구사항 추적표" 가 저장소와 맞는다 (R-247)', () => {
  const rows = rowsOf(sectionOf(readDoc(DOC)))

  it('가드가 빈 것을 보고 있지 않다 — 표 줄과 절대 규칙을 읽었다', () => {
    expect(rows.length).toBeGreaterThanOrEqual(10)
    expect(ruleCount()).toBe(10)
  })

  it('절대 규칙이 모두 줄로 있고, 줄마다 있는 테스트 파일이 하나 이상이며, 적은 경로가 모두 있다', () => {
    expect(problems(rows, existsSync, ruleCount())).toEqual([])
  })

  it('검사가 일한다 — 줄 하나를 지운 표 · 없는 파일을 적은 표 · 테스트 칸이 빈 표를 잡는다', () => {
    const without7 = rows.filter((r) => !r.req.startsWith('절대 규칙 7 —'))
    expect(problems(without7, existsSync, 10)).toEqual(['절대 규칙 7 줄 없음'])
    const ghost = rows.map((r, i) => (i === 0 ? { ...r, tests: [...r.tests, 'tests/arch/no-such.test.ts'] } : r))
    expect(problems(ghost, existsSync, 10)).toEqual(['tests/arch/no-such.test.ts — 저장소에 없음'])
    const empty = rows.map((r, i) => (i === 0 ? { ...r, tests: [] } : r))
    expect(problems(empty, existsSync, 10)).toEqual([`${rows[0]!.req.slice(0, 20)} — 테스트 파일 없음`])
  })
})
