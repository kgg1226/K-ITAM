import { expect, test, type Page } from '@playwright/test'

/**
 * 연결 이동(step-U U-12k 완료 조건 3) — 사람 이름 · 자산번호 · 보유 자산 수 · 좌석을 하나씩 눌러 도착 화면을 본다.
 * 가려진 이름에 링크와 id 가 없는 것은 DB 시험(tests/app/links.db.test.ts)이 본다 — 시험 계정은 최고 관리자라 다 보인다.
 * 빈 DB 를 전제하지 않는다 — 이 시험이 만든 이름 · 자산으로만 찾는다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function post(page: Page, url: string, data: unknown): Promise<{ id: string }> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBe(201)
  return res.json()
}

/** 사람 하나 · 그 사람이 쓰는 자산 하나 · 그 사람이 쓰는 소프트웨어 계정 하나 */
async function world(page: Page) {
  const t = String(Date.now()).slice(-6)
  const name = `E2E 연결 ${t}`
  const person = await post(page, '/api/directory/people', {
    email: `e2e-u12k-${t}@asset-ledger.local`, name, orgId: null, jobRoleId: null,
  })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 연결 자산 ${t}`, classId: null, ...blank })
  const assigned = await page.request.post(`/api/lifecycle/assets/${asset.id}/action`, { data: { action: 'ASSIGN', holderId: person.id } })
  expect(assigned.status()).toBe(204)
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json()) as { assetNo: string }
  const swName = `E2E 연결 SW ${t}`
  const sw = await post(page, '/api/account/software', { name: swName, vendor: null, type: 'SAAS', note: null })
  const plan = await post(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: 5, unitPrice: null, currency: null })
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId: person.id, isAdmin: false, consumesSeat: true,
    isShared: false, sharedAccountResponsibleId: null, loginId: `u12k-${t}`,
  })
  return { t, name, person, asset, assetNo, sw, swName }
}

test('사람 이름 — 자산 목록 줄의 사용자를 누르면 그 사람의 임직원 상세', async ({ page }) => {
  const w = await world(page)
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 연결 자산 ${w.t}`)}`)
  const row = page.getByRole('row', { name: new RegExp(w.assetNo) })
  await row.getByRole('link', { name: w.name }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${w.person.id}$`))
  await expect(page.getByRole('heading', { level: 1 })).toContainText(w.name)
})

test('보유 자산 수 → 자산번호 — 임직원 목록의 보유 자산 수는 그 사람으로 거른 자산 목록, 자산번호는 자산 상세', async ({ page }) => {
  const w = await world(page)
  await page.goto('/ko/people')
  const row = page.getByRole('row', { name: new RegExp(w.name) })
  await row.getByRole('link', { name: '1', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets\\?holderId=${w.person.id}$`))
  // 걸러진 목록 — 그 사람의 자산 하나뿐이고, 결과 문장이 사용자를 적는다
  await expect(page.getByRole('row', { name: new RegExp(w.assetNo) })).toBeVisible()
  await expect(page.locator('.filter-sentence')).toContainText(w.name)
  await page.getByRole('link', { name: w.assetNo, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${w.asset.id}$`))
  // 자산 상세의 사용자 이름도 임직원 상세로 간다
  await page.locator('.card').getByRole('link', { name: w.name }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${w.person.id}$`))
})

test('좌석 — 소프트웨어 현황의 이용 좌석을 누르면 그 소프트웨어로 거른 계정 관리, 계정 줄의 이름은 임직원 상세', async ({ page }) => {
  const w = await world(page)
  await page.goto(`/ko/software?q=${encodeURIComponent(w.swName)}`)
  const row = page.getByRole('row', { name: new RegExp(w.swName) })
  await row.getByRole('link', { name: '1 / 5' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/accounts\\?softwareId=${w.sw.id}&view=all$`))
  const account = page.getByRole('row', { name: new RegExp(`u12k-${w.t}`) })
  await expect(account).toBeVisible()
  await account.getByRole('link', { name: w.name }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/people/${w.person.id}$`))
})
