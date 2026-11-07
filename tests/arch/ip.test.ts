import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 절대 규칙 8 — 출처 IP 는 nginx 가 덮어쓴 `X-Real-IP` 만 읽는다.
 *
 * `proxy.ts` 는 규칙을 지켰지만 Better Auth 는 **기본값으로 `X-Forwarded-For` 를 읽었다**
 * (07-pitfalls 53). 규칙을 지킨 파일만 보면 보이지 않는 자리다. 그래서 두 가지를 본다.
 *
 * 1. 헤더 이름을 문자열로 쓰는 곳은 `core/http/client-ip.ts` 하나다. 주석은 보지 않는다.
 * 2. `lib/auth.ts` 가 그 파일의 상수로 Better Auth 의 IP 헤더를 묶는다.
 *
 * `e2e/` 는 뺀다 — nginx 가 없는 검증 환경에서 nginx 를 흉내 내려고 헤더를 싣는 쪽이다.
 */

const ROOT = process.cwd()
const CANON = 'core/http/client-ip.ts'
const DIRS = ['app', 'core', 'modules', 'lib', 'scripts']
const ROOT_FILES = ['proxy.ts']
const HEADER = /['"`]x-(?:real-ip|forwarded-for)['"`]/i

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')

describe('출처 IP 는 core/http/client-ip.ts 한 곳에서 X-Real-IP 로만 읽는다 (절대 규칙 8)', () => {
  const files = [...DIRS.flatMap((d) => walk(join(ROOT, d))), ...ROOT_FILES.map((f) => join(ROOT, f))]

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(files.length, '검사할 소스를 못 찾았다').toBeGreaterThan(50)
    expect(files.map(rel)).toContain(CANON)
    expect(files.map(rel)).toContain('proxy.ts')
    const canon = stripComments(readFileSync(join(ROOT, CANON), 'utf8'))
    expect(HEADER.test(canon), '정본에서조차 헤더 이름을 못 찾는다 — 정규식이 틀렸다').toBe(true)
  })

  it('정본 밖에서 X-Real-IP · X-Forwarded-For 를 직접 읽지 않는다', () => {
    const bad = files
      .filter((f) => rel(f) !== CANON)
      .filter((f) => HEADER.test(stripComments(readFileSync(f, 'utf8'))))
      .map((f) => `${rel(f)} — core/http/client-ip.ts 의 clientIp() 를 쓴다`)
    expect(bad).toEqual([])
  })

  it('Better Auth 도 같은 헤더만 읽는다 — 기본값은 X-Forwarded-For 다', () => {
    const src = stripComments(readFileSync(join(ROOT, 'lib/auth.ts'), 'utf8'))
    expect(src, 'lib/auth.ts 에 advanced.ipAddress.ipAddressHeaders 가 없다').toMatch(
      /ipAddressHeaders\s*:\s*\[\s*CLIENT_IP_HEADER\s*\]/,
    )
    expect(src).toMatch(/from\s+['"]@\/core\/http\/client-ip['"]/)
  })
})
