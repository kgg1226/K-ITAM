import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * CSV 를 만드는 곳은 `core/domain/csv/write.ts` 하나다 — rulebook 03-service "파일로 내보내는 CSV".
 *
 * 엑셀로 여는 파일에서 칸이 `=` 로 시작하면 수식으로 돈다(CSV 수식 주입). 막는 줄은 쓰는 곳에
 * 있어야 하는데, 변경 이력 내보내기가 자기 `cell()` 로 감싸고 있었고 그 안에 막는 줄이 없었다.
 * 쓰는 곳이 둘이면 한쪽만 고친다. 그래서 다른 파일이 **CSV 를 만드는 흔적**을 막는다.
 *
 * 흔적: 엑셀용 BOM 을 글자로 붙이거나, 큰따옴표를 겹쳐 감싸는 것.
 */

const ROOT = process.cwd()
const WRITER = 'core/domain/csv/write.ts'
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

function walk(dir: string): string[] {
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

/** 주석을 걷어낸다. 설명 속의 예시를 흔적으로 세면 가드가 거짓 빨강이 된다. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

const TRACES: [string, RegExp][] = [
  ['BOM 을 글자로 붙임', /\\uFEFF|﻿/i],
  ['큰따옴표를 겹쳐 감쌈', /replace\(\s*\/"\/g\s*,\s*['"`]""['"`]\s*\)/],
]

describe('CSV 는 core/domain/csv/write.ts 로만 쓴다', () => {
  const files = ['app', 'core', 'modules', 'lib', 'scripts'].flatMap((d) => {
    try { return walk(join(ROOT, d)) } catch { return [] }
  })

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.length).toBeGreaterThan(100)
    const writer = code(readFileSync(join(ROOT, WRITER), 'utf8'))
    // 흔적을 찾는 식이 쓰는 곳 자신에서는 잡혀야 한다 — 못 잡으면 식이 틀렸다
    for (const [what, re] of TRACES) expect(re.test(writer), `${WRITER} 에서 "${what}" 를 못 찾았다`).toBe(true)
  })

  it('다른 파일이 CSV 를 직접 만들지 않는다', () => {
    const bad: string[] = []
    for (const f of files) {
      if (rel(f) === WRITER) continue
      const src = code(readFileSync(f, 'utf8'))
      for (const [what, re] of TRACES) if (re.test(src)) bad.push(`${rel(f)} — ${what}. toCsv 를 쓴다`)
    }
    expect(bad).toEqual([])
  })
})
