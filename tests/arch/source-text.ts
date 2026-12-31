// 화면에 나가는 글자를 읽는 도우미 — 가드 여럿이 같은 읽기를 쓴다(06-glossary "쓰지 않는 말" · 남은 날 "D-n" · 갱신 창 숫자).
// 테스트 파일이 아니다(이름이 `.test.ts` 가 아니다) — 가드가 import 한다.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()

/** 보는 곳 — `app/` · `core/` · `modules/` 의 `.ts` · `.tsx`. 라벨 파일과 화면만이 아니다(메뉴는 slot.ts, 오류 문구는 service.ts 에도 있다) */
export const SCAN_DIRS = ['app', 'core', 'modules']

/**
 * 주석을 지운다 — TypeScript 파서가 가른 토큰만 남기고 그 사이의 글자를 지운다. 줄 수는 그대로 둔다.
 *
 * 글자를 따라가며 `//` 를 찾는 식으로는 가르지 못한다. 그렇게 만들어 재 보니 정규식 `[/Edg\//, 'Edge']` 의
 * `\//` 뒤를 주석으로 읽어 그 줄의 `'Edge'` 를 지웠다(8줄 — `core/domain/access/device-label.ts` 일곱,
 * `core/app/eol/parse.ts` 하나). 지운 줄은 보지 못한 채 초록이 된다(07-pitfalls 56).
 * 파서는 정규식·JSX 글자 안의 `//` 를 글자로 읽는다. 문서 주석(JSDoc)은 노드로 잡히므로 따로 건너뛴다.
 */
export function stripComments(file: string, text: string): string {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, kind)
  const keep: [number, number][] = []
  const visit = (node: ts.Node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return
    const kids = node.getChildren(src)
    if (kids.length > 0) { kids.forEach(visit); return }
    // JSX 글자는 앞의 빈칸까지 글자다. 다른 토큰은 앞에 붙은 빈칸·주석을 뺀 자리부터다.
    const start = node.kind === ts.SyntaxKind.JsxText ? node.pos : node.getStart(src)
    if (node.end > start) keep.push([start, node.end])
  }
  visit(src)
  keep.sort((x, y) => x[0] - y[0])
  const blank = (gap: string) => gap.replace(/\S/g, '')
  let out = ''
  let at = 0
  for (const [from, to] of keep) {
    if (from < at) throw new Error(`${file}: 토큰이 겹친다(${from} < ${at}) — 주석 지우개가 이 파일을 읽지 못했다`)
    out += blank(text.slice(at, from)) + text.slice(from, to)
    at = to
  }
  return out + blank(text.slice(at))
}

export type Source = { file: string; text: string }

/**
 * 화면에 나가는 글자를 담은 파일 — 주석을 지운 글자와 함께. `pick` 을 주면 그 파일만 해석한다(리뷰 R-364).
 * 해석(`stripComments`)이 이 도우미 시간의 대부분이다. 보는 파일이 정해진 가드는 먼저 고르고 해석한다.
 * `pick` 의 둘째 인자는 주석을 지우기 전의 글자다 — 찾는 말이 원문에 없으면 주석을 지운 뒤에도 없다.
 */
export function screenSources(pick?: (file: string, raw: string) => boolean): Source[] {
  return screenFiles().flatMap((file) => {
    const raw = readFileSync(join(ROOT, file), 'utf8')
    return !pick || pick(file, raw) ? [{ file, text: stripComments(file, raw) }] : []
  })
}

/** 보는 파일의 경로만 — 테스트 파일 · `tests` 폴더 · `node_modules` 는 뺀다 */
export function screenFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) { if (e.name !== 'tests' && e.name !== 'node_modules') walk(rel); continue }
      if (!/\.tsx?$/.test(e.name) || /\.test\.tsx?$/.test(e.name)) continue
      out.push(rel)
    }
  }
  for (const d of SCAN_DIRS) walk(d)
  return out
}
