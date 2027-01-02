import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * **오늘 할 일 "계약 갱신" 의 숫자 = 클릭해 여는 계약 목록(90일 안 갱신)의 건수**(리뷰 R-416, 03-decisions 13-446).
 * 60일 뒤 갱신 계약은 예전 30일 창에서는 빠졌다. 지금은 계약 갱신에 들고, 무상 수리가 있어도 계약 목록을 연다.
 */
const day = (n: number) => { const d = new Date(Date.now() + 9 * 3600e3); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const blank = { classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, eolUntil: null }

test('계약 갱신 — 60일 뒤 계약이 들고, 숫자와 계약 목록의 건수가 같다 · 무상 수리 만료는 자산 목록(R-416)', async ({ page }) => {
  const tag = uniqueTag(6)
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 갱신 창 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status(), await sw.text()).toBe(201)
  const created = await page.request.post('/api/cost/contracts', {
    data: {
      softwareIds: [(await sw.json()).id], name: `E2E 갱신 창 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'KRW',
      startDate: day(-300), endDate: day(60), renewDate: null, autoRenew: false,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  // 무상 수리가 1건 이상이어도 계약 갱신은 계약 목록을 연다(예전에는 자산 목록만 열렸다)
  const a = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 갱신 창 ${tag} 자산`, warrantyUntil: day(5), ...blank } })
  expect(a.status()).toBe(201)

  await page.goto('/ko')
  const action = page.locator('.today__zone[data-zone="action"]')
  const renew = action.locator('a.today-card', { has: page.locator('.today-card__label', { hasText: /^계약 갱신$/ }) })
  const warranty = action.locator('a.today-card', { has: page.locator('.today-card__label', { hasText: /^무상 수리 만료$/ }) })
  await expect(renew).toHaveCount(1)
  await expect(warranty).toHaveCount(1)
  await expect(renew).toHaveAttribute('href', '/ko/contracts?state=renew')
  await expect(warranty).toHaveAttribute('href', '/ko/assets?due=warranty')
  await expect(renew.locator('.today-card__sub')).toHaveText(/^90일 안( · 지남 \d+)?$/)
  await expect(warranty.locator('.today-card__sub')).toHaveText('30일 안')
  // 같은 자리에 계약 갱신이 먼저다
  const labels = await action.locator('.today-card__label').allInnerTexts()
  expect(labels.indexOf('계약 갱신')).toBe(labels.indexOf('무상 수리 만료') - 1)
  const n = Number((await renew.locator('.today-card__num').innerText()).replace(/,/g, ''))
  expect(n).toBeGreaterThanOrEqual(1)

  await renew.click()
  await expect(page).toHaveURL(/\/ko\/contracts\?state=renew$/)
  // 결과 문장의 건수(버튼 "90일 안 갱신") = 오늘 할 일의 숫자
  await expect(page.locator('.filter-sentence')).toContainText(`→ ${n.toLocaleString('ko-KR')}건`)
  await page.goto(`/ko/contracts?state=renew&q=${encodeURIComponent(`E2E 갱신 창 ${tag}`)}`)
  await expect(page.getByRole('link', { name: `E2E 갱신 창 ${tag}` }).first()).toBeVisible()
})
