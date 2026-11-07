import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 날짜를 자르는 곳은 `core/domain/day.ts` 하나다(리뷰 01 R-6 나, 07-pitfalls 26).
 *
 * `toISOString().slice(0, 10)` 은 **UTC 날짜**를 자른다. "오늘" 에 쓰면 한국 시각 00~09시에
 * 전날이 된다 — 변경 이력 내보내기 파일명과 수집 실패 알림의 하루 1통 열쇠가 실제로 그랬다.
 * 저장된 날짜 칸(UTC 자정)을 읽을 때는 결과가 맞지만, 같은 식을 손으로 다시 쓰면 위 둘과
 * 구분되지 않는다. "오늘" 은 `kstToday()`, 날짜 칸은 `dayOf()` 로 부른다.
 *
 * 테스트 파일은 뺀다. 날짜 산수로 밑자료를 만들 뿐 화면이나 저장에 나가지 않는다.
 */

const ROOT = process.cwd()
const CANON = 'core/domain/day.ts'

/** 자르는 모양 셋. 하나만 막으면 다른 모양으로 새어 나간다. */
const CUTS = [
  /toISOString\(\)\s*\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*10\s*\)/,
  /toISOString\(\)\s*\.\s*split\(\s*['"`]T['"`]\s*\)/,
]

const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'tests', 'e2e', 'public', 'docs'])

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

describe('날짜 자르기는 core/domain/day.ts 에서만 한다', () => {
  const files = walk(ROOT)

  it('가드가 빈 것을 보고 있지 않다', () => {
    // 아무 파일도 못 읽거나 모양이 틀려 있으면 아래 검사는 늘 초록이다(07-pitfalls 41).
    expect(files.length, '검사할 소스를 못 찾았다').toBeGreaterThan(50)
    expect(files.map(rel)).toContain(CANON)
    const canon = readFileSync(join(ROOT, CANON), 'utf8')
    expect(CUTS.some((re) => re.test(canon)), '정본에서조차 자르는 모양을 못 찾는다 — 정규식이 틀렸다').toBe(true)
  })

  it('day.ts 밖에서 toISOString 을 날짜로 자르지 않는다', () => {
    const bad: string[] = []
    for (const f of files) {
      if (rel(f) === CANON) continue
      const lines = readFileSync(f, 'utf8').split('\n')
      lines.forEach((line, i) => {
        if (CUTS.some((re) => re.test(line))) bad.push(`${rel(f)}:${i + 1}  ${line.trim()}`)
      })
    }
    expect(bad, '"오늘" 은 kstToday(), 날짜 칸은 dayOf() 를 쓴다').toEqual([])
  })
})

/**
 * `dayOf` 는 **날짜 전용 칸**(`@db.Date`)에만 쓴다(리뷰 01 R-8).
 *
 * 위 검사는 `toISOString().slice(0,10)` 모양만 본다. R-6 (나) 가 그 모양을 없앴더니 결함은
 * `dayOf(r.fetchedAt)` 로 옮겨갔다 — 타입도 import 도 맞아서 아무도 못 봤다. 시각 칸에 쓰면
 * UTC 날짜가 나와 한국 00~09시에만 틀리고, db 테스트도 하루 중 9시간만 빨개졌다.
 *
 * 그래서 칸의 **종류**를 본다. 스키마 원본(.prisma)을 읽는다 — 생성물을 보지 않는다(07-pitfalls 43).
 * `x.칸이름` 꼴의 인자만 판정한다. 지역 변수(`dayOf(d)`)는 그 자리에서 UTC 자정으로 만든
 * 값이라 칸이 아니다.
 */
type Kind = 'DATE' | 'TIMESTAMP'

function dateTimeFields(): Map<string, Set<Kind>> {
  const dir = join(ROOT, 'prisma/schema')
  const out = new Map<string, Set<Kind>>()
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      const m = /^\s+(\w+)\s+DateTime\??(\s|$)/.exec(line)
      if (!m) continue
      const kind: Kind = /@db\.Date\b/.test(line) ? 'DATE' : 'TIMESTAMP'
      out.set(m[1]!, (out.get(m[1]!) ?? new Set()).add(kind))
    }
  }
  return out
}

/** `dayOf(` 다음 괄호 짝까지의 인자. 한 줄에 여럿이어도 다 꺼낸다. */
function dayOfArgs(src: string): { arg: string; at: number }[] {
  const out: { arg: string; at: number }[] = []
  const re = /\bdayOf\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    let depth = 1
    let i = m.index + m[0].length
    const start = i
    while (i < src.length && depth > 0) {
      if (src[i] === '(') depth += 1
      else if (src[i] === ')') depth -= 1
      i += 1
    }
    out.push({ arg: src.slice(start, i - 1).trim(), at: m.index })
  }
  return out
}

const lineOf = (src: string, at: number) => src.slice(0, at).split('\n').length

describe('dayOf 는 날짜 전용 칸에만 쓴다 — 시각 칸은 kstDayOf', () => {
  const fields = dateTimeFields()
  const calls = walk(ROOT)
    .filter((f) => rel(f) !== CANON)
    .flatMap((f) => {
      const src = readFileSync(f, 'utf8')
      return dayOfArgs(src).map((c) => ({ ...c, file: rel(f), line: lineOf(src, c.at) }))
    })

  it('가드가 빈 것을 보고 있지 않다', () => {
    const kinds = [...fields.values()].flatMap((s) => [...s])
    expect(kinds.filter((k) => k === 'DATE').length, '.prisma 에서 @db.Date 칸을 못 읽었다').toBeGreaterThan(5)
    expect(kinds.filter((k) => k === 'TIMESTAMP').length, '.prisma 에서 시각 칸을 못 읽었다').toBeGreaterThan(5)
    const resolved = calls.filter((c) => fields.has(/\.(\w+)$/.exec(c.arg)?.[1] ?? ''))
    expect(resolved.length, '칸으로 판정한 dayOf 호출이 없다').toBeGreaterThan(10)
  })

  it('dayOf 의 인자가 시각 칸이 아니다', () => {
    const bad: string[] = []
    for (const c of calls) {
      if (/^new\s+Date\b/.test(c.arg)) {
        bad.push(`${c.file}:${c.line}  dayOf(${c.arg}) — "오늘" 은 kstToday()`)
        continue
      }
      const field = /\.(\w+)$/.exec(c.arg)?.[1]
      const kinds = field ? fields.get(field) : undefined
      if (!kinds) continue
      if (kinds.has('TIMESTAMP')) {
        bad.push(`${c.file}:${c.line}  dayOf(${c.arg}) — ${field} 는 시각 칸이다. kstDayOf() 를 쓴다`)
      }
    }
    expect(bad).toEqual([])
  })
})
