import { expect, test, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * **계약 목록 · 계정 관리의 페이지 이동**(리뷰 R-353, 03-decisions 13-401). 예전에는 목록을 500건 · 1,000건에서 끊었다 —
 * 이제 모두 읽고 50건씩 보인다. 건수 문장은 전체 건수, 필터를 바꾸면 1페이지, 뒤로 가기는 보던 페이지를 지킨다.
 */
const N = 60

async function contracts(page: Page, tag: string) {
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 페이지 계약 SW ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const softwareId = ((await sw.json()) as { id: string }).id
  for (let i = 0; i < N; i++) {
    const r = await page.request.post('/api/cost/contracts', {
      data: {
        name: `E2E 페이지 ${tag} ${String(i).padStart(2, '0')}`, vendor: null, cycle: 'ANNUAL', amount: '120000', currency: 'KRW',
        startDate: '2026-01-01', endDate: '2027-12-31', renewDate: null, autoRenew: false, softwareIds: [softwareId],
      },
    })
    expect(r.status()).toBe(201)
  }
}

test('계약 목록 — 60건이 50건 · 10건 두 페이지, 필터를 바꾸면 1페이지, 뒤로 가기는 보던 페이지(R-353)', async ({ page }) => {
  const tag = uniqueTag(6)
  await contracts(page, tag)
  const rows = page.locator('.contracts__table tbody tr')
  const q = encodeURIComponent(`E2E 페이지 ${tag}`)
  await page.goto(`/ko/contracts?q=${q}`)
  await expect(rows).toHaveCount(50)
  await expect(page.locator('.pager__sum')).toHaveText('60건 중 1–50')

  await page.getByRole('navigation', { name: '페이지 이동' }).getByRole('link', { name: '2페이지' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(rows).toHaveCount(10)
  await expect(page.locator('.pager__sum')).toHaveText('60건 중 51–60')
  const second = await rows.locator('td').first().allTextContents()

  // 필터 링크 · 검색 칸은 page 를 들고 가지 않는다 — 조건을 바꾸면 1페이지
  for (const href of await page.locator('.contracts a[href*="/ko/contracts?"]:not(.pager__btn)').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))) {
    expect(href).not.toContain('page=')
  }
  await expect(page.locator('.filter-bar__form input[name="page"]')).toHaveCount(0)

  await page.goBack()
  await expect(rows).toHaveCount(50)
  await page.goForward()
  await expect(rows).toHaveCount(10)
  expect(await rows.locator('td').first().allTextContents()).toEqual(second)

  // 한 페이지 건수를 25 로 — 세 페이지, 페이지는 1로
  await page.goto(`/ko/contracts?q=${q}&size=25`)
  await expect(rows).toHaveCount(25)
  await expect(page.locator('.pager__sum')).toHaveText('60건 중 1–25')
})

test('계정 관리 — 60건이 50건 · 10건 두 페이지, 건수 문장은 전체(R-353)', async ({ page }) => {
  const tag = uniqueTag(6)
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 페이지 SW ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const softwareId = ((await sw.json()) as { id: string }).id
  const plan = await page.request.post('/api/account/plans', { data: { softwareId, name: '기본', seatTotal: null, unitPrice: null, currency: null } })
  const planId = ((await plan.json()) as { id: string }).id
  for (let i = 0; i < N; i++) {
    const p = await page.request.post('/api/directory/people', {
      data: { email: `e2e-page-${tag}-${i}@example.com`, name: `페이지 ${tag} ${String(i).padStart(2, '0')}`, orgId: null, jobRoleId: null },
    })
    expect(p.status()).toBe(201)
    const a = await page.request.post('/api/account/accounts', {
      data: {
        softwareId, planId, personId: ((await p.json()) as { id: string }).id, isAdmin: false, consumesSeat: true, isShared: false,
        sharedAccountResponsibleId: null, loginId: `page-${tag}-${i}`,
      },
    })
    expect(a.ok()).toBe(true)
  }
  const rows = page.locator('table.accounts tbody tr').filter({ hasText: `페이지 ${tag}` })
  await page.goto(`/ko/accounts?softwareId=${softwareId}&view=all`)
  await expect(rows).toHaveCount(50)
  await expect(page.locator('.pager__sum')).toHaveText('60건 중 1–50')
  await page.getByRole('navigation', { name: '페이지 이동' }).getByRole('link', { name: '2페이지' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(rows).toHaveCount(10)
  await expect(page.locator('.pager__sum')).toHaveText('60건 중 51–60')
  await page.goBack()
  await expect(rows).toHaveCount(50)
})
