import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-136(03-decisions 13-230 과 같은 원칙) — 직무 및 보안 등급의 빈 목록 · 오른쪽 안내를 수정 권한에 따라 나눈다.
 * `job_grade` 조회만 있으면 직무가 없을 때 "등록된 직무가 없습니다." 한 줄만(오른쪽 안내 없음),
 * 직무가 있을 때 "직무를 선택하면 상세가 표시됩니다.". 수정 권한자는 지금 그대로.
 * 공용 테스트 DB 는 직무가 있을 수도 없을 수도 있다(다른 테스트가 만들고 지운다) — 테스트는 그때의 상태에 맞는 쪽을 단언한다.
 * 네 경우 모두는 단위 테스트(rules.test.ts roleHintKeys)이 맡는다.
 * 조회 사용자 로그인 출처 주소는 203.0.113.250 ~ 254(다른 테스트와 겹치지 않음). 이름 · 주소는 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'
const PAGE = '/ko/settings/job-roles'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function gradeViewer(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r136-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 직무 조회 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const { id } = (await person.json()) as { id: string }
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: id } })
  const { userId, tempPassword } = (await grant.json()) as { userId: string; tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  // 직무 및 보안 등급 조회(1)만 있는 권한 그룹 — 화면은 열리지만 추가 · 수정 · 기준 편집은 없다
  const group = await page.request.post('/api/admin/groups', {
    data: { id: null, name: `E2E 직무 조회 ${tag}`, description: null, levels: { job_grade: 1 }, memberIds: [userId], reason: 'e2e R-136' },
  })
  expect(group.status()).toBeLessThan(300)
  const ip = `203.0.113.${250 + randomInt(5)}`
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

const MANAGE_EMPTY = '등록된 직무가 없습니다. 화면 위 "직무 추가" 로 만듭니다.'
const MANAGE_SIDE = '표에서 직무를 선택하면 여기서 이름 · 점수와 기본 라이선스를 수정합니다.'
const VIEW_EMPTY = '등록된 직무가 없습니다.'
const VIEW_SIDE = '직무를 선택하면 상세가 표시됩니다.'

const hasRoles = async (page: Page) => (await page.locator('.role__table').count()) > 0

test('수정 권한이 있으면 빈 목록 · 오른쪽 안내는 그대로(R-136)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(PAGE)
  await expect(page.getByRole('link', { name: '직무 추가' })).toBeVisible()
  if (!(await hasRoles(page))) await expect(page.locator('.role__empty')).toHaveText(MANAGE_EMPTY)
  await expect(page.locator('.split-pane__side .split-pane__empty')).toHaveText(MANAGE_SIDE)
  await shot(page, 'r136-role-manager-light-1280')
  expect(errors).toEqual([])
})

test('조회만 있으면 "직무 추가" · "고칩니다" 를 말하지 않는다(R-136)', async ({ browser, page }) => {
  const { ctx, user } = await gradeViewer(browser, page, uniqueTag(6))
  try {
    await user.setViewportSize({ width: 1280, height: 900 })
    await user.goto(PAGE)
    await expect(user.getByRole('heading', { name: '직무 및 보안 등급', level: 1 })).toBeVisible()
    await expect(user.getByRole('link', { name: '직무 추가' })).toHaveCount(0)
    if (await hasRoles(user)) {
      await expect(user.locator('.split-pane__side .split-pane__empty')).toHaveText(VIEW_SIDE)
    } else {
      await expect(user.locator('.role__empty')).toHaveText(VIEW_EMPTY)
      await expect(user.locator('.split-pane__side .split-pane__empty')).toHaveCount(0)
    }
    await expect(user.locator('main')).not.toContainText('"직무 추가"')
    await expect(user.locator('main')).not.toContainText('수정합니다')
    await shot(user, 'r136-role-view-light-1280')
  } finally {
    await ctx.close()
  }
})
