import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ATTR_TEMPLATES } from '@/modules/classification/templates'
import { ATTR_TYPES, isValidKey, reservedAttrError } from '@/modules/classification/rules'

/**
 * 기본 속성 템플릿(03-flows 23, 단계 U-11)은 **코드의 상수**다. 표가 없으니 DB 제약도 없다 — 키 규칙 · 형식 · 예약 키 ·
 * 문서의 표와 같은지를 여기서 본다. 템플릿을 고치려면 03-flows 23 의 표부터 고친다(한쪽만 고치면 빨개진다).
 */

type DocAttr = { key: string; label: string; type: string; required: boolean; optionCount: number | null }

/** 03-flows "## 23" 의 "템플릿 | 속성" 표. 한 칸은 `` `key` 라벨 · type(선택지)(필수) `` 를 ` / ` 로 잇는다. */
function docTemplates(): { name: string; attrs: DocAttr[] }[] {
  const md = readFileSync(join(process.cwd(), 'docs/design/03-flows.md'), 'utf8')
  const section = /\n## 23 [^\n]*\n([\s\S]*?)(?:\n## |$)/.exec(md)
  if (!section) throw new Error('03-flows.md 에서 "## 23" 절을 찾지 못했다')
  const lines = section[1]!.split('\n')
  const head = lines.findIndex((l) => l.startsWith('| 템플릿 | 속성'))
  if (head < 0) throw new Error('"| 템플릿 | 속성" 표를 찾지 못했다')
  const out: { name: string; attrs: DocAttr[] }[] = []
  for (const line of lines.slice(head + 2)) {
    if (!line.startsWith('|')) break
    const [, name, cell] = line.split('|').map((c) => c.trim())
    const attrs = cell!.split(' / ').map((item) => {
      const m = /^`([^`]+)` (.+) · (text|number|select|date|boolean)(?:\(([^)]*)\))?(\(필수\))?$/.exec(item.trim())
      if (!m) throw new Error(`03-flows 23 의 "${name}" 칸을 읽지 못했다: ${item}`)
      const opts = m[3] === 'select' ? m[4] : undefined
      return {
        key: m[1]!, label: m[2]!, type: m[3]!,
        required: m[5] === '(필수)' || m[4] === '필수',
        optionCount: opts ? opts.split('·').length : null,
      }
    })
    out.push({ name: name!, attrs })
  }
  return out
}

describe('기본 속성 템플릿은 03-flows 23 의 표와 같고 속성 규칙을 지킨다', () => {
  const doc = docTemplates()

  it('가드가 빈 것을 보고 있지 않다 — 템플릿 여덟', () => {
    expect(doc).toHaveLength(8)
    expect(ATTR_TEMPLATES).toHaveLength(8)
  })

  it('이름 · 키 · 라벨 · 형식 · 필수 · 선택지 수가 문서와 같다(순서까지)', () => {
    expect(ATTR_TEMPLATES.map((t) => t.name)).toEqual(doc.map((t) => t.name))
    for (const [i, t] of ATTR_TEMPLATES.entries()) {
      const d = doc[i]!
      expect(t.attrs.map((a) => ({
        key: a.key, label: a.label, type: a.type, required: a.required, optionCount: a.options ? a.options.length : null,
      })), t.name).toEqual(d.attrs)
    }
  })

  it('키는 속성 키 규칙, 형식은 다섯 가지, 선택지는 select 에만 — 같은 템플릿 안에서 키가 겹치지 않는다', () => {
    for (const t of ATTR_TEMPLATES) {
      expect(new Set(t.attrs.map((a) => a.key)).size, `${t.name} 에 같은 키가 둘`).toBe(t.attrs.length)
      for (const a of t.attrs) {
        expect(isValidKey(a.key), `${t.name} · ${a.key} 가 키 규칙에 맞지 않는다`).toBe(true)
        expect(ATTR_TYPES, `${t.name} · ${a.key}`).toContain(a.type)
        if (a.type === 'select') {
          expect(a.options?.length ?? 0, `${t.name} · ${a.key} 선택지`).toBeGreaterThan(0)
          expect(new Set(a.options).size, `${t.name} · ${a.key} 선택지가 겹친다`).toBe(a.options!.length)
        } else {
          expect(a.options, `${t.name} · ${a.key} 는 select 가 아닌데 선택지가 있다`).toBeNull()
        }
      }
    }
  })

  it('예약 키 · 라벨(자산의 고정 칸)을 쓰지 않는다 — 02-data-model "attr_def"', () => {
    for (const t of ATTR_TEMPLATES) {
      for (const a of t.attrs) {
        expect(reservedAttrError({ key: a.key, label: a.label }), `${t.name} · ${a.key}`).toBeNull()
      }
    }
  })

  it('비밀 값을 담는 칸을 두지 않는다 — 비밀번호 · 토큰 · 키 대신 "보관 위치"', () => {
    const secret = /(password|passwd|secret|token|api_key|private_key|license_key$)/
    for (const t of ATTR_TEMPLATES) {
      for (const a of t.attrs) expect(secret.test(a.key), `${t.name} · ${a.key}`).toBe(false)
    }
  })
})
