import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-133(03-decisions 13-230) — 분류 관리 안내 문구를 수정 권한에 따라 나눈다.
 * 수정 권한이 없는 사람은 "분류 추가" 버튼이 없으므로, 분류가 없을 때 왼쪽 "등록된 분류가 없습니다." 한 줄만 보고 오른쪽 안내는 없다.
 * 수정 권한이 있는 사람은 기존 안내를 그대로 본다.
 *
 * 분류는 모두가 보므로(07-permissions) 분류가 하나도 없는 DB 에서만 볼 수 있다 — 다른 테스트가 분류를 만들기 전에 도는 `empty` 프로젝트가
 * 돌린다(playwright.config.ts, 리뷰 R-311). 분류가 있을 때의 보기 안내("분류를 선택하면 상세가 표시됩니다.")는 단위 테스트(rules.test.ts
 * classHintKeys)가 맡는다.
 * 일반 사용자 로그인 출처 주소는 198.51.100.250 ~ 254(다른 테스트와 겹치지 않음). 이름 · 주소는 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'
const PAGE = '/ko/settings/classification'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r133-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 분류 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const { id } = (await person.json()) as { id: string }
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: id } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${250 + randomInt(5)}`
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

test('수정 권한이 있으면 오른쪽 안내는 그대로(R-133)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(PAGE)
  await expect(page.getByRole('link', { name: '분류 추가' })).toBeVisible()
  const side = page.locator('.split-pane__side .split-pane__empty')
  await expect(side).toHaveCount(1)
  await expect(side).not.toHaveText('분류를 선택하면 상세가 표시됩니다.')
  await shot(page, 'r133-class-manager-light-1280')
  expect(errors).toEqual([])
})

test('수정 권한이 없고 분류가 없으면 왼쪽 한 줄만, 오른쪽 안내 없음(R-133)', async ({ browser, page }) => {
  const classes = (await (await page.request.get('/api/classification/classes')).json()) as unknown[]
  // 쓰던 로컬 DB 에서만 건너뛴다 — CI 는 늘 빈 DB 라 분류가 있으면 실패해야 한다
  test.skip(!process.env.CI && classes.length > 0, '분류가 없는 DB 에서만 볼 수 있다')
  expect(classes, '분류가 없는 DB').toHaveLength(0)
  const { ctx, user } = await plainUser(browser, page, uniqueTag(6))
  try {
    await user.setViewportSize({ width: 1280, height: 900 })
    await user.goto(PAGE)
    await expect(user.getByRole('link', { name: '분류 추가' })).toHaveCount(0)
    await expect(user.locator('.classification__empty')).toHaveText('등록된 분류가 없습니다.')
    await expect(user.locator('.split-pane__side .split-pane__empty')).toHaveCount(0)
    await expect(user.locator('main')).not.toContainText('분류 추가')
    await expect(user.locator('main')).not.toContainText('수정하고 옮깁니다')
    await shot(user, 'r133-class-view-empty-light-1280')
  } finally {
    await ctx.close()
  }
})
