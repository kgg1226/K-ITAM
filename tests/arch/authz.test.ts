import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { readDoc } from './doc-text'

/**
 * 절대 규칙 7 — 조회·수정·첨부 다운로드·내보내기 네 지점에서 객체 단위 인가를 확인한다.
 *
 * 단계 7 까지는 조회·수정 두 지점만 있었고, 그것도 화면이 `uuidOr404` 로 id 를 거르는지만
 * 봤다(route.test.ts). 정책을 묻는지는 아무도 보지 않았다. 단계 8 에서 첨부 다운로드와 내보내기가
 * 생기며 네 지점이 다 섰다(docs/design/07-permissions.md "객체 단위 인가 — 네 지점").
 *
 * 1. `[id]` 경로(화면·api)가 부르는 service 함수는 `policy.ts` 의 정책 함수를 부른다 —
 *    직접이든 같은 파일의 조각을 거쳐서든. 역할만 보는 정책이라도 호출이 남아 있어야
 *    정책이 바뀔 때 `policy.ts` 한 곳만 고치면 된다.
 * 2. 파일로 내려주는 응답은 07-permissions 의 "내려받기 지점" 표에 있는 것뿐이다.
 * 3. 그 표의 함수는 표의 정책을 부르고, 객체가 있으면 **객체를 넘겨, 파일을 읽기 전에** 부른다.
 */

const ROOT = process.cwd()
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')
const read = (f: string) => readFileSync(f, 'utf8')

/** 주석을 걷어낸다. 주석 속의 호출을 호출로 세면 가드가 거짓 초록이 된다(PR #4 리뷰). */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else out.push(p)
  }
  return out
}

/** `app/` 의 화면·api 진입점. */
const entries = walk(join(ROOT, 'app')).filter((f) => /\/(page\.tsx|route\.ts)$/.test(f))

/** 한 줄 재수출이면 가리키는 모듈 파일, 아니면 그 파일 자신. */
function targetOf(entry: string): string {
  const m = /export\s*\{[^}]*\}\s*from\s*['"]@\/([^'"]+)['"]/.exec(code(read(entry)))
  if (!m) return entry
  for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
    const f = join(ROOT, m[1]! + ext)
    if (existsSync(f)) return f
  }
  throw new Error(`${rel(entry)} 이 가리키는 @/${m[1]} 을 찾지 못했다`)
}

/** app 경로를 URL 로. `app/api/attachments/[id]/route.ts` → `/api/attachments/[id]`. */
function urlOf(entry: string): string {
  return '/' + rel(entry).replace(/^app\//, '').replace(/\/(page\.tsx|route\.ts)$/, '').replace(/^\[locale\]\/?/, '')
}

/** 파일의 최상위 함수 몸통. 다음 함수 머리까지를 한 몸통으로 본다(service.test.ts 와 같은 방법). */
function functions(src: string): Map<string, string> {
  const head = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/gm
  const starts = [...src.matchAll(head)]
  return new Map(starts.map((m, i) => [m[1]!, src.slice(m.index!, i + 1 < starts.length ? starts[i + 1]!.index! : src.length)]))
}

/** 이 파일이 policy.ts 에서 들여온 이름. */
function policiesIn(src: string): string[] {
  const m = /import\s*\{([^}]*)\}\s*from\s*['"]@\/core\/domain\/auth\/policy['"]/.exec(src)
  return m ? m[1]!.split(',').map((x) => x.trim()).filter(Boolean) : []
}

/**
 * 정책으로 **막는지** — `!정책(...)` 이 있고 그 줄이나 다음 줄에서 던진다.
 * 정책을 부르기만 하는 것으로는 부족하다. `canSeeFullAssetHistory(ctx) ? 50 : 5` 처럼 보여 줄
 * 양을 고르는 호출도 정책 호출이다 — 그것만 남기고 막는 줄을 지워도 "부른다" 는 참이었다.
 */
function gates(body: string, policies: string[]): boolean {
  return policies.some((p) =>
    [...body.matchAll(new RegExp(`!\\s*${p}\\s*\\([^\\n]*(?:\\n[^\\n]*)?`, 'g'))].some((m) => /\bthrow\b/.test(m[0])))
}

/** 함수가 정책으로 막는지 — 같은 파일의 조각(requireRead 같은)을 따라간다. */
function reachesPolicy(name: string, fns: Map<string, string>, policies: string[], seen = new Set<string>()): boolean {
  const body = fns.get(name)
  if (!body || seen.has(name)) return false
  seen.add(name)
  if (gates(body, policies)) return true
  for (const other of fns.keys()) {
    if (other !== name && new RegExp(`\\b${other}\\s*\\(`).test(body) && reachesPolicy(other, fns, policies, seen)) return true
  }
  return false
}

/** service 를 가리키는 모듈 이름 — 같은 모듈의 `../service`·`./service` 또는 `@/modules/<이름>/service`. */
const SERVICE_SPEC = String.raw`(?:\.{1,2}\/service|@\/modules\/[\w-]+\/service)`

type ServiceCalls = {
  /** service 파일마다 실제로 부른 함수(내보낸 이름) */
  groups: { service: string; names: string[] }[]
  /** 셀 수 없는 모양 — 위반으로 올린다(리뷰 01 R-11) */
  problems: string[]
}

/**
 * 진입점이 부르는 service 함수들. **service 를 들여오는 문을 모두 읽는다**(리뷰 01 R-11).
 *
 * 처음에는 첫 import 문 하나만 읽었다(`exec`). 인가 없는 함수를 두 번째 import 문으로 들여오면
 * 가드 전체가 초록이었다. 이름을 셀 수 없는 모양 — `import * as`·기본 import·재수출·동적 import·
 * 함수를 부르지 않고 값으로 넘기기 — 은 **판정할 수 없으므로 위반**이다(07-pitfalls 56). 별칭(`as`)은
 * 내보낸 이름으로 되돌려 센다.
 */
function serviceCalls(target: string): ServiceCalls | null {
  const src = code(read(target))
  const here = /modules\/([\w-]+)\//.exec(rel(target))?.[1]
  const fileOf = (spec: string) => {
    const mod = /@\/modules\/([\w-]+)\/service/.exec(spec)?.[1] ?? here
    return mod ? join(ROOT, 'modules', mod, 'service.ts') : null
  }
  const problems: string[] = []
  const bySvc = new Map<string, Set<string>>()
  let seen = false

  // 재수출과 동적 import 는 무엇을 부르는지 이 파일에서 셀 수 없다
  for (const m of src.matchAll(new RegExp(String.raw`export\s+(?:\*|\{[^}]*\})\s*from\s*['"](${SERVICE_SPEC})['"]`, 'g'))) {
    seen = true
    problems.push(`${m[1]} 를 재수출한다 — 부르는 함수를 셀 수 없다`)
  }
  for (const m of src.matchAll(new RegExp(String.raw`\bimport\s*\(\s*['"](${SERVICE_SPEC})['"]\s*\)`, 'g'))) {
    seen = true
    problems.push(`${m[1]} 를 동적 import 한다 — 부르는 함수를 셀 수 없다`)
  }

  for (const m of src.matchAll(new RegExp(String.raw`\bimport\s+(type\s+)?([^'";]*?)\s*from\s*['"](${SERVICE_SPEC})['"]`, 'g'))) {
    seen = true
    if (m[1]) continue // 타입만 들여온다
    const clause = m[2]!.trim()
    const spec = m[3]!
    const named = /^\{([\s\S]*)\}$/.exec(clause)
    if (!named) {
      // `import * as svc` · `import svc` · `import svc, { … }` — 이름을 셀 수 없다
      problems.push(`${spec} 를 \`import ${clause}\` 로 들여온다 — 부르는 함수를 셀 수 없다. { 이름 } 으로 들여온다`)
      continue
    }
    const file = fileOf(spec)
    if (!file || !existsSync(file)) { problems.push(`${spec} 가 가리키는 service.ts 를 못 찾았다`); continue }
    const fns = functions(code(read(file)))
    const names = bySvc.get(file) ?? new Set<string>()
    for (const raw of named[1]!.split(',')) {
      const item = raw.trim()
      if (!item || /^type\s/.test(item)) continue
      const [exported, local = exported] = item.split(/\s+as\s+/).map((x) => x.trim()) as [string, string?]
      if (!fns.has(exported)) continue // 상수·타입 — 함수가 아니다
      if (new RegExp(`\\b${local}\\s*\\(`).test(src)) names.add(exported)
      else if (new RegExp(`\\b${local}\\b`).test(src.replace(m[0], ''))) {
        problems.push(`${exported}${local !== exported ? ` (${local})` : ''} 를 부르지 않고 값으로 넘긴다 — 셀 수 없다`)
      }
    }
    bySvc.set(file, names)
  }
  if (!seen) return null
  return { groups: [...bySvc].map(([service, names]) => ({ service, names: [...names] })), problems }
}

describe('절대 규칙 7 — 조회·수정: [id] 경로의 service 함수는 정책으로 막는다', () => {
  const dynamic = entries.filter((f) => /\[(?!locale\])(?!\.\.\.)[^\]]+\]/.test(rel(f)))

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(dynamic.length, '[id] 경로를 못 찾았다').toBeGreaterThan(20)
    const withService = dynamic.filter((f) => serviceCalls(targetOf(f))?.groups.some((g) => g.names.length > 0))
    expect(withService.length, 'service 를 부르는 [id] 경로를 못 찾았다').toBeGreaterThan(20)
  })

  it('[id] 경로가 부르는 service 함수가 policy.ts 의 정책으로 막는다', () => {
    const bad: string[] = []
    for (const entry of dynamic) {
      const calls = serviceCalls(targetOf(entry))
      if (!calls) { bad.push(`${urlOf(entry)} — service 를 거치지 않는다(절대 규칙 1)`); continue }
      for (const p of calls.problems) bad.push(`${urlOf(entry)} — ${p}`)
      for (const g of calls.groups) {
        const svc = code(read(g.service))
        const fns = functions(svc)
        const policies = policiesIn(svc)
        for (const n of g.names) {
          if (!fns.has(n)) { bad.push(`${urlOf(entry)} → ${n} 를 ${rel(g.service)} 에서 못 찾았다`); continue }
          if (!reachesPolicy(n, fns, policies)) bad.push(`${urlOf(entry)} → ${n} 가 정책으로 막지 않는다(!정책(...) → throw)`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})

// ── 내려받기 지점 ────────────────────────────────────────

type Point = { url: string; fn: string; policy: string; object: boolean }

/** 07-permissions "내려받기 지점" 표. 객체 칸이 `—` 로 시작하면 목록(객체 없음)이다. */
function declaredPoints(): Point[] {
  const md = readDoc('docs/design/07-permissions.md')
  const section = /### 내려받기 지점\n([\s\S]*?)\n(?:#{2,3} |\*\*)/.exec(md)
  if (!section) throw new Error('07-permissions.md 에서 "내려받기 지점" 표를 찾지 못했다')
  const out: Point[] = []
  for (const line of section[1]!.split('\n')) {
    const cells = line.split('|').map((c) => c.trim())
    if (cells.length < 6 || /^-+$/.test(cells[1]!) || cells[1] === '경로') continue
    const tick = (s: string) => /`([^`]+)`/.exec(s)?.[1] ?? ''
    out.push({ url: tick(cells[1]!), fn: tick(cells[2]!), policy: tick(cells[3]!), object: !cells[4]!.startsWith('—') })
  }
  return out
}

/** 파일로 내려주는 응답을 만드는 진입점. core/http/download.ts 의 fileResponse 나 머리를 직접 적는 것. */
const DOWNLOAD = /\bfileResponse\s*\(|content-disposition/i
const downloads = entries.filter((e) => DOWNLOAD.test(code(read(targetOf(e)))))

/** 표의 함수가 정의된 곳 — 모듈 service 또는 core/app. */
function definitionOf(fn: string): { file: string; body: string; policies: string[] } | null {
  const files = [
    ...readdirSync(join(ROOT, 'modules')).map((m) => join(ROOT, 'modules', m, 'service.ts')).filter(existsSync),
    ...walk(join(ROOT, 'core/app')).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')),
  ]
  for (const f of files) {
    const src = code(read(f))
    const body = functions(src).get(fn)
    if (body) return { file: f, body, policies: policiesIn(src) }
  }
  return null
}

describe('절대 규칙 7 — 첨부 다운로드·내보내기: 내려받기는 표에 있는 것뿐이고, 객체로 정책을 먼저 묻는다', () => {
  const points = declaredPoints()

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(points.length, '07-permissions 의 표에서 행을 못 읽었다').toBeGreaterThanOrEqual(3)
    expect(points.every((p) => p.url && p.fn && p.policy), '표의 칸을 못 읽었다').toBe(true)
    expect(downloads.length, '내려받기 진입점을 못 찾았다').toBeGreaterThanOrEqual(3)
  })

  it('내려받기 진입점이 07-permissions 의 표와 같다 — 표에 없는 내려받기를 만들지 않는다', () => {
    expect(downloads.map(urlOf).sort()).toEqual(points.map((p) => p.url).sort())
  })

  it('표의 진입점은 표의 함수를 부른다', () => {
    const bad: string[] = []
    for (const p of points) {
      const entry = downloads.find((e) => urlOf(e) === p.url)
      if (!entry) continue // 위 검사가 잡는다
      if (!new RegExp(`\\b${p.fn}\\s*\\(`).test(code(read(targetOf(entry))))) bad.push(`${p.url} 가 ${p.fn} 를 부르지 않는다`)
    }
    expect(bad).toEqual([])
  })

  it('표의 함수가 표의 정책을 묻고, 객체가 있으면 객체를 넘겨 파일을 읽기 전에 묻는다', () => {
    const bad: string[] = []
    for (const p of points) {
      const def = definitionOf(p.fn)
      if (!def) { bad.push(`${p.fn} 를 modules/*/service.ts · core/app 에서 못 찾았다`); continue }
      if (!def.policies.includes(p.policy)) { bad.push(`${rel(def.file)} 가 ${p.policy} 를 들여오지 않는다`); continue }
      const call = new RegExp(`\\b${p.policy}\\s*\\(([^()]*)\\)`).exec(def.body)
      if (!call) { bad.push(`${p.fn} 가 ${p.policy} 를 부르지 않는다`); continue }
      if (!p.object) continue
      if (call[1]!.split(',').filter((a) => a.trim()).length < 2) bad.push(`${p.fn} 가 ${p.policy} 에 객체를 넘기지 않는다`)
      const readAt = def.body.search(/\.get\s*\(/)
      if (readAt < 0) bad.push(`${p.fn} 에서 파일 읽기(.get)를 못 찾았다 — 순서를 볼 수 없다`)
      else if (call.index! > readAt) bad.push(`${p.fn} 가 파일을 읽은 뒤에 ${p.policy} 를 묻는다`)
    }
    expect(bad).toEqual([])
  })

  it('객체를 받는 정책은 policy.ts 에서도 객체를 받는다', () => {
    const policy = code(read(join(ROOT, 'core/domain/auth/policy.ts')))
    const bad: string[] = []
    for (const p of points) {
      const m = new RegExp(`export const ${p.policy}\\s*=\\s*\\(([^)]*)\\)`).exec(policy)
      if (!m) { bad.push(`policy.ts 에 ${p.policy} 가 없다`); continue }
      const params = m[1]!.split(',').filter((x) => x.trim() && !/^\s*_/.test(x))
      if (p.object && params.length < 2) bad.push(`${p.policy} 가 객체를 받지 않는다 — 표는 객체 단위다`)
    }
    expect(bad).toEqual([])
  })
})
