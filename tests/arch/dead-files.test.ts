import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/**
 * 아무도 import 하지 않는 모듈 · core 파일을 막는다(리뷰 31 R-26).
 *
 * PR #60 에 첫 초안 `modules/cost/dash-rules.ts`(284줄)가 stash 에서 되살아나 들어갔다. `tsc` · 테스트 · 층 검사가 모두
 * 통과했고 리뷰도 쓰이는 파일로 적었다 — 같은 이름의 함수가 두 벌 남으면 다음 작업이 엉뚱한 쪽을 고친다.
 *
 * 읽는 법 — 앱에 들어가는 파일(`app/` · `core/` · `modules/` · `lib/` · 루트의 `proxy.ts` 등 · `scripts/`)의 정적 import ·
 * re-export · 지연 `import()` 를 모두 따라가, `modules/**` 와 `core/**` 의 파일 가운데 **테스트 아닌 파일에서 한 번도
 * 불리지 않는 것**을 찾는다. 테스트만 부르는 파일도 앱에서는 죽은 파일이라 걸린다.
 */

const ROOT = process.cwd()

/** 앱 코드를 담는 곳 — 여기서 import 를 읽는다. 테스트 파일(`*.test.*`)과 `tests/` · `e2e/` 는 부르는 쪽에서 뺀다. */
const IMPORTER_DIRS = ['app', 'core', 'modules', 'lib', 'scripts']
// 시드도 부르는 쪽이다 — 설치 · 배포마다 도는 진입점(`npm run db:seed`). 시연 계정 되돌리기(`core/app/access/demo.ts`)를 시드만 부른다(리뷰 R-51)
const IMPORTER_ROOT_FILES = ['proxy.ts', 'instrumentation.ts', 'next.config.ts', 'prisma.config.ts', 'prisma/seed.ts']

/** 죽은 파일인지 볼 곳 */
const CANDIDATE_DIRS = ['core', 'modules']

/**
 * 진입점 — 다른 파일이 import 하지 않아도 쓰이는 파일. 이유를 한 줄씩 적는다. 새 줄은 이유를 적을 수 있을 때만 더한다.
 */
const ENTRY: { test: (rel: string) => boolean; why: string }[] = [
  { test: (f) => /^modules\/[^/]+\/reads\.ts$/.test(f), why: '모듈이 다른 모듈에 여는 창구(CLAUDE.md 절대 규칙 3) — 지금 부르는 곳이 없어도 창구다' },
  { test: (f) => /^modules\/[^/]+\/ui\.ts$/.test(f), why: '모듈이 다른 모듈 화면에 여는 조각 창구(절대 규칙 3)' },
]

const isTest = (f: string) => /\.test\.tsx?$/.test(f) || f.startsWith('tests/') || f.startsWith('e2e/')

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(join(ROOT, dir))) return out
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out)
    else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(rel)
  }
  return out
}

/** import · export from · import() 의 지정자. 주석 안의 글자는 거의 없지만 `from '...'` 꼴만 잡아 오탐을 줄인다. */
function specifiers(text: string): string[] {
  const out: string[] = []
  const re = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g
  for (const m of text.matchAll(re)) out.push((m[1] ?? m[2] ?? m[3])!)
  return out
}

/** 지정자를 저장소 안의 파일 경로로. 바깥 패키지면 null. */
function resolveSpec(from: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = join(ROOT, spec.slice(2))
  else if (spec.startsWith('.')) base = resolve(ROOT, dirname(from), spec)
  else return null
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(c) && statSync(c).isFile()) return relative(ROOT, c).split('\\').join('/')
  }
  return null
}

function importedFiles(): Set<string> {
  const importers = [...IMPORTER_DIRS.flatMap((d) => walk(d)), ...IMPORTER_ROOT_FILES.filter((f) => existsSync(join(ROOT, f)))]
    .filter((f) => !isTest(f))
  const used = new Set<string>()
  for (const f of importers) {
    for (const spec of specifiers(readFileSync(join(ROOT, f), 'utf8'))) {
      const hit = resolveSpec(f, spec)
      if (hit) used.add(hit)
    }
  }
  return used
}

function deadFiles(): string[] {
  const used = importedFiles()
  return CANDIDATE_DIRS.flatMap((d) => walk(d))
    .filter((f) => !isTest(f))
    .filter((f) => !ENTRY.some((e) => e.test(f)))
    .filter((f) => !used.has(f))
    .sort()
}

describe('아무도 import 하지 않는 모듈 · core 파일이 없다 — R-26', () => {
  it('읽는 장치가 실제 import 를 찾는다(빈 결과로 초록이 되지 않게)', () => {
    const used = importedFiles()
    expect(used.size).toBeGreaterThan(200)
    // 정적 import · 지연 import() · re-export 를 하나씩
    expect(used.has('core/slots.ts')).toBe(true)
    expect(used.has('modules/cost/pages/dash-software.tsx')).toBe(true) // slot.ts 의 load: () => import(...)
    expect(used.has('modules/cost/api/asset-purchase.ts')).toBe(true) // app/api 의 export { PUT } from
  })

  it('진입점 목록마다 이유가 있다', () => {
    for (const e of ENTRY) expect(e.why.trim().length).toBeGreaterThan(10)
  })

  it('modules · core 의 테스트 아닌 파일은 모두 어딘가에서 불린다', () => {
    expect(deadFiles(), '아무도 부르지 않는 파일 — 지우거나, 진입점이면 ENTRY 에 이유와 함께 적는다').toEqual([])
  })
})
