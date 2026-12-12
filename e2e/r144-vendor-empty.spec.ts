import { expect, test, type Page } from '@playwright/test'
import { kstDay, uniqueTag } from './helpers'

/**
 * 계약 · 소프트웨어 상세 머리의 거래처 줄(01-structure R-144, QA 순회 2026-12-12 #6, rulebook 04-ui "적게 적는다"). 거래처가 없으면 머리에
 * 설명 줄을 그리지 않는다("—" 한 줄이 없다). 거래처가 있으면 그대로 보인다. 이름은 지어낸 값이다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

async function make(page: Page, vendor: string | null) {
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 거래처 ${tag}`, vendor, type: 'SAAS', note: null }))!
  const contract = (await post<{ id: string }>(page, '/api/cost/contracts', {
    name: `E2E 거래처 계약 ${tag}`, vendor, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: kstDay({ months: -1 }), endDate: kstDay({ months: 11 }), renewDate: null, autoRenew: false,
    softwareIds: [sw.id],
  }))!
  return { sw: sw.id, contract: contract.id }
}

test('거래처가 없으면 계약 · 소프트웨어 상세 머리에 설명 줄이 없다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const { sw, contract } = await make(page, null)
  for (const [path, shot] of [[`/ko/contracts/${contract}`, 'contract'], [`/ko/software/${sw}`, 'software']] as const) {
    await page.goto(path)
    const head = page.locator('.page-head').first()
    await expect(head.locator('h1')).toBeVisible()
    await expect(head.locator('.page-head__text > p')).toHaveCount(0)
    await expect(head).not.toContainText('—')
    if (process.env.SHOT_DIR) await head.screenshot({ path: `${process.env.SHOT_DIR}/r144-${shot}-1280.png` })
  }
})

test('거래처가 있으면 그대로 보인다', async ({ page }) => {
  const { sw, contract } = await make(page, '예시 상사')
  for (const path of [`/ko/contracts/${contract}`, `/ko/software/${sw}`]) {
    await page.goto(path)
    await expect(page.locator('.page-head').first().locator('.page-head__text > p')).toHaveText('예시 상사')
  }
})
