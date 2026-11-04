import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()

const LAYER: Record<string, number> = {
  classification: 0, directory: 0,
  lifecycle: 1, account: 1, cost: 1, expiry: 1, eol: 1,
  loss: 2, 'inventory-audit': 2, integrity: 2, 'ip-guard': 2,
  evidence: 3, 'asset-map': 3, 'pii-flow': 3,
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) out.push(p)
  }
  return out
}

// import 와 동적 import 를 함께 잡는다. 완벽한 파서는 아니지만 이 규칙에는 충분하다.
function importsOf(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  const pat = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g
  let m: RegExpExecArray | null
  while ((m = pat.exec(src))) out.push(m[1])
  return out
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')
const moduleOf = (f: string) => /^modules\/([^/]+)\//.exec(rel(f))?.[1] ?? null

describe('의존 규칙', () => {
  it('모듈은 자기보다 낮은 층만 참조한다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      if (!self || !(self in LAYER)) continue
      for (const spec of importsOf(f)) {
        const dep = /^@\/modules\/([^/]+)/.exec(spec)?.[1]
        if (!dep || dep === self) continue
        if (!(dep in LAYER)) { bad.push(`${rel(f)} → 층이 선언되지 않은 모듈 ${dep}`); continue }
        if (LAYER[dep] >= LAYER[self]) {
          bad.push(`${rel(f)} (층 ${LAYER[self]}) → ${dep} (층 ${LAYER[dep]})`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('모듈 간 호출은 reads 만 거친다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      for (const spec of importsOf(f)) {
        const m = /^@\/modules\/([^/]+)\/(.+)$/.exec(spec)
        if (!m || m[1] === self) continue
        if (m[2] !== 'reads') bad.push(`${rel(f)} → ${spec} (reads 가 아님)`)
      }
    }
    expect(bad).toEqual([])
  })

  it('core 는 모듈을 import 하지 않는다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'core'))) {
      if (f.endsWith('slots.ts')) continue // 등록 지점만 예외
      for (const spec of importsOf(f)) {
        if (spec.startsWith('@/modules')) bad.push(`${rel(f)} → ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('core/domain 은 외부 라이브러리를 import 하지 않는다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'core/domain'))) {
      for (const spec of importsOf(f)) {
        const inside = spec.startsWith('.') || spec.startsWith('@/core/domain')
        if (!inside) bad.push(`${rel(f)} → ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('화면과 api 는 Prisma 를 직접 쓰지 않는다', () => {
    const bad: string[] = []
    for (const dir of ['app', 'modules']) {
      for (const f of walk(join(ROOT, dir))) {
        if (/\/(service|reads)\.ts$/.test(f)) continue
        for (const spec of importsOf(f)) {
          if (spec === '@prisma/client' || spec.includes('core/infra')) {
            bad.push(`${rel(f)} → ${spec}`)
          }
        }
      }
    }
    expect(bad).toEqual([])
  })
})
