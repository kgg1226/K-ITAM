import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { ATTACHMENT_EXTENSIONS } from '@/core/domain/attachment-kind'
import { readDoc } from './doc-text'

/**
 * 첨부 허용 형식(03-decisions 13-310 · 리뷰 R-262) — 05-operations "첨부 허용 형식" 표가 정본이고 코드는
 * `core/domain/attachment-kind.ts` 한 곳이다. 둘이 어긋나면 심사 때 내보인 목록과 실제로 받는 형식이 달라진다.
 *
 * **판정하지 못한 입력은 위반이다**(07-pitfalls 56) — 절이나 표 줄을 못 찾으면 빨갛다.
 */

const doc = readDoc('docs/design/05-operations.md')

describe('첨부 허용 형식 — 05-operations 표와 코드가 같다(13-310)', () => {
  it('표의 확장자 칸 = ATTACHMENT_EXTENSIONS', () => {
    const at = doc.indexOf('## 첨부 허용 형식')
    expect(at, '05-operations 에 "첨부 허용 형식" 절이 없다').toBeGreaterThanOrEqual(0)
    const section = doc.slice(at, doc.indexOf('\n## ', at + 1))
    const rows = section.split('\n').filter((l) => /^\| [^-|]/.test(l) && !l.startsWith('| 종류 '))
    expect(rows.length, '표 줄').toBe(Object.keys(ATTACHMENT_EXTENSIONS).length)
    const fromDoc = rows.flatMap((l) => l.split('|')[2]!.split('·').map((s) => s.trim()))
    expect(fromDoc).toEqual(Object.values(ATTACHMENT_EXTENSIONS).flat())
  })

  it('첨부 올리기는 형식 판정을 거친다 — 판정 함수를 부르는 곳이 lifecycle service 에 있다', () => {
    const svc = readFileSync('modules/lifecycle/service.ts', 'utf8')
    const body = svc.slice(svc.indexOf('export async function createAttachment'), svc.indexOf('await fileStore().put(', svc.indexOf('export async function createAttachment')))
    expect(body, '파일을 두기 전에 형식을 판정해야 한다').toMatch(/attachmentKind\(filename, input\.bytes\)/)
  })
})
