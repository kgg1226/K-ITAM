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
