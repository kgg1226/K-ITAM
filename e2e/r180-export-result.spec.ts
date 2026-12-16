import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-180 — 즉시 내보내기 생성 결과 카드의 표는 좁은 화면에서도 파일 이름 · 행 수 · 표 머리를
 * 낱말 중간에서 끊지 않는다. 줄은 열 목록 칸(" · " 사이)과 가림 예 값 칸(이메일은 `@` 앞)에서만 바뀌고,
 * 그래도 넘치면 감싼 `.table-scroll` 안에서 민다(문서 폭은 화면 폭을 넘지 않음).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r180/).
 */

/** 글자 마디가 몇 줄에 걸쳐 있는지 — 텍스트 범위 상자의 서로 다른 top 수. */
async function lineCounts(page: Page, selector: string): Promise<{ text: string; lines: number }[]> {
  return page.locator(selector).evaluateAll((els) => els.map((el) => {
    const r = document.createRange(); r.selectNodeContents(el)
    const tops = new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top)))
    return { text: (el.textContent ?? '').trim(), lines: tops.size }
  }))
}

/** 이메일의 `@` 앞부분이 한 줄인지 — 첫 텍스트 노드(로컬 부분)의 상자 top 수. */
async function localPartLines(page: Page, selector: string): Promise<number[]> {
  return page.locator(selector).evaluateAll((els) => els.map((el) => {
    const node = el.firstChild
    if (!node) return 0
    const r = document.createRange(); r.selectNodeContents(node)
    return new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size
  }))
}

async function generate(page: Page) {
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await form.getByRole('checkbox', { name: /비용/ }).first().check()
  await form.getByRole('button', { name: '파일 생성' }).click()
  await expect(page.locator('.exports__result.is-made')).toBeVisible()
}

for (const width of [390, 1280]) {
  test(`생성 결과 표 — ${width}px 에서 파일 이름 · 행 수 · 머리를 끊지 않는다(R-180)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await generate(page)
    const card = '.exports__result.is-made'
    const files = await lineCounts(page, `${card} .exports__table--files td:not(.exports__columns)`)
    expect(files.length).toBeGreaterThanOrEqual(2)
    for (const f of files) expect(f, f.text).toMatchObject({ lines: 1 })
    const heads = await lineCounts(page, `${card} .exports__table th`)
    for (const h of heads) expect(h, h.text).toMatchObject({ lines: 1 })
    // 가림 예 — 항목 칸은 한 줄, 이메일 값은 @ 앞부분이 한 줄
    const items = await lineCounts(page, `${card} .exports__table:not(.exports__table--files) td:first-child`)
    for (const i of items) expect(i, i.text).toMatchObject({ lines: 1 })
    for (const n of await localPartLines(page, `${card} td.exports__mask-val`)) expect(n).toBe(1)
    expect(await overflowsX(page)).toBe(false)
    expect(errors).toEqual([])

    if (process.env.SHOT_DIR) {
      for (const theme of width === 390 ? ['light', 'dark'] : ['light']) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
        await page.locator(card).screenshot({ path: `${process.env.SHOT_DIR}/r180-export-result-${theme}-${width}.png` })
      }
    }
  })
}
