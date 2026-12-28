import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-165 — 비용 · 계약 월별 탭 "달별" 막대 아래 달 이름(`.bars__label`)이 390px 에서도 서로 붙거나 겹치지 않고 잘리지 않는다.
 * 공용 테스트 DB 의 다른 계약이 섞이지 않게 아무 테스트도 쓰지 않는 해(1940 ~ 1969 중 하나, 실행마다 다름 — r156 이 합계를 단언하는
 * 1970 ~ 1999 와 겹치지 않게)에 월 결제 계약 하나(열두 달)를
 * 만들고 그 해 열두 달을 본다(리뷰 207 ②). 1280 · 390px, 밝은 · 어두운. 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function seed(page: Page, tag: string, y: number) {
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 달 이름 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const c = await post<{ id: string }>(page, '/api/cost/contracts', {
    vendor: '예시 벤더', currency: 'KRW', autoRenew: false, softwareIds: [sw.id], renewDate: null,
    name: `예시 월 계약 ${tag}`, cycle: 'MONTHLY', amount: '350000', startDate: `${y}-01-01`, endDate: `${y}-12-31`,
  })
  // 끝난 계약이 공용 테스트 DB 의 "갱신이 다가온 계약" 에 남지 않게 끝나는 날로 해지해 둔다(월간 비용은 그대로)
  const now = (await (await page.request.get(`/api/cost/contracts/${c.id}`)).json()) as { version: number }
  await post(page, `/api/cost/contracts/${c.id}/state`, { version: now.version, action: 'TERMINATE', on: `${y}-12-31` })
}

type Box = { x: number; right: number; text: string; clipped: boolean }

test('달별 막대 달 이름 — 이웃끼리 겹치지 않고 잘리지 않음, 1280 · 390px 밝은 · 어두운 (R-165)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const y = 1940 + randomInt(30)
  await seed(page, uniqueTag(5), y)
  const url = `/ko/costs?from=${y}-01&to=${y}-12`
  const block = page.locator('.costs__block--card').filter({ has: page.locator('.bars') })

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      const labels = block.locator('.bars__label')
      await expect(labels).toHaveCount(12)
      await expect(labels.first()).toHaveText(`${y}/01`)
      // 줄 상자 대신 글자 상자(Range) — 칸보다 넓은 글자가 넘쳐도 잡히게
      const boxes: Box[] = await labels.evaluateAll((els) => els.map((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const r = range.getBoundingClientRect()
        const ul = el.closest('ul')!.getBoundingClientRect()
        return { x: r.left, right: r.right, text: el.textContent ?? '', clipped: r.left < ul.left - 0.5 || r.right > ul.right + 0.5 }
      }))
      for (let i = 0; i < boxes.length; i++) {
        expect(boxes[i]!.clipped, `${theme} ${width}px "${boxes[i]!.text}" 잘림`).toBe(false)
        // 이웃 달 이름 사이 간격 4px 이상
        if (i > 0) expect(boxes[i]!.x - boxes[i - 1]!.right, `${theme} ${width}px "${boxes[i - 1]!.text}" · "${boxes[i]!.text}" 간격`).toBeGreaterThanOrEqual(4)
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (process.env.SHOT_DIR && !(theme === 'dark' && width === 1280)) {
        await block.screenshot({ path: `${process.env.SHOT_DIR}/r165-month-labels-${theme}-${width}.png` })
      }
    }
  }
  expect(errors).toEqual([])
})
