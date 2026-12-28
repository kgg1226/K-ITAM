import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-135(03-decisions 13-230 과 같은 원칙) — 조직 관리 오른쪽 안내를 수정 권한에 따라 나눈다.
 * `directory` 수정 권한이 없으면 "조직을 선택하면 상세가 표시됩니다.", 있으면 지금 그대로.
 * 일반 사용자(권한 그룹 없음)는 조직도를 보지만 고칠 수 없다. 공용 테스트 DB 에는 조직이 늘 있어 오른쪽 안내가 그려진다.
 * 일반 사용자 로그인 출처 주소는 192.0.2.250 ~ 254(다른 테스트와 겹치지 않음). 이름 · 주소는 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'
const PAGE = '/ko/settings/org'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r135-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 조직 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const { id } = (await person.json()) as { id: string }
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: id } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `192.0.2.${250 + randomInt(5)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user }
}


test('수정 권한이 있어도 고르기 전 오른쪽은 비어 있다(R-135 → R-213)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(PAGE)
  await expect(page.getByRole('link', { name: '조직 추가' })).toBeVisible()
  // R-213(13-247) — 조작 안내는 화면 글이 아니다. 조직을 고르기 전 오른쪽에는 글이 없다
  await expect(page.locator('.split-pane__side')).toHaveText('')
  await shot(page, 'r135-org-manager-light-1280')
  expect(errors).toEqual([])
})

test('수정 권한이 없어도 고르기 전 오른쪽은 비어 있고 고친다는 말이 없다(R-135 → R-213)', async ({ browser, page }) => {
  const { ctx, user } = await plainUser(browser, page, uniqueTag(6))
  try {
    await user.setViewportSize({ width: 1280, height: 900 })
    await user.goto(PAGE)
    await expect(user.getByRole('link', { name: '조직 추가' })).toHaveCount(0)
    await expect(user.locator('.split-pane__side')).toHaveText('')
    await expect(user.locator('main')).not.toContainText('수정합니다')
    await shot(user, 'r135-org-view-light-1280')
  } finally {
    await ctx.close()
  }
})
