import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 손으로 쓴 마이그레이션의 시각 칸 — rulebook 02-data "기본값", 07-pitfalls 46.
 *
 * 스키마의 `DateTime` 은 `timestamp(3)` 이다. SQL 에만 `timestamptz` 를 쓰면 다음 `migrate dev` 가
 * 되돌리는 ALTER 를 **남의 마이그레이션에** 끼워 넣는다. 5-A 에서 한 번 겪고 문서에 적었는데,
 * 같은 단계 4 의 두 칸(`contract.archived_at` · `fx_rate.collected_at`)이 단계 6 까지 남아 있었다.
 * 적어 둔 규칙은 가드가 아니다.
 *
 * 이미 적용된 마이그레이션은 고칠 수 없으므로 **뒤에 정정이 있으면** 통과로 본다. 정정은
 * `USING ... AT TIME ZONE 'UTC'` 를 적어야 한다 — 생략하면 세션 TimeZone 으로 바뀌어
 * 서울 시간대 DB 에서 값이 9시간 밀린다.
 */

const DIR = join(process.cwd(), 'prisma/migrations')
const TZ = String.raw`(?:TIMESTAMPTZ|TIMESTAMP\s*(?:\(\d\))?\s+WITH\s+TIME\s+ZONE)`

type Col = { table: string; column: string; at: string }

function migrations(): { name: string; sql: string }[] {
  return readdirSync(DIR)
    .filter((n) => statSync(join(DIR, n)).isDirectory())
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(DIR, name, 'migration.sql'), 'utf8') }))
}

/** 이 SQL 이 timestamptz 로 만들거나 바꾼 칸. 주석 줄은 뺀다. */
function tzColumns(name: string, raw: string): Col[] {
  const sql = raw.replace(/--[^\n]*/g, '')
  const out: Col[] = []
  for (const m of sql.matchAll(/CREATE TABLE\s+"(\w+)"\s*\(([\s\S]*?)\n\);/gi)) {
    for (const c of m[2]!.matchAll(new RegExp(String.raw`"(\w+)"\s+${TZ}`, 'gi'))) {
      out.push({ table: m[1]!, column: c[1]!, at: name })
    }
  }
  const alter = new RegExp(
    String.raw`ALTER TABLE\s+"(\w+)"\s+(?:ADD COLUMN\s+"(\w+)"\s+|ALTER COLUMN\s+"(\w+)"\s+(?:SET DATA\s+)?TYPE\s+)${TZ}`,
    'gi',
  )
  for (const m of sql.matchAll(alter)) out.push({ table: m[1]!, column: (m[2] ?? m[3])!, at: name })
  return out
}

/** 뒤의 마이그레이션이 이 칸을 timestamp(3) 로, UTC 를 명시해 되돌렸는가. */
function fixedLater(col: Col, all: { name: string; sql: string }[]): 'ok' | 'none' | 'no-using' {
  const re = new RegExp(
    String.raw`ALTER TABLE\s+"${col.table}"\s+ALTER COLUMN\s+"${col.column}"\s+(?:SET DATA\s+)?TYPE\s+TIMESTAMP\(3\)([^;]*);`,
    'i',
  )
  let found: 'none' | 'no-using' = 'none'
  for (const m of all.filter((x) => x.name > col.at)) {
    const hit = re.exec(m.sql.replace(/--[^\n]*/g, ''))
    if (!hit) continue
    if (/USING\s+"?\w+"?\s+AT TIME ZONE\s+'UTC'/i.test(hit[1]!)) return 'ok'
    found = 'no-using'
  }
  return found
}

describe('마이그레이션의 시각 칸은 timestamp(3) 이다 — timestamptz 는 다음 migrate dev 가 되돌린다', () => {
  const all = migrations()
  const cols = all.flatMap((m) => tzColumns(m.name, m.sql))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(all.length, '마이그레이션 폴더를 못 읽었다').toBeGreaterThan(10)
    // 단계 4 의 두 칸이 실제로 잡혀야 정규식이 맞다(07-pitfalls 41).
    const seen = cols.map((c) => `${c.table}.${c.column}`)
    expect(seen).toContain('contract.archived_at')
    expect(seen).toContain('fx_rate.collected_at')
  })

  it('timestamptz 로 만든 칸은 뒤에서 UTC 를 명시해 timestamp(3) 로 정정되어 있다', () => {
    const bad: string[] = []
    for (const c of cols) {
      const r = fixedLater(c, all)
      if (r === 'none') bad.push(`${c.at}: ${c.table}.${c.column} 가 timestamptz 다 — 스키마의 DateTime 과 어긋난다`)
      if (r === 'no-using') bad.push(`${c.table}.${c.column}: 정정 ALTER 에 USING ... AT TIME ZONE 'UTC' 가 없다 — 세션 시간대만큼 값이 밀린다`)
    }
    expect(bad).toEqual([])
  })
})
