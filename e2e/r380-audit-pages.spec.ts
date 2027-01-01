import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, settleAudit, watchErrors } from './helpers'

/**
 * 리뷰 R-380(screens/inventory-audit "페이지 나눔") — 열린 회차의 표는 50건씩 쪽을 나눈다.
 *
 * - 2쪽에서 줄 끝 [확인] 을 누르면 쪽 · 스크롤 위치가 그대로이고, 그 줄과 건수("n대 중 m대 확인", `role="status"`)만 바뀐다.
 * - "아직 확인하지 않은 것만" 의 마지막 쪽에서 남은 1대를 확인하면 앞 쪽이 보인다.
 *
 * 자산 55대를 이 테스트가 만들어 대상이 51대 이상이게 한다. 열린 회차가 있으면 항목을 모두 확인한 뒤 닫고(리뷰 R-107 나) 새로 연다.
 * 자산 이름은 지어낸 것이다(03-decisions 13-150).
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function closeOpenRound(page: Page) {
  await page.goto('/ko/audit')
  if (await page.locator('.audit__controls').count()) {
    await page.click('.audit__controls button')
    await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  }
}

test('실사 — 2쪽에서 확인하면 쪽 · 스크롤이 그대로, 마지막 쪽이 비면 앞 쪽 (R-380)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const made: string[] = []
  for (let i = 0; i < 55; i += 1) {
    const res = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 실사 쪽 ${tag} ${i + 1}`, classId: null, ...blank } })
    expect(res.status()).toBe(201)
    made.push(((await res.json()) as { id: string }).id)
  }
  const nos = await Promise.all(made.map(async (id) => ((await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }).assetNo))

  await settleAudit(page)
  page.on('dialog', (d) => d.accept())
  await closeOpenRound(page)
  const round = `E2E R-380 실사 ${tag}`
  await page.fill('.audit__open input', round)
  await page.click('.audit__open button[type=submit]')
  await expect(page.locator('.audit__controls')).toBeVisible({ timeout: 15_000 })

  // ── 2쪽 — 확인 한 번에 그 줄과 건수만 바뀐다 ──
  await page.setViewportSize({ width: 1280, height: 700 })
  await page.goto('/ko/audit?page=2')
  const status = page.locator('.audit__progress')
  await expect(status).toHaveAttribute('role', 'status')
  const before = Number((await status.textContent())!.match(/(\d+)대 확인/)![1])
  const wrap = page.getByRole('region', { name: round })
  const row = wrap.locator('tbody tr').filter({ has: page.getByRole('button', { name: '확인' }) }).nth(2)
  const no = (await row.locator('td').first().textContent())!.trim()
  await row.scrollIntoViewIfNeeded()
  // 문서 끝에서 40px 이상 떨어진 위치 — 확인한 줄은 버튼이 글자로 바뀌어 낮아지므로, 끝에 닿아 있으면 scrollY 가 깎인다.
  // 빈 DB 에서 2쪽이 5줄뿐이면 scrollBy(120) 이 끝에 닿았다(CI 파일 순서가 바뀌어 드러남)
  await page.evaluate(() => {
    const max = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo(0, Math.max(1, Math.min(window.scrollY + 120, max - 40)))
  })
  const y = await page.evaluate(() => window.scrollY)
  expect(y).toBeGreaterThan(0)
  await expect(page.locator('.pager__btn--on')).toHaveText('2')
  await row.getByRole('button', { name: '확인' }).click()
  const done = wrap.locator('tbody tr').filter({ hasText: no })
  await expect(done).toContainText('확인함')
  await expect(status).toContainText(`${before + 1}대 확인`)
  expect(new URL(page.url()).searchParams.get('page')).toBe('2')
  await expect(page.locator('.pager__btn--on')).toHaveText('2')
  // 문서 끝에 닿지 않은 위치(줄 높이가 바뀌어도 scrollY 가 깎이지 않게)
  const after = await page.evaluate(() => window.scrollY)
  expect(Math.abs(after - y), `스크롤 ${y} → ${after}`).toBeLessThanOrEqual(2)
  expect(await overflowsX(page)).toBe(false)

  // ── "아직 확인하지 않은 것만" — 미확인 51대만 남기면 2쪽에 1대. 그것을 확인하면 앞 쪽(1쪽) ──
  const keep = nos.filter((n) => n !== no).slice(0, 51)
  await settleAudit(page, keep)
  await page.goto('/ko/audit?pending=1&page=2')
  const pend = page.getByRole('region', { name: round }).locator('tbody tr')
  await expect(pend).toHaveCount(1)
  await pend.getByRole('button', { name: '확인' }).click()
  await expect(page).toHaveURL(/\/ko\/audit\?pending=1$/)
  await expect(page.getByRole('region', { name: round }).locator('tbody tr')).toHaveCount(50)
  await expect(page.locator('.pager__nav')).toHaveCount(0) // 남은 50대 — 쪽 하나

  // ── 닫는다 — 모두 확인한 뒤라 미확인이 남지 않는다(리뷰 R-107 나) ──
  await settleAudit(page)
  await page.goto('/ko/audit')
  await page.click('.audit__controls button')
  await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  expect(errors).toEqual([])
})
