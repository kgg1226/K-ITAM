// 배포 절차 번호(step-9-ec2) ↔ 첫날 순서 표(step-9-first-day) 대조 — 03-decisions 13-334 · 리뷰 R-282.
// step-9-ec2 에 번호 줄을 더하는 PR 이 first-day 의 구분 표 · 개수를 함께 고치지 않으면 여기서 막는다(2026-12-22 6-18 · 6-19 · 6-20 누락 사례).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', '..')
const EC2 = readFileSync(join(ROOT, 'docs/implementation/step-9-ec2.md'), 'utf8')
const DAY = readFileSync(join(ROOT, 'docs/implementation/step-9-first-day.md'), 'utf8')

/** 표 줄 첫 칸의 번호(n-n). "1-5 (뒷부분)" 처럼 덧말이 붙어도 번호만 */
const NUM = /^\| (\d+-\d+)\b/
const ec2Numbers = [...new Set(EC2.split('\n').map((l) => NUM.exec(l)?.[1]).filter((n): n is string => !!n))]

/** "## 제목 (n)" 절의 표 줄 — 다음 "## " 까지 */
function section(title: string): { count: number; rows: string[] } {
  const lines = DAY.split('\n')
  const at = lines.findIndex((l) => l.startsWith(`## ${title} (`))
  expect(at, `first-day 에 "## ${title} (n)" 절이 없다`).toBeGreaterThan(-1)
  const count = Number(/\((\d+)\)\s*$/.exec(lines[at]!)?.[1])
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '))
  const rows = lines.slice(at + 1, end === -1 ? undefined : end).filter((l) => l.startsWith('| ') && !/^\| #|^\|---/.test(l))
  return { count, rows }
}
const listed = (label: string): string[] => {
  const line = DAY.split('\n').find((l) => l.startsWith(`- ${label} 번호:`))
  expect(line, `first-day 에 "- ${label} 번호:" 줄이 없다`).toBeDefined()
  return [...line!.matchAll(/`(\d+-\d+)`/g)].map((m) => m[1]!)
}

const TABLES = ['첫날 필수', '첫 주 안 — 실제 데이터를 넣기 전', '나중 — 첫 운영 달 안'] as const
const SHORT: Record<(typeof TABLES)[number], string> = { '첫날 필수': '첫날 필수', '첫 주 안 — 실제 데이터를 넣기 전': '첫 주 안', '나중 — 첫 운영 달 안': '나중' }

describe('step-9-ec2 번호 ↔ step-9-first-day 구분 표 (13-334 · 리뷰 R-282)', () => {
  it('step-9-ec2 의 번호를 읽었다 — 1 ~ 7단계', () => {
    expect(ec2Numbers.length).toBeGreaterThan(40)
    expect(new Set(ec2Numbers.map((n) => n.split('-')[0]))).toEqual(new Set(['1', '2', '3', '4', '5', '6', '7']))
  })

  it('① step-9-ec2 의 번호는 모두 구분 표 셋 또는 확인만 · 없앰 목록에 있다', () => {
    const placed = new Set([
      ...TABLES.flatMap((t) => section(t).rows.map((r) => NUM.exec(r)?.[1]).filter((n): n is string => !!n)),
      ...listed('할 일 없음(확인만)'),
      ...listed('없앰'),
    ])
    const missing = ec2Numbers.filter((n) => !placed.has(n))
    expect(missing, `step-9-first-day 에 빠진 번호: ${missing.join(' · ')} — 구분 표에 넣고 개수를 고친다`).toEqual([])
    // 거꾸로 — first-day 에만 있는 번호(지워진 줄)도 없다
    const extra = [...placed].filter((n) => !ec2Numbers.includes(n))
    expect(extra, `step-9-ec2 에 없는 번호: ${extra.join(' · ')}`).toEqual([])
  })

  it('② 구분 표 제목 괄호의 개수 = 그 표의 줄 수', () => {
    for (const t of TABLES) {
      const { count, rows } = section(t)
      expect(rows.length, `"${t}" 제목은 (${count}) 인데 줄은 ${rows.length}`).toBe(count)
    }
  })

  it('③ "항목 수" 표의 개수 = 구분 표 제목 개수 · 확인만 · 없앰 목록 개수', () => {
    const lines = DAY.split('\n')
    const at = lines.indexOf('## 항목 수')
    const end = lines.findIndex((l, i) => i > at && l.startsWith('## '))
    const table = new Map(lines.slice(at, end).filter((l) => /^\| [^#-]/.test(l) && !l.startsWith('| 구분')).map((l) => {
      const c = l.split('|').map((x) => x.trim())
      return [c[1]!, Number(c[2])] as const
    }))
    for (const t of TABLES) expect(table.get(SHORT[t]), `"항목 수" 표의 ${SHORT[t]}`).toBe(section(t).count)
    expect(table.get('할 일 없음(확인만)')).toBe(listed('할 일 없음(확인만)').length)
    expect(table.get('없앰(접속 방식 답)')).toBe(listed('없앰').length)
    // 본문의 "번호 붙은 항목은 n개다" 도 step-9-ec2 와 같다
    expect(Number(/번호 붙은 항목은 (\d+)개다/.exec(DAY)?.[1])).toBe(ec2Numbers.length)
  })
})
