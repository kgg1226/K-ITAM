// 분리한 문서를 읽는 도우미 — 원래 문서의 "문서 구성" 표를 따라 모든 파일을 이어 한 글로 돌려준다(03-decisions 13-382).
// 절을 다른 파일로 옮겨도 가드는 수정하지 않는다. 테스트 파일이 아니다(이름이 `.test.ts` 가 아니다) — 가드가 import 한다.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ROOT = process.cwd()
const INDEX = '## 문서 구성'

/** "문서 구성" 표에 있는 파일 경로. 표가 없는 문서는 빈 목록이다. 같은 폴더의 파일은 이름만, 다른 폴더의 파일은 `docs/` 부터 적는다 */
export function docParts(path: string): string[] {
  const lines = readFileSync(join(ROOT, path), 'utf8').split('\n')
  const at = lines.indexOf(INDEX)
  if (at < 0) return []
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '))
  const files = lines
    .slice(at, end < 0 ? undefined : end)
    .filter((l) => l.startsWith('|'))
    .flatMap((l) => [...l.matchAll(/`([\w./-]+\.md)`/g)].map((m) => m[1]!))
  if (files.length === 0) throw new Error(`${path} 의 "문서 구성" 표에서 파일을 찾지 못했다`)
  return [...new Set(files)].map((f) => (f.startsWith('docs/') ? f : `${dirname(path)}/${f}`))
}

/** 원래 문서와 분리한 문서를 이은 글. 표에 있는 파일이 없으면 던진다 */
export function readDoc(path: string): string {
  return [path, ...docParts(path)].map((p) => readFileSync(join(ROOT, p), 'utf8')).join('\n')
}
