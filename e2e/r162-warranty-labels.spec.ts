import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-162 — 자산 목록 "무상 수리 만료" 타임라인의 점 글자가 서로 겹치지 않는다.
 * 이 테스트가 만든 분류 하나의 자산 일곱을 분류로 걸러 본다 — 오늘 가까이 며칠 차이로 붙은 점 다섯(-4 · -1 · 2 · 5 · 8일)과
 * 먼 점 둘(150 · 330일). 1280 · 390px(밝은 · 어두운)과 카드가 한 줄을 다 쓰는 1000px(넓은 칸 글자)에서 보이는 글자 상자끼리 겹치지 않고, 가장 가까운 점에는 글자가 붙으며,
 * 글자가 없는 점도 점과 `title` 은 그대로다. 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const DAYS = [-4, -1, 2, 5, 8, 150, 330]

async function seed(page: Page, tag: string): Promise<string> {
  const cls = await post<{ id: string }>(page, '/api/classification/classes', { parentId: null, name: `E2E 보증 ${tag}`, code: await unusedClassCode(page, 'W') })
  for (const [i, days] of DAYS.entries()) {
    await post(page, '/api/lifecycle/assets', {
      name: `보증 점검 노트북 ${i + 1} ${tag}`, classId: cls.id, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null,
      warrantyUntil: kstDay({ days }), eolUntil: null,
    })
  }
  return cls.id
}

type Box = { x: number; y: number; w: number; h: number }
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

async function labelBoxes(page: Page): Promise<Box[]> {
  return page.locator('.assets__card--warranty .assets__tl-label').evaluateAll((els) => els
    .filter((el) => (el as HTMLElement).offsetParent !== null && getComputedStyle(el).display !== 'none')
    .map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }))
}

test('무상 수리 만료 타임라인 — 보이는 글자 상자가 서로 겹치지 않음, 1280 · 390px 밝은 · 어두운 (R-162)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const cls = await seed(page, tag)
  const url = `/ko/assets?classId=${cls}`
  const card = page.getByRole('region', { name: '무상 수리 만료', exact: true })

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 1000, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      // 점은 일곱 모두, 글자가 없어도 title 로 읽힌다
      await expect(card.locator('.assets__tl-dot')).toHaveCount(DAYS.length)
      for (const dot of await card.locator('.assets__tl-dot').all()) await expect(dot).toHaveAttribute('title', /.+/)
      const boxes = await labelBoxes(page)
      // 가장 가까운 점(-1일)에는 글자가 붙고, 붙은 글자는 상한(6) 이하
      expect(boxes.length, `${theme} ${width}px 글자 수`).toBeGreaterThanOrEqual(2)
      expect(boxes.length).toBeLessThanOrEqual(6)
      await expect(card.locator('.assets__tl-label').filter({ hasText: '1일 지남' })).toBeVisible()
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(overlaps(boxes[i]!, boxes[j]!), `${theme} ${width}px 글자 ${i} · ${j} 겹침 ${JSON.stringify([boxes[i], boxes[j]])}`).toBe(false)
        }
      }
      // 글자는 카드 안에 머문다
      const cardBox = (await card.boundingBox())!
      for (const b of boxes) {
        expect(b.x).toBeGreaterThanOrEqual(cardBox.x)
        expect(b.x + b.w).toBeLessThanOrEqual(cardBox.x + cardBox.width + 0.5)
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (process.env.SHOT_DIR && width !== 1000 && !(theme === 'dark' && width === 390)) {
        await card.screenshot({ path: `${process.env.SHOT_DIR}/r162-warranty-${theme}-${width}.png` })
      }
    }
  }
  expect(errors).toEqual([])
})
