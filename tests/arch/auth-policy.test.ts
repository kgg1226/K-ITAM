import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { PASSWORD_MIN_LENGTH } from '@/core/domain/access/password'

/**
 * 로그인 · 비밀번호 규칙 절 — R-222(03-decisions 13-272). **정본은 docs/design/07-permissions.md "로그인 · 비밀번호 규칙" 표다.**
 *
 * 그 절은 규칙을 한눈에 보는 자리라 값을 원래 정한 곳에서 가리키기만 한다. 문서가 코드와 어긋나지 않게 두 가지를 본다.
 * 1. "지키는 곳" · "시험" 열에 적힌 파일이 모두 저장소에 있다 — 파일을 옮기거나 지우면 표도 고쳐야 한다
 * 2. 최소 길이 줄의 숫자 = `core/domain/access/password.ts` 의 `PASSWORD_MIN_LENGTH`
 */
const DOC = 'docs/design/07-permissions.md'
const HEAD = '## 로그인 · 비밀번호 규칙'

function section(): string {
  const src = readFileSync(DOC, 'utf8')
  const at = src.indexOf(HEAD)
  expect(at, `${DOC} 에 "${HEAD}" 절이 없다`).toBeGreaterThanOrEqual(0)
  const rest = src.slice(at + HEAD.length)
  const end = rest.search(/\n## /)
  return end < 0 ? rest : rest.slice(0, end)
}

type Row = { item: string; value: string; keepers: string[]; tests: string[] }

function rows(): Row[] {
  const out: Row[] = []
  for (const line of section().split('\n')) {
    if (!line.startsWith('| ') || /^\|\s*-/.test(line) || line.startsWith('| 항목 |')) continue
    const cells = line.split(' | ').map((c) => c.replace(/^\|\s*|\s*\|$/g, '').trim())
    expect(cells, line).toHaveLength(4)
    const paths = (c: string) => [...c.matchAll(/`([^`\s]+\.[a-z]+)`/g)].map((m) => m[1]!)
    out.push({ item: cells[0]!, value: cells[1]!, keepers: paths(cells[2]!), tests: paths(cells[3]!) })
  }
  return out
}

describe('07-permissions "로그인 · 비밀번호 규칙" 표가 코드와 맞는다 (R-222)', () => {
  it('표에 정해진 항목이 모두 있다', () => {
    expect(rows().map((r) => r.item)).toEqual([
      '최소 길이',
      '조합(대소문자 · 숫자 · 특수문자)',
      '흔한 · 유출된 비밀번호 거절',
      '주기적 변경',
      '임시 비밀번호',
      '해시',
      '로그인 시도 제한',
      '세션',
      '최고 관리자 제한',
    ])
  })

  it('"지키는 곳" · "시험" 열의 파일이 모두 저장소에 있다', () => {
    const all = rows().flatMap((r) => [...r.keepers, ...r.tests])
    expect(all.length).toBeGreaterThan(10)
    const missing = all.filter((f) => !existsSync(f))
    expect(missing).toEqual([])
  })

  it('지키는 곳이 있는 줄은 시험도 적혀 있다', () => {
    for (const r of rows()) {
      if (r.keepers.length > 0) expect(r.tests.length, r.item).toBeGreaterThan(0)
    }
  })

  it('최소 길이 줄의 숫자가 PASSWORD_MIN_LENGTH 와 같다', () => {
    const row = rows().find((r) => r.item === '최소 길이')!
    const m = /^(\d+)자/.exec(row.value)
    expect(m, row.value).not.toBeNull()
    expect(Number(m![1])).toBe(PASSWORD_MIN_LENGTH)
    expect(row.keepers).toContain('core/domain/access/password.ts')
  })
})
