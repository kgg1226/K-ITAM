import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-322 — CSV 가져오기 다섯 화면을 자산 › CSV 가져오기 한 화면으로(flows/integrity 14-0 · screens/integrity "가져오기 공통", 13-387 ①).
 * 제목 "CSV 가져오기" → 종류 선택(세그먼트 버튼, 480px 이하는 선택 칸 "가져올 종류") → 단계 네 칸. 이전 주소 네 개는 그 종류로 리디렉션,
 * 가져올 수 없는 `kind` 는 가능한 첫 종류, 가능한 종류가 없으면 404. 권한 조합별 종류 · 탭은 `core/imports.test.ts` 가 본다.
 * 이름은 지어낸 것, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r322/).
 */
const BASE = 'http://localhost:3000'
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const kinds = (page: Page) => page.getByRole('navigation', { name: '가져올 종류' })

test('관리자 — 종류 선택 · 이전 주소 리디렉션 · 없는 종류 (R-322)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })

  // 자산 메뉴의 탭 — kind 가 없으면 첫 종류(자산), 이력은 자산에만
  await page.goto('/ko/assets')
  await page.locator('.tabs').getByRole('link', { name: 'CSV 가져오기' }).click()
  await page.waitForURL(/\/ko\/import$/)
  await expect(page.getByRole('heading', { level: 1, name: 'CSV 가져오기' })).toBeVisible()
  await expect(kinds(page).locator('[aria-current="page"]')).toHaveText('자산')
  const names = await kinds(page).getByRole('link').allTextContents()
  expect(names.slice(0, 4)).toEqual(['자산', '임직원', '교육 이수', '구매 정보'])
  expect(names.length === 4 || names[4] === '원격 접속 기록').toBe(true)
  await expect(page.getByRole('heading', { name: '가져오기 이력' })).toBeVisible()
  await expect(page.getByRole('list', { name: '진행 단계' })).toHaveCount(1)
  // 이전 화면 링크 · 상단 설명 문장은 없다
  await expect(page.locator('.page-head .page-head__desc, .page-head p')).toHaveCount(0)
  await shot(page, 'r322-asset-1280')

  // 종류 전환 — 주소가 바뀌고 자산 이력은 사라진다
  await kinds(page).getByRole('link', { name: '임직원' }).click()
  await page.waitForURL(/\/ko\/import\?kind=people$/)
  await expect(kinds(page).locator('[aria-current="page"]')).toHaveText('임직원')
  await expect(page.getByRole('heading', { name: '가져오기 이력' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '← 임직원 목록' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: '진행 단계' }).locator('[aria-current="step"]')).toContainText('예시 파일 다운로드')
  await shot(page, 'r322-people-1280')

  // 이전 주소 네 개 — 그 종류로
  for (const [from, kind] of [
    ['/ko/people/import', 'people'], ['/ko/people/training-import', 'training'], ['/ko/costs/purchase-import', 'purchase'],
  ] as const) {
    await page.goto(from)
    await page.waitForURL(new RegExp(`/ko/import\\?kind=${kind}$`))
    await expect(kinds(page).locator('[aria-current="page"]')).toBeVisible()
  }
  await page.goto('/ko/settings/access-location/import')
  await page.waitForURL(/\/ko\/import\?kind=access$/)
  // 접속 위치 기록이 꺼져 있으면 원격 접속 기록은 종류에 없고 첫 종류(자산)를 연다
  const accessOn = names.includes('원격 접속 기록')
  await expect(kinds(page).locator('[aria-current="page"]')).toHaveText(accessOn ? '원격 접속 기록' : '자산')
  if (accessOn) await expect(page.locator('.access-credit a')).toHaveAttribute('href', 'https://db-ip.com')

  // 가져올 수 없는 종류 — 첫 종류
  await page.goto('/ko/import?kind=nothing')
  await expect(kinds(page).locator('[aria-current="page"]')).toHaveText('자산')

  // ⋯ 메뉴 — 이름 "임직원 가져오기", 해당 종류로 연결
  await page.goto('/ko/people')
  await page.locator('.page-head .more__btn').click()
  await expect(page.getByRole('menuitem', { name: '임직원 가져오기' }).or(page.getByRole('link', { name: '임직원 가져오기' })).first())
    .toHaveAttribute('href', '/ko/import?kind=people')
  await page.keyboard.press('Escape')
  await page.goto('/ko/costs')
  await page.locator('.page-head .more__btn').first().click()
  await expect(page.getByRole('menuitem', { name: '구매 정보 가져오기' }).or(page.getByRole('link', { name: '구매 정보 가져오기' })).first())
    .toHaveAttribute('href', '/ko/import?kind=purchase')
  expect(errors).toEqual([])
})

test('390px — 종류 선택은 선택 칸 하나, 가로 넘침 없음 (R-322)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/import?kind=people')
  await expect(kinds(page)).toBeHidden()
  const pick = page.getByRole('combobox', { name: '가져올 종류' })
  await expect(pick).toBeVisible()
  await expect(pick).toHaveValue('people')
  expect(await overflowsX(page), '390px 가져오기 가로 넘침').toBe(false)
  await shot(page, 'r322-people-390')
  await pick.selectOption('purchase')
  await page.waitForURL(/\/ko\/import\?kind=purchase$/)
  await expect(page.getByRole('combobox', { name: '가져올 종류' })).toHaveValue('purchase')
  expect(errors).toEqual([])
})

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r322-user-${tag}@example.com`
  const made = await page.request.post('/api/directory/people', { data: { email, name: `E2E 가져오기 열람 ${tag}`, orgId: null, jobRoleId: null } })
  expect(made.ok()).toBe(true)
  const person = (await made.json()) as { id: string }
  const res = await page.request.post('/api/admin/accounts', { data: { personId: person.id } })
  expect(res.ok()).toBe(true)
  const granted = (await res.json()) as { tempPassword: string | null }
  const ip = `203.0.113.${7 + randomInt(3)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { user, close: () => ctx.close() }
}

test('권한 — 가져올 수 있는 종류가 없으면 404, 자산 탭도 없다 (R-322)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const { user, close } = await loginPlain(browser, page, uniqueTag(5))
  try {
    for (const path of ['/ko/import', '/ko/import?kind=asset', '/ko/people/import', '/ko/settings/access-location/import']) {
      expect((await user.goto(path))?.status(), path).toBe(404)
    }
    await user.goto('/ko/assets')
    await expect(user.locator('.tabs').getByRole('link', { name: 'CSV 가져오기' })).toHaveCount(0)
  } finally {
    await close()
  }
})
