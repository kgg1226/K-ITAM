import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 업무 도구 공급자(Google Workspace · Microsoft 365)는 **조회만** 부른다(03-flows 41 "권한" · 14-3 "수집",
 * 03-decisions 13-349 ② · 13-357 ④ · 리뷰 R-293 · R-300).
 *
 * Google 의 `apps.licensing` 범위는 조회와 변경을 함께 포함하고 읽기 전용 범위가 없다. 그래서 권한이 아니라 코드가 막아야 한다 —
 * 원장이 공급자 쪽에 할당 · 해제 · 사용자 변경을 보내는 길이 생기면 여기서 실패한다.
 *
 * 보는 파일 넷 — 요청 창구(`core/app/workspace/http.ts`), 시트 자동 반영(`modules/account/seat-sync.ts`),
 * 임직원 자동 반영(`modules/directory/people-sync.ts`), 등록되지 않은 업무 도구 찾기(`modules/account/unlisted-apps.ts`, 03-flows 47 · 리뷰 R-301).
 *
 * - Google Licensing 의 insert · patch · update · delete, Directory 의 users insert · update · patch · delete · makeAdmin · undelete,
 *   Microsoft Graph 의 `assignLicense` 를 부르지 않는다.
 * - 메서드는 GET · POST 뿐이고, POST 는 두 토큰 끝점(`GOOGLE_TOKEN_URL` · `msTokenUrl`)에만 쓴다 — 요청 창구 한 곳에만.
 * - 공급자 API 를 부르는 길은 `apiGet` 하나(GET 고정)이고, 앱 밖으로 나가는 `fetch` 는 `realSeatFetch` 하나다.
 * - 공급자 호스트(licensing · admin · graph users/subscribedSkus)를 적은 파일은 이 셋뿐이다.
 */

const ROOT = process.cwd()
const HTTP = 'core/app/workspace/http.ts'
const FILES = [HTTP, 'modules/account/seat-sync.ts', 'modules/directory/people-sync.ts', 'modules/account/unlisted-apps.ts']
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

describe('업무 도구 공급자 — 공급자 쪽으로 쓰지 않는다(13-349 ② · 13-357 ④)', () => {
  const codes = new Map(FILES.map((f) => [f, strip(readFileSync(join(ROOT, f), 'utf8'))]))
  const http = codes.get(HTTP)!
  const all = [...codes.values()].join('\n')

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(all).toContain('licensing.googleapis.com')
    expect(all).toContain('admin.googleapis.com')
    expect(all).toContain('graph.microsoft.com')
    expect(http).toMatch(/const apiGet\s*=/)
    expect(codes.get('modules/directory/people-sync.ts')).toMatch(/apiGet\(/)
    // 원장에 없는 업무 도구 — 위임 권한 부여 · 서비스 주체 둘 다 apiGet 으로(13-359 ①)
    const unlisted = codes.get('modules/account/unlisted-apps.ts')!
    expect(unlisted).toMatch(/apiGet\(f, token, url\)/)
    expect(unlisted).toMatch(/oauth2PermissionGrants/)
    expect(unlisted).toMatch(/servicePrincipals/)
  })

  it('변경 메서드 이름이 없다 — Licensing · Directory 쓰기, Graph assignLicense', () => {
    for (const [f, code] of codes) {
      expect(code, f).not.toMatch(/licenseAssignments?\s*[./]\s*(insert|patch|update|delete)/i)
      expect(code, f).not.toMatch(/assignLicense/i)
      // Licensing 의 쓰기 주소 꼴(`…/product/{p}/sku/{s}/user…`)을 만들지 않는다
      expect(code, f).not.toMatch(/\/sku\/[^'"`]*\/user/)
      // Directory 사용자 쓰기(`users/{key}/makeAdmin` · `undelete`, `users.insert` 등)를 부르지 않는다
      expect(code, f).not.toMatch(/makeAdmin|undelete|users\s*\.\s*(insert|update|patch|delete)/i)
    }
  })

  it('메서드는 GET · POST 뿐 — PUT · PATCH · DELETE 를 쓰지 않는다', () => {
    for (const [f, code] of codes) expect(code, f).not.toMatch(/['"](PUT|PATCH|DELETE)['"]/)
    expect(http).toMatch(/method:\s*'GET'\s*\|\s*'POST'/)
  })

  it("POST 는 두 토큰 끝점에만 — 요청 창구 밖에는 'POST' 가 없다", () => {
    for (const [f, code] of codes) if (f !== HTTP) expect(code, f).not.toMatch(/'POST'/)
    const posts = [...http.matchAll(/method:\s*'POST'/g)]
    expect(posts.length).toBe(2)
    const lines = http.split('\n').filter((l) => /method:\s*'POST'/.test(l))
    expect(lines.every((l) => /url:\s*(GOOGLE_TOKEN_URL|msTokenUrl\()/.test(l)), lines.join('\n')).toBe(true)
  })

  it("공급자 API 는 apiGet 하나로만 부른다 — method: 'GET' 은 그 한 곳", () => {
    for (const [f, code] of codes) if (f !== HTTP) expect(code, f).not.toMatch(/method:\s*'GET'/)
    const gets = [...http.matchAll(/method:\s*'GET'(?!\s*\|)/g)]
    expect(gets.length).toBe(1)
    expect(http.lastIndexOf('const apiGet', gets[0]!.index!)).toBeGreaterThan(-1)
    // 공급자 주소를 담은 직접 호출은 토큰 끝점뿐 — 나머지는 apiGet 을 거친다
    for (const [f, code] of codes) {
      for (const m of code.matchAll(/\b(f|fetchFn)\(\{\s*url:\s*([^,]+),/g)) {
        expect(m[2]!.trim(), `${f} 토큰 끝점 밖의 직접 호출: ${m[0]}`).toMatch(/^(url|GOOGLE_TOKEN_URL|msTokenUrl\(.*\))$/)
      }
    }
  })

  it('앱 밖으로 나가는 fetch 는 realSeatFetch 한 곳', () => {
    expect([...http.matchAll(/(?<![\w$.])fetch\s*\(/g)].length).toBe(1)
    for (const [f, code] of codes) if (f !== HTTP) expect([...code.matchAll(/(?<![\w$.])fetch\s*\(/g)].length, f).toBe(0)
  })

  it('공급자 호스트를 적은 파일은 이 넷뿐', () => {
    const files = ['modules', 'app', 'core', 'lib', 'scripts'].flatMap((d) => {
      try { return walk(join(ROOT, d)) } catch { return [] }
    })
    expect(files.length).toBeGreaterThan(100)
    const bad = files
      .filter((f) => !FILES.includes(rel(f)))
      .filter((f) => /licensing\.googleapis\.com|admin\.googleapis\.com|graph\.microsoft\.com\/v1\.0\/(users|subscribedSkus|oauth2PermissionGrants|servicePrincipals)|\/oauth2PermissionGrants|\/servicePrincipals\//.test(strip(readFileSync(f, 'utf8'))))
      .map(rel)
    expect(bad).toEqual([])
  })
})

/**
 * PC 관리 프로그램 수집(13-278 · 리뷰 R-231)과 업그레이드 가능 여부 수집(13-366 ① · 리뷰 R-302)도 **조회만** 부른다.
 * 요청 창구는 `core/app/endpoint/index.ts` 한 파일이다 — 메서드는 GET · POST 뿐이고, POST 는 두 토큰 끝점(Microsoft · Jamf Pro)에만,
 * Graph 주소에는 GET 만 쓴다. 앱 밖으로 나가는 `fetch` 는 `realFetch` 한 곳.
 */
describe('PC 관리 프로그램 — 공급자 쪽으로 쓰지 않는다(13-278 · 13-366)', () => {
  const FILE = 'core/app/endpoint/index.ts'
  const code = strip(readFileSync(join(ROOT, FILE), 'utf8'))

  it('가드가 빈 것을 보고 있지 않다 — 업그레이드 가능 여부도 이 파일에서 읽는다', () => {
    expect(code).toContain('deviceManagement/managedDevices')
    expect(code).toContain('userExperienceAnalyticsWorkFromAnywhereMetrics')
    expect(code).toMatch(/metricDevices/)
  })

  it('PUT · PATCH · DELETE 가 없고, 메서드 형은 GET | POST 뿐', () => {
    expect(code).not.toMatch(/['"](PUT|PATCH|DELETE)['"]/)
    expect(code).toMatch(/method:\s*'GET'\s*\|\s*'POST'/)
  })

  it('POST 는 토큰 끝점 둘에만', () => {
    const lines = code.split('\n').filter((l) => /method:\s*'POST'/.test(l))
    expect(lines.length).toBe(2)
    expect(lines.every((l) => /url:\s*`(https:\/\/login\.microsoftonline\.com\/[^`]*\/oauth2\/v2\.0\/token|\$\{base\}\/api\/oauth\/token)`/.test(l)), lines.join('\n')).toBe(true)
  })

  it('Graph 를 부르는 줄은 GET 이다', () => {
    // 부르는 곳마다 `f({` 뒤 첫 method 를 본다 — 토큰 끝점(oauth) 밖은 모두 GET
    const calls = code.split(/\bf\(\{/).slice(1).map((c) => c.slice(0, c.search(/method:/) + 16))
    expect(calls.length).toBeGreaterThan(3)
    for (const c of calls) if (!/oauth/.test(c)) expect(c, c).toMatch(/method:\s*'GET'/)
  })

  it('앱 밖으로 나가는 fetch 는 realFetch 한 곳', () => {
    expect([...code.matchAll(/(?<![\w$.])fetch\s*\(/g)].length).toBe(1)
  })
})
