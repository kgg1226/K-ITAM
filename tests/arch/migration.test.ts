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

/**
 * 이름 변경은 삭제와 같다 — design 05-operations "배포", 07-pitfalls 70 (리뷰 13 R-19).
 *
 * 표·칸·enum 값의 이름을 한 번에 바꾸면 옛 이름이 사라져 구 이미지가 새 스키마에서 돌지 못한다.
 * 운영 DB 가 생기기 전에는 되돌릴 구 이미지가 없어 그렇게 바꿨다(아래 셋). **EC2 에 실제 데이터가
 * 들어간 뒤에는 두 번에 나눈다** — 1차에 새 이름을 더하고, 안정된 뒤 2차에 옛 이름을 지운다.
 *
 * 두 번에 나눈 이름 변경에는 `RENAME` 이 없다(더하고 지운다). 그래서 이 문장이 든 마이그레이션은
 * 아래 목록에 있는 것뿐이어야 한다. 넷째가 생기면 실패한다 — 운영 전인지 뒤인지는 사람이 답한다.
 * 제약·인덱스의 이름 변경(`RENAME CONSTRAINT` · `ALTER INDEX … RENAME TO`)은 보지 않는다. 앱이 그 이름으로 읽지 않는다.
 */
const RENAMED_BEFORE_PRODUCTION: Record<string, string> = {
  '20261105070000_plan_rename_and_guards': '표 license_tier → license_plan, 칸 tier_id → plan_id, enum 값 여섯을 대문자로',
  '20261108134220_attachment_file_key': '칸 attachment.s3_key → file_key',
  '20261113095500_names_carry_meaning': 'enum 값 셋 · 칸 둘 — rulebook 06-glossary "바꾼 이름"',
}

/** 이 SQL 이 표·칸·enum 값의 이름을 바꾸는 문장. 주석 줄은 뺀다. */
function renames(raw: string): string[] {
  const sql = raw.replace(/--[^\n]*/g, '')
  const re = /ALTER\s+TABLE\s+(?:ONLY\s+)?"?\w+"?\s+RENAME\s+(?:COLUMN\s+"?\w+"?\s+TO|TO)\s+"?\w+"?|ALTER\s+TYPE\s+"?\w+"?\s+RENAME\s+(?:VALUE\s+'[^']*'\s+TO\s+'[^']*'|TO\s+"?\w+"?)/gi
  return [...sql.matchAll(re)].map((m) => m[0].replace(/\s+/g, ' '))
}

describe('이름을 바꾸는 마이그레이션은 운영 전의 것뿐이다 — 운영 뒤에는 두 번에 나눈다', () => {
  const found = migrations().map((m) => ({ name: m.name, hits: renames(m.sql) })).filter((m) => m.hits.length > 0)

  it('가드가 빈 것을 보고 있지 않다', () => {
    // 아는 셋에서 문장을 실제로 잡아야 정규식이 맞다(07-pitfalls 41). 칸 4 · 표 1 · enum 값 9.
    expect(found.filter((m) => m.name in RENAMED_BEFORE_PRODUCTION).flatMap((m) => m.hits)).toHaveLength(14)
    expect(renames('-- ALTER TABLE "a" RENAME COLUMN "b" TO "c";\nALTER TABLE "a" RENAME CONSTRAINT "x" TO "y";\nALTER INDEX "i" RENAME TO "j";')).toEqual([])
    expect(renames('ALTER TABLE "a"\n  RENAME COLUMN "b" TO "c";\nALTER TYPE "T" RENAME TO "U";\nALTER TABLE a RENAME TO b;')).toHaveLength(3)
  })

  it('이름을 바꾸는 문장이 든 마이그레이션은 목록의 셋뿐이다', () => {
    const extra = found.filter((m) => !(m.name in RENAMED_BEFORE_PRODUCTION)).map(
      (m) =>
        `${m.name}: ${m.hits[0]} — 이름을 한 번에 바꾸면 구 이미지가 돌지 못한다. EC2 에 실제 데이터가 들어갔으면 두 번에 나눈다(05-operations "배포"). 아직 운영 전이면 RENAMED_BEFORE_PRODUCTION 에 까닭과 함께 더한다`,
    )
    expect(extra).toEqual([])
  })

  it('목록의 줄마다 그 마이그레이션이 있고, 실제로 이름을 바꾸며, 까닭이 적혀 있다', () => {
    const bad: string[] = []
    for (const [name, why] of Object.entries(RENAMED_BEFORE_PRODUCTION)) {
      if (!found.some((m) => m.name === name)) bad.push(`${name}: 이름을 바꾸는 문장이 없다 — 목록에서 지운다`)
      if (why.trim().length < 2) bad.push(`${name}: 까닭이 비었다`)
    }
    expect(bad).toEqual([])
  })
})

/**
 * 절대 규칙 10 — 스키마를 바꾸면 마이그레이션을 만든다(07-permissions "보안 요구사항 추적표", R-247).
 *
 * DB 없이 보는 그물이다: 스키마의 모든 표 이름이 어느 마이그레이션에서 `CREATE TABLE` 또는 `RENAME TO` 로
 * 생기고, 모든 칸 이름(관계 칸 제외)이 마이그레이션 SQL 어딘가에 나온다. 스키마에 칸만 더하고 마이그레이션을
 * 빼먹으면 여기서 잡힌다. 칸 형식 · 기본값 차이는 CI 의 `prisma migrate deploy` 뒤 DB 테스트가 맡는다.
 */
const SCHEMA_DIR = join(process.cwd(), 'prisma/schema')

export function schemaNames(src: string): { tables: string[]; columns: { table: string; column: string }[] } {
  const models = new Set([...src.matchAll(/^model\s+(\w+)/gm)].map((m) => m[1]!))
  const tables: string[] = []
  const columns: { table: string; column: string }[] = []
  for (const m of src.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const body = m[2]!
    const table = body.match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1]!
    tables.push(table)
    for (const line of body.split('\n')) {
      const f = line.trim().match(/^(\w+)\s+(\w+)(\[\])?\??(.*)$/)
      if (!f || models.has(f[2]!) || /@relation|@ignore/.test(f[4]!)) continue
      columns.push({ table, column: f[4]!.match(/@map\("([^"]+)"\)/)?.[1] ?? f[1]! })
    }
  }
  return { tables, columns }
}

export function missingInMigrations(schema: string, sql: string): string[] {
  const { tables, columns } = schemaNames(schema)
  const made = new Set([...sql.matchAll(/(?:CREATE TABLE|RENAME TO)\s+"(\w+)"/gi)].map((m) => m[1]!))
  return [
    ...tables.filter((t) => !made.has(t)).map((t) => `표 ${t}`),
    ...columns.filter((c) => !sql.includes(`"${c.column}"`)).map((c) => `칸 ${c.table}.${c.column}`),
  ]
}

describe('절대 규칙 10 — 스키마의 표 · 칸은 모두 마이그레이션에 있다', () => {
  const schema = readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.prisma')).map((f) => readFileSync(join(SCHEMA_DIR, f), 'utf8')).join('\n')
  const sql = migrations().map((m) => m.sql).join('\n')

  it('가드가 빈 것을 보고 있지 않다', () => {
    const { tables, columns } = schemaNames(schema)
    expect(tables.length).toBeGreaterThan(50)
    expect(columns.length).toBeGreaterThan(500)
  })

  it('마이그레이션이 없는 표 · 칸이 없다', () => {
    expect(missingInMigrations(schema, sql)).toEqual([])
  })

  it('검사가 일한다 — 마이그레이션 없이 더한 표 · 칸을 잡는다', () => {
    const fake = 'model Foo {\n  id String @id\n  newCol Int @map("new_col")\n  bar Bar @relation(fields: [id], references: [id])\n  @@map("foo")\n}\nmodel Bar {\n  id String @id\n}\n'
    expect(missingInMigrations(fake, 'CREATE TABLE "foo" ("id" TEXT);\nALTER TABLE "x" RENAME TO "Bar";')).toEqual(['칸 foo.new_col'])
    expect(missingInMigrations(fake, '')).toEqual(['표 foo', '표 Bar', '칸 foo.id', '칸 foo.new_col', '칸 Bar.id'])
  })
})
