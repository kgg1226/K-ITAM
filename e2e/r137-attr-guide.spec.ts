import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-137 · R-138(03-decisions 13-230 과 같은 원칙 · rulebook 04-ui "적게 적는다") — 속성 정의.
 * R-137: "속성 정의 사용 안내"(속성 추가 순서)는 `classification` 수정 권한이 있을 때만 그린다. 머리의 "사용 안내" 버튼도 같다.
 * R-138: 분류를 선택하기 전에는 "분류를 먼저 선택하십시오." 를 선택 칸의 빈 선택지 한 곳에만 둔다.
 * 일반 사용자 로그인 출처 주소는 192.0.2.71 ~ 99(다른 테스트와 겹치지 않음). 이름 · 주소는 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'
const PAGE = '/ko/settings/attributes'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r137-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 속성 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const { id } = (await person.json()) as { id: string }
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: id } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `192.0.2.${71 + randomInt(29)}`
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

const PICK = '분류를 먼저 선택하십시오.'

test('수정 권한이 있으면 사용 안내 버튼이 있고, 분류 고르기 전 안내는 한 곳만(R-137 · R-138)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(PAGE)
  // 안내 상자는 앞선 테스트가 닫아 두었을 수 있다 — 머리의 버튼은 늘 있다
  await expect(page.getByRole('button', { name: '사용 안내' })).toBeVisible()
  await expect(page.locator('#classId option').first()).toHaveText(PICK)
  await expect(page.locator('.attr-def__empty')).toHaveCount(0)
  expect(await page.locator('main').evaluate((m, t) => m.innerHTML.split(t).length - 1, PICK)).toBe(1)
  await shot(page, 'r137-attrs-manager-light-1280')
  expect(errors).toEqual([])
})

test('수정 권한이 없으면 사용 안내를 그리지 않는다(R-137)', async ({ browser, page }) => {
  const { ctx, user } = await plainUser(browser, page, uniqueTag(6))
  try {
    await user.setViewportSize({ width: 1280, height: 900 })
    await user.goto(PAGE)
    await expect(user.getByRole('heading', { name: '속성 정의', level: 1 })).toBeVisible()
    await expect(user.getByRole('button', { name: '사용 안내' })).toHaveCount(0)
    await expect(user.getByRole('region', { name: '속성 정의 사용 안내' })).toHaveCount(0)
    await expect(user.locator('main')).not.toContainText('속성 추가')
    await expect(user.locator('.attr-def__empty')).toHaveCount(0)
    await shot(user, 'r137-attrs-view-light-1280')
  } finally {
    await ctx.close()
  }
})
