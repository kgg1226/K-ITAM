import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readDoc } from './doc-text'

/**
 * 설치처 설정값(03-decisions 13-292 · 리뷰 R-246, 05-operations "설치처 설정값").
 *
 * 앱 코드가 읽는 환경 변수 · 운영 예시 파일(`deploy/env.example`) · 운영 배포 설정의 앱 컨테이너(`deploy/compose.yml` 의 `x-app`)
 * · 05-operations 정본 표를 맞댄다. 예전에는 `ECOS_API_KEY` · `FEEDBACK_REPO` 를 앱이 읽는데 앱 컨테이너에 넘기지 않아,
 * 설치처가 `.env` 에 적어도 운영 앱에 닿지 않았다.
 *
 * - 앱이 읽는 값은 (개발 · 검증 전용이 아니면) 앱 컨테이너 `environment` 에 있다.
 * - 그중 배포가 만드는 값이 아니면 `deploy/env.example` 에도 있다 — 설치처가 있는 줄 안다.
 * - `deploy/env.example` 의 값은 모두 05-operations 표에 있고, 표의 값은 모두 예시 파일에 있다.
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 읽은 값이 없으면 빨갛다.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** 운영 예시 파일에 넣지 않는 개발 · 검증 전용 값. 이름 끝 `*` 은 그 머리로 시작하는 이름 전부. */
const DEV_ONLY = ['NODE_ENV', 'NEXT_RUNTIME', 'VERCEL', 'FILE_STORE', 'DEMO_*', 'E2E_*', 'SEED_ADMIN_PASSWORD']
/** 앱 컨테이너에는 있지만 배포 설정이 만들어 넘기는 값 — 예시 파일에 적지 않는다(05-operations "배포가 만드는 값"). */
const DERIVED = ['DATABASE_URL', 'BETTER_AUTH_URL', 'SCHEDULER']

const devOnly = (n: string) => DEV_ONLY.some((d) => (d.endsWith('*') ? n.startsWith(d.slice(0, -1)) : n === d))

const CODE_DIRS = ['app', 'core', 'lib', 'modules']
const ROOT_FILES = ['proxy.ts', 'instrumentation.ts', 'next.config.ts']

function codeFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`
    if (statSync(join(ROOT, p)).isDirectory()) {
      if (name === 'tests' || name === 'node_modules') continue
      out.push(...codeFiles(p))
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

/**
 * 코드가 읽는 이름. `process.env.X` · `process.env['X']` 와, 환경 객체를 받아 읽는 꼴(`env.X` · `env('X')` —
 * 회사 계정 로그인 · PC 보안 상태 · 클라우드 대조가 이렇게 읽는다)을 함께 센다.
 */
function namesInCode(text: string): string[] {
  const re = /process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[['"]([A-Z][A-Z0-9_]+)['"]\]|\benv\.([A-Z][A-Z0-9_]+)|\benv\(['"]([A-Z][A-Z0-9_]+)['"]\)/g
  return [...text.matchAll(re)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]!)
}

/** compose 의 `x-app:` 앵커 아래 `environment:` 의 열쇠. YAML 라이브러리 없이 들여쓰기로 읽는다. */
function appEnvironment(yml: string): string[] {
  const lines = yml.split('\n')
  const at = lines.findIndex((l) => /^x-app:/.test(l))
  if (at < 0) return []
  const env = lines.findIndex((l, i) => i > at && /^ {2}environment:\s*$/.test(l))
  if (env < 0) return []
  const out: string[] = []
  for (let i = env + 1; i < lines.length; i++) {
    const l = lines[i]!
    if (l.trim() === '' || /^\s*#/.test(l)) continue
    const m = /^ {4}([A-Z][A-Z0-9_]*):/.exec(l)
    if (!m) break
    out.push(m[1]!)
  }
  return out
}

function exampleNames(text: string): string[] {
  return [...text.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!)
}

/** 05-operations "### 설치처 설정값" 바로 아래 표의 첫 칸에 적힌 `이름` 들. */
function tableNames(md: string): string[] {
  const lines = md.split('\n')
  const at = lines.findIndex((l) => l.startsWith('### 설치처 설정값'))
  if (at < 0) return []
  const start = lines.findIndex((l, i) => i > at && l.startsWith('|'))
  const out: string[] = []
  for (let i = start + 2; i < lines.length && lines[i]!.startsWith('|'); i++) {
    const first = lines[i]!.split('|')[1] ?? ''
    out.push(...[...first.matchAll(/`([A-Z][A-Z0-9_]*)`/g)].map((m) => m[1]!))
  }
  return out
}

/** 앱이 읽는데 앱 컨테이너 · 예시 파일에 없는 값. */
function missing(code: string[], compose: string[], example: string[]) {
  const need = [...new Set(code)].filter((n) => !devOnly(n)).sort()
  return {
    notInCompose: need.filter((n) => !compose.includes(n)),
    notInExample: need.filter((n) => !DERIVED.includes(n) && !example.includes(n)),
  }
}

const code = [...CODE_DIRS.flatMap(codeFiles), ...ROOT_FILES].flatMap((f) => namesInCode(read(f)))
const yml = read('deploy/compose.yml')
const compose = appEnvironment(yml)
const exampleText = read('deploy/env.example')
const example = exampleNames(exampleText)
const table = tableNames(readDoc('docs/design/05-operations.md'))

describe('설치처 설정값 — 앱 코드 · env.example · compose · 05-operations 표 (13-292 · 리뷰 R-246)', () => {
  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(new Set(code).size, '코드가 읽는 값을 못 찾았다').toBeGreaterThan(20)
    expect(compose.length, 'compose x-app environment 를 못 읽었다').toBeGreaterThan(15)
    expect(example.length, 'deploy/env.example 을 못 읽었다').toBeGreaterThan(30)
    expect(table.length, '05-operations "설치처 설정값" 표를 못 읽었다').toBeGreaterThan(30)
    // 환경 객체를 받아 읽는 꼴도 센다
    expect(code).toContain('OIDC_ISSUER')
    expect(code).toContain('INTUNE_CLIENT_SECRET')
    expect(code).toContain('CLOUD_AWS_REGION')
  })

  it('앱이 읽는 값은 앱 컨테이너에 넘기고, 배포가 만드는 값이 아니면 예시 파일에 있다', () => {
    expect(missing(code, compose, example)).toEqual({ notInCompose: [], notInExample: [] })
  })

  it('예전 빈 곳 — 소비자물가 키 · 제보 저장소를 빼면 이 테스트가 잡는다', () => {
    const drop = (text: string) => text.split('\n').filter((l) => !/\b(ECOS_API_KEY|FEEDBACK_REPO)\b/.test(l)).join('\n')
    const r = missing(code, appEnvironment(drop(yml)), exampleNames(drop(exampleText)))
    expect(r.notInCompose).toEqual(['ECOS_API_KEY', 'FEEDBACK_REPO'])
    expect(r.notInExample).toEqual(['ECOS_API_KEY', 'FEEDBACK_REPO'])
  })

  it('예시 파일의 값은 모두 05-operations 표에 있고, 표의 값은 모두 예시 파일에 있다', () => {
    expect(example.filter((n) => !table.includes(n))).toEqual([])
    expect(table.filter((n) => !example.includes(n))).toEqual([])
  })

  it('파랑 · 초록 두 벌이 같은 묶음(x-app)을 쓴다', () => {
    expect(yml).toMatch(/^ {2}app-blue:\n {4}<<: \*app$/m)
    expect(yml).toMatch(/^ {2}app-green:\n {4}<<: \*app$/m)
  })
})
