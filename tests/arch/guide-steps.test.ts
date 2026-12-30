import { describe, expect, it } from 'vitest'
import { guideStepEntries } from '@/core/slots'
import { START_ORDER } from '@/core/domain/start-order'

// 시작 순서 · 업무 안내의 단계 등록(04-architecture-slots `guideSteps`, flows/core-common 49 · 03-decisions 13-396 · 리뷰 R-342).
// 순서는 core/domain 의 목록 하나가 정하고 단계는 모듈이 등록한다 — 목록과 등록이 어긋나면 카드가 조용히 사라지므로 여기서 막는다.
describe('시작 순서 — 목록과 모듈 등록이 맞는다', () => {
  const all = guideStepEntries()

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(START_ORDER.length).toBe(6)
    expect(all.length).toBeGreaterThanOrEqual(6)
  })

  it('목록의 단계마다 등록이 정확히 하나다', () => {
    for (const id of START_ORDER) expect(all.filter((g) => g.id === id).length, id).toBe(1)
  })

  it('목록에 없는 단계의 등록이 없다', () => {
    expect(all.filter((g) => !(START_ORDER as readonly string[]).includes(g.id)).map((g) => g.id)).toEqual([])
  })

  it('주소는 `/` 로 시작하는 앱 안의 화면이고, 같은 글의 버튼은 접근성 이름으로 구분한다', () => {
    for (const g of all) expect(g.href, g.id).toMatch(/^\/[a-z]/)
    const byButton = new Map<string, string[]>()
    for (const g of all) byButton.set(g.button, [...(byButton.get(g.button) ?? []), g.buttonName ?? g.button])
    for (const [button, names] of byButton) {
      expect(new Set(names).size, `"${button}" 버튼 ${names.length}개`).toBe(names.length)
      // 보이는 글이 접근성 이름에 그대로 든다(WCAG 2.5.3 Label in Name)
      for (const n of names) expect(n.includes(button), n).toBe(true)
    }
  })
})
