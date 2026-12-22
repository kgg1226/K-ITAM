import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * 사람 이름 검사(03-decisions 13-297 · 리뷰 R-250).
 *
 * - 저장소 글(.md · .ts · .tsx · .json · .yml · .html)에 "두세 글자 + 님" 호칭이 허용 목록 밖이면 실패한다.
 * - 환경값 BLOCKED_NAMES(쉼표 구분)에 든 이름이 있으면 실패한다. 값이 없으면 그 검사만 건너뛴다.
 * - 실패 메시지는 파일 · 줄과 종류만 보이고 이름을 찍지 않는다.
 * - CI 는 PR 제목 · 본문 · 커밋 메시지를 같은 함수로 본다(.github/workflows/names.yml). 본문의 "Requested by" 줄도 실패.
 *
 * 이 파일의 가짜 이름은 글자를 이어 붙여 만든다 — 그대로 적으면 이 검사가 이 파일을 막는다.
 */

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

type Issue = { line: number; kind: string }
const lib = (await import(pathToFileURL(join(ROOT, '.github/scripts/public-names.mjs')).href)) as {
  ALLOWED: string[]
  readNames: (raw: string | undefined) => string[]
  findIssues: (text: string, names?: string[]) => Issue[]
  requestedByLines: (body: string) => number[]
  scanRepo: (root: string, names?: string[]) => string[]
  scanPr: (title: string, body: string, names?: string[]) => string[]
  scanCommits: (raw: string, names?: string[]) => string[]
  repoFiles: (root: string) => string[]
}

/** 지어낸 이름 — 성 하나 + 이름 두 글자를 이어 붙인다. */
const fake = '도' + '하윤'
const HON = '님'

describe('저장소 글', () => {
  it('검사할 파일을 읽었다 — 문서 · 코드 · 설정이 모두 들어 있다', () => {
    const files = lib.repoFiles(ROOT)
    expect(files).toContain('CLAUDE.md')
    expect(files).toContain('tests/arch/public-names.test.ts')
    expect(files).toContain('.github/workflows/ci.yml')
    expect(files).toContain('docs/design/03-flows.md')
    expect(files.some((f) => /(^|\/)(node_modules|\.next|\.git)\//.test(f) || f.endsWith('.png'))).toBe(false)
  })

  it('허용 목록 밖 호칭 · 이름 목록의 이름이 없다', () => {
    const problems = lib.scanRepo(ROOT, lib.readNames(process.env.BLOCKED_NAMES))
    expect(problems, '사람 이름 대신 역할명(운영자 · 개발 · 디자인 · 기획)으로 고친다(13-297)').toEqual([])
  })
})

describe('판정', () => {
  it('호칭 — 지어낸 이름 + 님은 실패, 일반 호칭 · "아님" 은 통과', () => {
    expect(lib.findIssues(`첫 줄\n${fake}${HON}이 정했습니다`)).toEqual([{ line: 2, kind: '호칭' }])
    expect(lib.findIssues(`${fake.slice(1)}${HON} 답`)).toEqual([{ line: 1, kind: '호칭' }])
    expect(lib.findIssues(lib.ALLOWED.join(' · '))).toEqual([])
    expect(lib.findIssues('그것은 결정이 아님. 운영자 답')).toEqual([])
  })

  it('이름 목록 — 호칭 없는 이름도 잡고, 목록이 없으면 건너뛴다', () => {
    const names = lib.readNames(` ${fake} , , 가`)
    expect(names).toEqual([fake])
    expect(lib.findIssues(`근거: ${fake} 답`, names)).toEqual([{ line: 1, kind: '이름 목록' }])
    expect(lib.findIssues(`근거: ${fake} 답`, lib.readNames(undefined))).toEqual([])
  })

  it('알림에는 이름을 찍지 않는다 — 자리와 종류만', () => {
    const out = lib.scanPr(`${fake}${HON} 요청`, `본문\nRequested by ${fake}\n${fake} 확인`, [fake])
    expect(out).toEqual([
      'PR 제목 호칭',
      'PR 제목 이름 목록',
      'PR 본문 2번째 줄 이름 목록',
      'PR 본문 3번째 줄 이름 목록',
      'PR 본문 2번째 줄 Requested by 줄',
    ])
    expect(out.join('\n')).not.toContain(fake)
  })

  it('커밋 메시지 — git log 출력(해시 NUL 본문 SOH)을 읽고 해시 앞 일곱 자리와 줄만 보인다', () => {
    const raw = `${'a'.repeat(40)}\0제목\n\n${fake}${HON} 확인\n\x01\n${'b'.repeat(40)}\0운영자 확인\n\x01`
    expect(lib.scanCommits(raw)).toEqual(['커밋 aaaaaaa 3번째 줄 호칭'])
  })

  it('"Requested by" 줄 — 글머리 · 굵게 표시가 붙어도 잡는다', () => {
    expect(lib.requestedByLines('a\n- Requested by x\n**Requested by** y\n요청자 없음')).toEqual([2, 3])
  })
})

describe('CI', () => {
  const yml = read('.github/workflows/names.yml')

  it('PR 을 열거나 · 푸시하거나 · 본문을 고칠 때 돈다', () => {
    expect(yml).toMatch(/pull_request:\s*\n\s*types: \[opened, synchronize, reopened, edited\]/)
  })

  it('읽기 권한만 — 자동으로 고치지 않는다', () => {
    expect(yml).toMatch(/^permissions:\s*\n\s*contents: read\s*$/m)
    expect(yml).not.toMatch(/write/)
  })

  it('PR 제목 · 본문은 환경값으로만 넘긴다 — run 글에 직접 넣지 않는다', () => {
    const run = yml.slice(yml.indexOf('run: |'))
    expect(run).not.toMatch(/\$\{\{/)
    expect(run).toContain('git log --format=\'%H%x00%B%x01\' "$BASE_SHA..$HEAD_SHA"')
    expect(run).toContain('node .github/scripts/public-names.mjs')
    expect(yml).toContain('PR_BODY: ${{ github.event.pull_request.body }}')
    expect(yml).toContain('BLOCKED_NAMES: ${{ secrets.BLOCKED_NAMES }}')
    expect(yml).toContain('fetch-depth: 0')
  })
})

describe('규칙 문서', () => {
  it('00-protocol · CLAUDE.md 에 역할명 규칙이 있다', () => {
    expect(read('docs/review/00-protocol.md')).toContain('**사람은 역할명(운영자 · 개발 · 디자인 · 기획)으로 쓴다**(03-decisions 13-297)')
    expect(read('CLAUDE.md')).toContain('**사람 이름(13-297)**')
  })
})
