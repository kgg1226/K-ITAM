import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 업무 도구 시트 자동 반영은 **조회만** 부른다(03-flows 41 "권한", 03-decisions 13-349 ② · 리뷰 R-293).
 *
 * Google 의 `apps.licensing` 범위는 조회와 변경을 함께 포함하고 읽기 전용 범위가 없다. 그래서 권한이 아니라 코드가 막아야 한다 —
 * 원장이 공급자 쪽에 할당 · 해제를 보내는 길이 생기면 여기서 실패한다.
 *
 * - Google Licensing 의 insert · patch · update · delete, Microsoft Graph 의 `assignLicense` 를 부르지 않는다.
 * - 메서드는 GET · POST 뿐이고, POST 는 두 토큰 끝점(`GOOGLE_TOKEN_URL` · `msTokenUrl`)에만 쓴다.
 * - 공급자 API 를 부르는 길은 `apiGet` 하나(GET 고정)이고, 앱 밖으로 나가는 `fetch` 는 `realSeatFetch` 하나다.
 * - 공급자 호스트(licensing · graph)를 부르는 파일은 `modules/account/seat-sync.ts` 하나다.
 */

const ROOT = process.cwd()
const FILE = join(ROOT, 'modules/account/seat-sync.ts')
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

/** 주석을 걷어낸다 — 주석의 설명 글(insert · patch …)을 호출로 세지 않게 */
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

function walk(dir: string): string[] {
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('업무 도구 시트 자동 반영 — 공급자 쪽으로 쓰지 않는다(13-349 ②)', () => {
  const code = strip(readFileSync(FILE, 'utf8'))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(code).toContain('licensing.googleapis.com')
    expect(code).toContain('graph.microsoft.com')
    expect(code).toMatch(/const apiGet\s*=/)
  })

  it('변경 메서드 이름이 없다 — Licensing insert · patch · update · delete, Graph assignLicense', () => {
    expect(code).not.toMatch(/licenseAssignments?\s*[./]\s*(insert|patch|update|delete)/i)
    expect(code).not.toMatch(/assignLicense/i)
    // Licensing 의 쓰기 주소 꼴(`…/product/{p}/sku/{s}/user…`)을 만들지 않는다
    expect(code).not.toMatch(/\/sku\/[^'"`]*\/user/)
  })

  it('메서드는 GET · POST 뿐 — PUT · PATCH · DELETE 를 쓰지 않는다', () => {
    expect(code).not.toMatch(/['"](PUT|PATCH|DELETE)['"]/)
    expect(code).toMatch(/method:\s*'GET'\s*\|\s*'POST'/)
  })

  it("POST 는 두 토큰 끝점에만 — 그 밖의 'POST' 가 없다", () => {
    const posts = [...code.matchAll(/method:\s*'POST'/g)]
    expect(posts.length).toBe(2)
    const lines = code.split('\n').filter((l) => /method:\s*'POST'/.test(l))
    expect(lines.every((l) => /url:\s*(GOOGLE_TOKEN_URL|msTokenUrl\()/.test(l)), lines.join('\n')).toBe(true)
  })

  it("공급자 API 는 apiGet 하나로만 부른다 — method: 'GET' 은 그 한 곳", () => {
    const gets = [...code.matchAll(/method:\s*'GET'(?!\s*\|)/g)]
    expect(gets.length).toBe(1)
    const at = gets[0]!.index!
    expect(code.lastIndexOf('const apiGet', at)).toBeGreaterThan(-1)
    // 공급자 주소(GRAPH · GOOGLE_LICENSING)를 담은 호출은 모두 apiGet 을 거친다
    for (const m of code.matchAll(/\b(f|fetchFn)\(\{\s*url:\s*([^,]+),/g)) {
      expect(m[2]!.trim(), `토큰 끝점 밖의 직접 호출: ${m[0]}`).toMatch(/^(url|GOOGLE_TOKEN_URL|msTokenUrl\(.*\))$/)
    }
  })

  it('앱 밖으로 나가는 fetch 는 realSeatFetch 한 곳', () => {
    expect([...code.matchAll(/(?<![\w$.])fetch\s*\(/g)].length).toBe(1)
  })

  it('공급자 호스트를 부르는 파일은 seat-sync.ts 하나', () => {
    const files = ['modules', 'app', 'core', 'lib', 'scripts'].flatMap((d) => {
      try { return walk(join(ROOT, d)) } catch { return [] }
    })
    expect(files.length).toBeGreaterThan(100)
    const bad = files
      .filter((f) => rel(f) !== 'modules/account/seat-sync.ts')
      .filter((f) => /licensing\.googleapis\.com|graph\.microsoft\.com\/v1\.0\/(users|subscribedSkus)/.test(strip(readFileSync(f, 'utf8'))))
      .map(rel)
    expect(bad).toEqual([])
  })
})
