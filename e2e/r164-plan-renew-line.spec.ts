import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, shownDay, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-164 — 소프트웨어 상세 플랜 요약의 계약 칸("갱신 날짜 · 남은 날 · 출처")이 어느 줄도 구분점 "·" 으로 시작하거나 끝나지 않는다.
 * 이 테스트가 만든 소프트웨어 하나 · 플랜 둘 — 풀은 플랜 계약(18일 뒤 끝), 뷰어는 소프트웨어 계약(200일 뒤 끝)을 따른다.
 * 1280 · 390px, 밝은 · 어두운에서 계약 칸의 줄마다 첫 글자 · 끝 글자를 본다. 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function addContract(page: Page, url: RegExp | null, name: string, endDays: number) {
  if (url) await page.waitForURL(url)
  await page.fill('#name', name)
  await page.fill('#amount', '600000')
  await page.fill('#startDate', shownDay(kstDay({ days: endDays - 300 })))
  await page.fill('#endDate', shownDay(kstDay({ days: endDays })))
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)
}

/** 요소 안 글자를 화면의 줄로 나눠 줄마다 글을 돌려준다 */
async function linesOf(page: Page, selector: string): Promise<string[][]> {
  return page.locator(selector).evaluateAll((els) => els.map((el) => {
    const rows = new Map<number, string>()
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? ''
      for (let i = 0; i < text.length; i++) {
        const range = document.createRange()
        range.setStart(n, i)
        range.setEnd(n, i + 1)
        const r = range.getClientRects()[0]
        if (!r || r.width === 0) continue
        const top = Math.round(r.top / 4) * 4
        rows.set(top, (rows.get(top) ?? '') + text[i])
      }
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t.trim()).filter(Boolean)
  }))
}

test('플랜 요약 계약 칸 — 줄이 구분점으로 시작 · 끝나지 않음, 1280 · 390px 밝은 · 어두운 (R-164)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 갱신 줄 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const swId = (await sw.json()).id as string
  for (const name of ['풀', '뷰어']) {
    const p = await page.request.post('/api/account/plans', { data: { softwareId: swId, name, seatTotal: null, unitPrice: null, currency: null } })
    expect(p.status()).toBe(201)
  }
  await page.goto(`/ko/contracts/new?software=${swId}`)
  await addContract(page, null, `E2E 전체 ${tag}`, 200)
  await page.goto(`/ko/software/${swId}`)
  const rows = page.locator('.plan-summary tbody tr')
  await rows.filter({ hasText: '풀' }).getByRole('button', { name: '풀 플랜 더 보기' }).click()
  await rows.filter({ hasText: '풀' }).getByRole('link', { name: '이 플랜의 계약 추가' }).click()
  await addContract(page, /\/ko\/contracts\/new\?software=.+&plan=.+$/, `E2E 풀만 ${tag}`, 18)

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(`/ko/software/${swId}`)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect(rows).toHaveCount(2)
      // 풀의 갱신일(18일 뒤)은 위 "가장 이른 갱신" 과 같아 꼬리표만, 뷰어(200일 뒤)는 날짜 · 남은 날 한 줄. 출처는 적지 않는다(13-247, R-184)
      await expect(rows.filter({ hasText: '풀' }).locator('.plan-summary__renew')).toHaveCount(0)
      await expect(rows.filter({ hasText: '풀' }).locator('.tag', { hasText: '계약 있음' })).toHaveCount(1)
      await expect(rows.filter({ hasText: '뷰어' }).locator('.plan-summary__renew .dday')).toHaveText('갱신 200일 전')
      await expect(page.locator('.plan-summary')).not.toContainText('소프트웨어 계약을 따름')
      await expect(page.locator('.plan-summary')).not.toContainText('이 플랜의 계약 ·')
      const all = await linesOf(page, '.plan-summary__renew')
      expect(all).toHaveLength(1)
      for (const lines of all) {
        for (const line of lines) {
          expect(line.startsWith('·'), `${theme} ${width}px 줄 머리 "·" — ${JSON.stringify(lines)}`).toBe(false)
          expect(line.endsWith('·'), `${theme} ${width}px 줄 끝 "·" — ${JSON.stringify(lines)}`).toBe(false)
        }
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (process.env.SHOT_DIR && !(theme === 'dark' && width === 390)) {
        await page.locator('.plan-summary').screenshot({ path: `${process.env.SHOT_DIR}/r164-plan-renew-${theme}-${width}.png` })
      }
    }
  }
  expect(errors).toEqual([])
})
