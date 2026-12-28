import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 제품 이름 K-ITAM(03-decisions 13-132 · 리뷰 R-56) — 코드 · 문서에 옛 이름 `asset-ledger` 가 돌아오지 않는다.
 * 화면 글자의 "자산관리 시스템" · "자산 원장" 은 06-glossary "쓰지 않는 말" 표가 막는다(glossary.test.ts).
 *
 * 남겨 두는 글자 둘 — 06-glossary "제품 이름" 이 정본이다.
 * - `admin@asset-ledger.local` — 시드의 기본 계정 이메일. 설치본마다 이 이메일로 기본 계정을 찾는다(바꾸면 계정이 하나 더 생긴다).
 * - `asset-ledger-verify.vercel.app` — 예전 시연 주소. 새 주소로 넘기려고 붙여 둔다(`vercel.json`, 05-operations).
 *
 * 보지 않는 곳 — 리뷰 기록 · 지난 기록 · 조사 문서(`docs/review/` · `docs/records/` · `docs/survey/` — 지난 결정이 옛 이름을 인용한다), 단계 안내서(`docs/implementation/step-*.md`),
 * 화면 시안(`docs/design/mockup/`), 용어집(물러난 말을 적는 곳), 이 가드 자신.
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 보는 파일이 적으면 빨갛다.
 */

const ROOT = process.cwd()
const OLD = /asset-ledger/i
const KEPT = ['admin@asset-ledger.local', 'asset-ledger-verify.vercel.app']
const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'test-results', 'playwright-report', 'coverage'])
const EXT = /\.(?:ts|tsx|js|mjs|cjs|json|md|sh|ya?ml|sql|prisma|conf|example)$|^(?:Dockerfile|\.gitignore|\.dockerignore)$/
const SKIP = [
  /^docs\/(?:review|records|survey)\//,
  /^docs\/implementation\/step-[^/]+\.md$/,
  /^docs\/design\/mockup\//,
  /^docs\/rulebook\/06-glossary\.md$/,
  /^tests\/arch\/product-name\.test\.ts$/,
  /^\.claude\//,
]

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name)) return []
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : EXT.test(name) ? [p] : []
  })
}

const rel = (f: string) => relative(ROOT, f).split('\\').join('/')

/** 남겨 두는 글자를 지운 뒤 옛 이름이 남은 줄 번호들 */
function oldNameLines(text: string): number[] {
  return text.split('\n').flatMap((line, i) => {
    let rest = line
    for (const k of KEPT) rest = rest.split(k).join('')
    return OLD.test(rest) ? [i + 1] : []
  })
}

describe('제품 이름 K-ITAM — 옛 이름 asset-ledger 가 코드 · 문서에 없다(13-132)', () => {
  const files = walk(ROOT).filter((f) => !SKIP.some((re) => re.test(rel(f))))

  it('가드가 빈 것을 보고 있지 않다 — 코드 · 문서를 많이 본다', () => {
    expect(files.length).toBeGreaterThan(500)
    for (const must of ['CLAUDE.md', 'package.json', 'docs/design/05-operations.md', 'prisma/seed.ts', 'e2e/helpers.ts', 'vercel.json']) {
      expect(files.map(rel), must).toContain(must)
    }
  })

  it('옛 이름을 잡고 남겨 두는 글자는 지나간다', () => {
    expect(oldNameLines('const KEY = "asset-ledger:x"\nok\nASSET-LEDGER')).toEqual([1, 3])
    expect(oldNameLines("email: 'admin@asset-ledger.local'\nhttps://asset-ledger-verify.vercel.app/ko")).toEqual([])
    expect(oldNameLines('nobody@asset-ledger.local')).toEqual([1])
  })

  it('남겨 두는 글자 밖에는 asset-ledger 가 없다', () => {
    const bad: string[] = []
    for (const f of files) for (const n of oldNameLines(readFileSync(f, 'utf8'))) bad.push(`${rel(f)}:${n}`)
    expect(bad).toEqual([])
  })
})
