import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * 문서만 바뀐 푸시는 배포하지 않는다(05-operations "배포", review R-17).
 * 판정은 `.github/scripts/release-gate.sh` 한 곳에 있다. 여기서는 임시 저장소에 커밋을 실제로 만들어 돌려 본다.
 *
 * 지키는 것 — 문서는 `docs/**` 와 `*.md` 다 · 푸시 전체를 본다 · **판정할 수 없으면 배포한다**(07-pitfalls 56).
 * "배포하지 않는다" 가 나오는 길은 하나뿐이어야 한다.
 */

const SCRIPT = join(process.cwd(), '.github/scripts/release-gate.sh')
let repo = ''

const env = (() => {
  // CI 에서는 이 테스트를 도는 단계에도 GITHUB_OUTPUT 이 잡혀 있다. 넘기면 스크립트가 그 파일에 쓴다.
  const { GITHUB_OUTPUT: _drop, ...rest } = process.env
  return { ...rest, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' }
})()
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim()

/** 파일들을 쓰고(값이 null 이면 지운다) 커밋 하나를 만든다. 만든 커밋의 해시를 돌려준다. */
function commit(files: Record<string, string | null>, message = 'c'): string {
  for (const [path, body] of Object.entries(files)) {
    if (body === null) { git('rm', '-q', '--', path); continue }
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), body)
  }
  git('add', '-A')
  git('commit', '-q', '--allow-empty', '-m', message)
  return git('rev-parse', 'HEAD')
}

function gate(before: string, after: string): { deploy: string; reason: string } {
  const out = execFileSync('bash', [SCRIPT, before, after], { cwd: repo, env, encoding: 'utf8' })
  const lines = out.trim().split('\n')
  const deploy = lines.find((l) => l.startsWith('deploy='))?.slice('deploy='.length) ?? '(없음)'
  return { deploy, reason: lines.filter((l) => !l.startsWith('deploy=')).join(' ') }
}

let base = ''
beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'release-gate-'))
  git('init', '-q', '-b', 'main')
  base = commit({ 'app/page.tsx': 'a', 'deploy/deploy.sh': 's', 'docs/a.md': 'd', 'README.md': 'r' }, '처음')
})
afterAll(() => { if (repo) rmSync(repo, { recursive: true, force: true }) })

describe('문서만 바뀐 푸시는 배포하지 않는다', () => {
  it('docs/** 만 바뀜 → 배포하지 않는다', () => {
    const after = commit({ 'docs/a.md': 'd2', 'docs/design/그림.png': 'p' })
    expect(gate(base, after)).toMatchObject({ deploy: 'false' })
    expect(gate(base, after).reason).toContain('문서만 바뀌어 배포하지 않음 — 바뀐 파일 2개')
    base = after
  })

  it('*.md 는 어느 폴더에 있어도 문서다 — deploy/README.md, 최상위 CLAUDE.md', () => {
    const after = commit({ 'deploy/README.md': 'x', 'CLAUDE.md': 'y' })
    expect(gate(base, after).deploy).toBe('false')
    base = after
  })
})

describe('문서가 아닌 것이 하나라도 바뀌면 배포한다', () => {
  it('앱 코드', () => {
    const after = commit({ 'app/page.tsx': 'a2' })
    expect(gate(base, after).deploy).toBe('true')
    base = after
  })

  it('deploy/ 의 스크립트는 문서가 아니다', () => {
    const after = commit({ 'deploy/deploy.sh': 's2' })
    const r = gate(base, after)
    expect(r.deploy).toBe('true')
    expect(r.reason).toContain('deploy/deploy.sh')
    base = after
  })

  it('워크플로·잠금 파일도 문서가 아니다', () => {
    const after = commit({ '.github/workflows/ci.yml': 'w', 'package-lock.json': '{}' })
    expect(gate(base, after).deploy).toBe('true')
    base = after
  })

  it('문서와 코드가 섞임', () => {
    const after = commit({ 'docs/a.md': 'd3', 'core/x.ts': 'x' })
    expect(gate(base, after).deploy).toBe('true')
    base = after
  })

  it('이름에 빈칸과 한글이 있는 코드 파일', () => {
    const after = commit({ 'scripts/복구 명령.ts': 'k' })
    expect(gate(base, after).deploy).toBe('true')
    base = after
  })
})

describe('푸시 전체를 본다 — 마지막 커밋만 보지 않는다', () => {
  it('코드 커밋 뒤에 문서 커밋이 얹힌 푸시 → 배포한다', () => {
    const before = base
    commit({ 'core/y.ts': 'y' }, '코드')
    const after = commit({ 'docs/b.md': 'b' }, '문서')
    expect(gate(before, after).deploy).toBe('true')
    base = after
  })

  it('문서 커밋 둘이 얹힌 푸시 → 배포하지 않는다', () => {
    const before = base
    commit({ 'docs/b.md': 'b2' }, '문서 1')
    const after = commit({ 'docs/c.md': 'c' }, '문서 2')
    expect(gate(before, after).deploy).toBe('false')
    base = after
  })

  it('스크립트를 docs/ 아래 .md 로 옮김 → 배포한다(옛 이름도 본다)', () => {
    const before = base
    git('mv', 'deploy/deploy.sh', 'docs/deploy-옛것.md')
    const after = commit({}, '옮김')
    const r = gate(before, after)
    expect(r.deploy, '이름 바꾸기를 따라가면 새 이름(docs/…md)만 보여 "문서만" 으로 읽힌다').toBe('true')
    expect(r.reason).toContain('deploy/deploy.sh')
    base = after
  })

  it('코드 파일 하나를 지우기만 함 → 배포한다', () => {
    const after = commit({ 'core/x.ts': null }, '지움')
    expect(gate(base, after).deploy).toBe('true')
    base = after
  })
})

describe('판정할 수 없으면 배포한다', () => {
  const ZERO = '0'.repeat(40)

  it('푸시 전 머리가 0 으로만 됨(새 가지)', () => {
    expect(gate(ZERO, base)).toMatchObject({ deploy: 'true' })
    expect(gate(ZERO, base).reason).toContain('판정할 수 없다')
  })

  it('푸시 전 머리가 이 저장소에 없음(강제 푸시)', () => {
    expect(gate('1234567890abcdef1234567890abcdef12345678', base).deploy).toBe('true')
  })

  it('푸시 후 머리가 없음', () => {
    expect(gate(base, 'fedcba0987654321fedcba0987654321fedcba09').deploy).toBe('true')
  })

  it('머리를 받지 못함(빈 값)', () => {
    expect(gate('', base).deploy).toBe('true')
    expect(gate(base, '').deploy).toBe('true')
  })

  it('바뀐 파일이 없음', () => {
    expect(gate(base, base).deploy).toBe('true')
    const after = commit({}, '빈 커밋')
    expect(gate(base, after).deploy).toBe('true')
    base = after
  })

  it('커밋이 아닌 것을 가리킴(나무 해시)', () => {
    const tree = git('rev-parse', 'HEAD^{tree}')
    expect(gate(tree, base).deploy).toBe('true')
  })
})
