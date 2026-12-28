import { expect, test, type Page } from '@playwright/test'
import { kstDay, uniqueTag, unusedClassCode } from './helpers'

/**
 * 재무 개요의 하드웨어 감가상각 칸 색(01-structure R-148, 03-decisions 13-233 ③, design-system "차트"). 전체 월간 비용 추이의 셋째 칸과
 * "이번 달 구성" 막대의 하드웨어 몫 · 두 범례 견본이 `--cg` 다(범주색 `--c3` 아님). 셋째 범주로 `--c3` 를 쓰는 다른 막대(갱신 예정 구성)는
 * 그대로다. 밝은 · 어두운 둘 다 본다. 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */

async function colors(page: Page) {
  return page.getByRole('region', { name: '재무 개요' }).evaluate((root) => {
    const probe = (v: string) => {
      const el = document.createElement('i')
      el.style.background = `var(${v})`
      document.body.append(el)
      const c = getComputedStyle(el).backgroundColor
      el.remove()
      return c
    }
    const bg = (sel: string) => [...root.querySelectorAll(sel)].map((el) => getComputedStyle(el).backgroundColor)
    const fin = ''
    return {
      cg: probe('--cg'), c3: probe('--c3'),
      stack: bg(`${fin}.fin-stack__seg.fin-line__fill--g, ${fin}.fin-stack__legend .fin-line__tone--g`),
      parts: bg(`${fin}.fin__parts .fin__seg--hw`),
      c3Left: root.querySelectorAll(`${fin}.fin-line__fill--3, ${fin}.fin-line__tone--3`).length,
      seg3: bg(`${fin}.fin__seg--3`),
    }
  })
}

test('재무 개요의 하드웨어 감가상각 칸 · 이번 달 구성 하드웨어 몫이 --cg 다 (R-148)', async ({ page }) => {
  // 이번 달 감가상각 몫이 있게 — 내용연수 4년 분류의 자산 하나, 6개월 전 취득 ₩4,800,000(달마다 ₩100,000)
  const tag = uniqueTag(5)
  const cls = await page.request.post('/api/classification/classes', {
    data: { parentId: null, name: `E2E 감가 장비 ${tag}`, code: await unusedClassCode(page, 'Q') },
  })
  expect(cls.status()).toBe(201)
  const { id: classId, version: classVersion } = (await cls.json()) as { id: string; version: number }
  // 내용연수는 만들 때가 아니라 분류 편집에서 받는다
  expect((await page.request.patch(`/api/classification/classes/${classId}`, { data: { version: classVersion, usefulLifeYears: 4 } })).ok()).toBe(true)
  const made = await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E 감가 노트북 ${tag}`, classId, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(made.status()).toBe(201)
  const id = ((await made.json()) as { id: string }).id
  const { version } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { version: number }
  expect((await page.request.put(`/api/cost/assets/${id}/purchase`, { data: { version, purchasePrice: '4800000', purchasedAt: kstDay({ months: -6 }) } })).status()).toBe(204)

  await page.setViewportSize({ width: 1280, height: 1000 })
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/ko')
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    const r = await colors(page)
    expect(r.cg).not.toBe(r.c3)
    // 추이 칸(감가상각이 있는 달) + 범례 견본
    expect(r.stack.length, `${theme} 추이 하드웨어 칸 · 범례`).toBeGreaterThan(1)
    expect(new Set(r.stack), theme).toEqual(new Set([r.cg]))
    // 막대 칸 + 범례 견본
    expect(r.parts, `${theme} 이번 달 구성 하드웨어 몫`).toHaveLength(2)
    expect(new Set(r.parts)).toEqual(new Set([r.cg]))
    expect(r.c3Left, `${theme} 추이에 범주색 3 칸 없음`).toBe(0)
    // 갱신 예정 구성 등 셋째 범주는 범주색 그대로
    for (const c of r.seg3) expect(c).toBe(r.c3)
    if (process.env.SHOT_DIR) await page.getByRole('region', { name: '재무 개요' }).screenshot({ path: `${process.env.SHOT_DIR}/r148-overview-${theme}.png` })
  }
})
