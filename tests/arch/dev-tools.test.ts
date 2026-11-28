import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 개발 도구(03-decisions 13-14 · 13-15, 06-tech-choices "개발 도구")를 판 고정으로 넣은 규칙.
 *
 * - `.claude/skills/**` 안에 `modern-web-guidance@latest` 를 부르는 줄이 없다 — 판이 바뀌면 안내도 말없이 바뀐다.
 * - `npx` · `pnpx` 로 modern-web-guidance 를 부르는 곳마다 앞에 `DISABLE_TELEMETRY=1` 이 있다 — 이 판의 통계는 검색어를 보낸다.
 * - 두 스킬에 원본 라이선스(`LICENSE`)와 출처 · 판을 적은 `PINNED.md` 가 있다.
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 폴더나 파일을 못 찾으면 빨갛다.
 */

const ROOT = process.cwd()
const SKILLS = join(ROOT, '.claude/skills')
const MWG = join(SKILLS, 'modern-web-guidance')
const SA = join(SKILLS, 'security-audit')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

describe('개발 도구 — 판 고정 · 통계 끔(13-14 · 13-15)', () => {
  it('두 스킬 폴더 · LICENSE · PINNED.md 가 있다', () => {
    for (const dir of [MWG, SA]) {
      expect(existsSync(join(dir, 'SKILL.md')), relative(ROOT, dir)).toBe(true)
      expect(existsSync(join(dir, 'LICENSE')), relative(ROOT, dir)).toBe(true)
      expect(existsSync(join(dir, 'PINNED.md')), relative(ROOT, dir)).toBe(true)
    }
    expect(readFileSync(join(SA, 'PINNED.md'), 'utf8')).toContain('c1c8a8c')
  })

  it('modern-web-guidance 를 최신판으로 부르는 줄이 없다 — 판은 1.0.2 · 스킬 판 2026_11_16-268fb9ea', () => {
    const files = walk(SKILLS)
    expect(files.length).toBeGreaterThan(0)
    const latest = files.flatMap((f) =>
      readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/modern-web-guidance@latest/.test(l) ? [`${relative(ROOT, f)}:${i + 1}`] : [])),
    )
    expect(latest).toEqual([])
    const skill = readFileSync(join(MWG, 'SKILL.md'), 'utf8')
    expect(skill).toContain('modern-web-guidance@1.0.2')
    expect(skill).toContain('--skill-version 2026_11_16-268fb9ea')
  })

  it('modern-web-guidance 를 부르는 곳마다 DISABLE_TELEMETRY=1 이 앞에 있다', () => {
    const calls: string[] = []
    const bare: string[] = []
    for (const f of walk(SKILLS)) {
      readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        for (const m of l.matchAll(/(?:npx -y|pnpx) modern-web-guidance@/g)) {
          calls.push(`${relative(ROOT, f)}:${i + 1}`)
          if (!l.slice(0, m.index).trimEnd().endsWith('DISABLE_TELEMETRY=1')) bare.push(`${relative(ROOT, f)}:${i + 1}`)
        }
      })
    }
    expect(calls.length).toBeGreaterThan(0)
    expect(bare).toEqual([])
  })
})
