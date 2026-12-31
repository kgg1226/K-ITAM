// Windows 빌드 번호 표(docs/flows/eol.md "Windows 빌드 번호") ↔ 코드의 WINDOWS_BUILDS 대조 — 03-decisions 13-419 · 리뷰 R-375.
// 표에 없는 빌드는 자산의 OS 칸을 변경하지 않으므로, 문서와 코드 중 한쪽만 갱신하면 업데이트한 PC 가 이전 버전의 종료일로 판정된다.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WINDOWS_BUILDS } from '@/core/domain/endpoint/parse'

const DOC = readFileSync(join(__dirname, '..', '..', 'docs/flows/eol.md'), 'utf8')

/** "### Windows 빌드 번호" 절의 표 — 한 줄에 빌드 · 릴리스 두 쌍 */
function documented(): Record<string, string> {
  const lines = DOC.split('\n')
  const at = lines.findIndex((l) => l.startsWith('### Windows 빌드 번호'))
  expect(at, 'flows/eol 에 "### Windows 빌드 번호" 절이 없다').toBeGreaterThan(-1)
  const end = lines.findIndex((l, i) => i > at && l.startsWith('#'))
  const out: Record<string, string> = {}
  for (const l of lines.slice(at + 1, end === -1 ? undefined : end)) {
    for (const m of l.matchAll(/\| (\d{5}) \| `([^`]+)`/g)) out[m[1]!] = m[2]!
  }
  return out
}

describe('Windows 빌드 번호 표', () => {
  it('문서의 표와 코드의 표가 같다', () => {
    const doc = documented()
    expect(Object.keys(doc).length).toBeGreaterThan(0)
    expect({ ...WINDOWS_BUILDS }).toEqual(doc)
  })
})
