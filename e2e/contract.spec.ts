import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 계약을 **만들고 고치는** 왕복. 고치는 길이 막혀 있던 것을 4-D 리뷰가 잡았다 —
 * 대상 id 자리에 조인 행 id 를 보내 모든 계약이 수정 불가였다.
 * 등록만 눌러 본 검사는 그것을 증명하지 못했다.
 */
test('계약을 등록하고, 대상을 그대로 둔 채 이름만 고칠 수 있다', async ({ page }) => {
  const errs = watchErrors(page)

  // 대상으로 쓸 소프트웨어를 만든다.
  await page.goto('/ko/software')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  const swName = `E2E SW ${Date.now()}`
  await page.fill('#sw-name', swName)
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator(`text=${swName}`)).toBeVisible()

  await page.goto('/ko/contracts/new')
  const name = `E2E 계약 ${Date.now()}`
  await page.fill('#name', name)
  await page.fill('#amount', '1200000')
  await page.fill('#startDate', '2026/01/01')
  await page.fill('#endDate', '2026/12/31')
  await page.locator(`.contract-form__software label:has-text("${swName}") input`).check()
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  const url = page.url()
  await expect(page.locator('.accruals__cell')).toHaveCount(12)

  // 수정 화면이 대상을 **켜진 채로** 열어야 한다.
  await page.goto(`${url}/edit`)
  await expect(
    page.locator(`.contract-form__software label:has-text("${swName}") input`),
  ).toBeChecked()

  await page.fill('#name', `${name} 수정`)
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(url)
  await expect(page.locator('h1')).toContainText('수정')
  // 대상이 떨어지지 않아야 한다.
  await expect(page.locator('.contract__facts')).toContainText(swName)

  expect(errs).toEqual([])
})

test('월 환산 합계가 계약 금액과 같다', async ({ page }) => {
  await page.goto('/ko/contracts')
  const first = page.locator('.contracts__table tbody tr a').first()
  // 앞 테스트가 계약을 하나 남긴다. 비었다면 그 등록이 깨진 것이다.
  expect(await first.count(), '볼 계약이 없다').toBeGreaterThan(0)
  await first.click()
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  const cells = await page.locator('.accruals__amount').allTextContents()
  const sum = cells.reduce((a, t) => a + BigInt(t.replace(/[^\d-]/g, '') || '0'), 0n)
  const accrued = await page.locator('.contract__sums b').nth(1).textContent()
  expect(sum.toString()).toBe((accrued ?? '').replace(/[^\d-]/g, ''))
})
