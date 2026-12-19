import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-214 — 일반 설정 "화면 테마" 는 다른 세그먼트(계약 기간 `.seg`)와 같은 꼴이다.
 * 한 테두리 안을 세로선으로 나누고, 칸(단추)마다 다시 테두리를 두르지 않는다 — 두 겹 테두리가 없다.
 * 테마를 바꿔 찍은 뒤 원래 값으로 되돌린다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.locator('.settings__card').filter({ has: page.locator('.seg') }).first()
    .screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

async function pick(page: Page, label: string) {
  const res = page.waitForResponse((r) => r.url().endsWith('/api/me/theme'))
  await page.locator('.seg').getByRole('button', { name: label, exact: true }).click()
  expect((await res).ok()).toBe(true)
}

test('화면 테마 — 한 테두리 안 칸 나눔, 칸마다 테두리 없음 (R-214)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/settings')
  const seg = page.locator('.seg[aria-label="화면 테마"]')
  const before = await seg.locator('button[aria-pressed="true"]').innerText()
  try {
    for (const [theme, label] of [['light', '라이트'], ['dark', '다크']] as const) {
      await pick(page, label)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 })
        const box = await seg.evaluate((el) => {
          const cs = getComputedStyle(el)
          const buttons = [...el.querySelectorAll('button')]
          const r = el.getBoundingClientRect()
          return {
            outer: cs.borderTopWidth,
            radii: buttons.map((b) => getComputedStyle(b).borderTopLeftRadius),
            tops: buttons.map((b) => getComputedStyle(b).borderTopWidth),
            dividers: buttons.slice(1).map((b) => getComputedStyle(b).borderLeftWidth),
            // 마지막 칸이 바깥 틀 안에 있다 — 끝이 틀에 걸치지 않는다
            inside: buttons.every((b) => b.getBoundingClientRect().right <= r.right - 1 + 0.5),
          }
        })
        expect(box.outer).toBe('1px')
        expect(box.tops).toEqual(['0px', '0px', '0px'])
        expect(box.radii).toEqual(['0px', '0px', '0px'])
        expect(box.dividers).toEqual(['1px', '1px'])
        expect(box.inside).toBe(true)
        expect(await overflowsX(page)).toBe(false)
        await shot(page, `r214-theme-${theme}-${width}`)
      }
    }
  } finally {
    await pick(page, before)
  }
  expect(errors).toEqual([])
})
