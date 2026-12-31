import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 업무 안내(03-decisions 13-396 ② · 리뷰 R-343, screens "업무 안내", flows/core-common 49 "업무 안내").
 *
 * - 들어가는 길 셋: 빈 검색 칸 클릭 · `/` 키 · 프로필 메뉴 "업무 안내". Tab 으로 초점만 옮기면 열리지 않는다.
 * - "퇴사" 를 치면 퇴사 업무, 객체 결과가 함께 있으면 업무 묶음이 위. Esc 로 닫힌다. 390px 에서 가로로 넘치지 않는다.
 * - 단계 링크는 모두 실제 화면을 연다(최고 관리자 · 일반 사용자).
 * - 일반 사용자는 업무 안내 → "내 자산 · 계정" 두 번의 클릭으로 본인 상세에 간다.
 * 일반 사용자 로그인 출처 주소는 198.51.100.180 ~ 184(다른 테스트와 겹치지 않음).
 * 누구에게 어떤 업무가 보이는지는 정책 테스트(core/task-guide.test.ts)가 본다.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
const box = (page: Page) => page.getByRole('combobox', { name: '자산번호 · 이름 · 사람 · 업무' })
const pop = (page: Page) => page.locator('#gsearch-pop')
const taskRow = (page: Page, name: string) => pop(page).getByRole('group', { name, exact: true })
const MANAGED = ['입사', '퇴사', '기기 구매', '소프트웨어 구매', '계약 갱신', '분실', '월간 보고', '일괄 등록']

test('빈 검색 칸 클릭 · `/` · 프로필 메뉴로 업무 8개가 열리고, Tab 으로 초점만 옮기면 열리지 않는다 (R-343)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/assets')
  await expect(box(page)).toHaveAttribute('placeholder', '자산번호 · 이름 · 사람 · 업무')

  // ① 클릭
  await box(page).click()
  await expect(pop(page)).toBeVisible()
  await expect(pop(page).getByRole('heading', { name: '업무 안내' })).toBeVisible()
  for (const name of MANAGED) await expect(taskRow(page, name)).toBeVisible()
  await expect(taskRow(page, '퇴사').getByRole('option')).toHaveText(['퇴사 처리', '회수 접수', '계정 해제', '퇴사 확정'])
  await shot(page, 'guide-empty-1280')
  await page.keyboard.press('Escape')
  await expect(pop(page)).toBeHidden()

  // ② `/` 키
  await page.locator('main').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('/')
  await expect(box(page)).toBeFocused()
  await expect(taskRow(page, '입사')).toBeVisible()
  await page.keyboard.press('Escape')

  // Tab 으로 초점만 옮기면 열리지 않는다
  await page.goto('/ko/assets')
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab')
    if (await box(page).evaluate((el) => el === document.activeElement)) break
  }
  await expect(box(page)).toBeFocused()
  await expect(pop(page)).toBeHidden()

  // 아래 화살표로 열고 첫 단계로 Enter
  await page.keyboard.press('ArrowDown')
  await expect(taskRow(page, '입사')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(taskRow(page, '입사').getByRole('option', { name: '임직원 추가' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/ko\/people\?new=1$/)

  // ③ 프로필 메뉴
  await page.goto('/ko/assets')
  await page.locator('.top__me').click()
  await page.getByRole('button', { name: '업무 안내' }).click()
  await expect(page.locator('.pop--me')).toBeHidden()
  await expect(box(page)).toBeFocused()
  await expect(taskRow(page, '월간 보고')).toBeVisible()
  expect(errors).toEqual([])
})

test('"퇴사" · "CSV" — 맞는 업무만, 객체 결과가 있으면 업무 묶음이 위. Enter 는 첫 객체 결과 (R-343)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/assets')
  await box(page).fill('퇴사')
  await expect(taskRow(page, '퇴사')).toBeVisible()
  await expect(pop(page).getByRole('group')).toHaveCount(1)
  await expect(pop(page)).not.toContainText('검색 결과가 없습니다.')
  await shot(page, 'guide-leave-1280')

  await box(page).fill('csv')
  await expect(taskRow(page, '일괄 등록')).toBeVisible()
  // 객체도 업무도 없으면 "찾은 것이 없습니다"
  await box(page).fill('zz없는말zz')
  await expect(pop(page)).toContainText('검색 결과가 없습니다.')

  // 사람 이름에 "분실" 을 넣어 객체 결과와 업무가 함께 보이게 한다
  const tag = uniqueTag(5)
  const res = await page.request.post('/api/directory/people', { data: { email: `e2e-r343-${tag}@example.com`, name: `분실 담당 ${tag}`, orgId: null, jobRoleId: null } })
  expect(res.ok()).toBeTruthy()
  const person = (await res.json()) as { id: string }
  await box(page).fill(`분실 담당 ${tag}`)
  await expect(pop(page).getByRole('link', { name: new RegExp(`분실 담당 ${tag}`) })).toBeVisible()
  // 이 검색어는 업무 이름 "분실" 을 포함하지 않으므로 업무가 없다 — 업무와 객체를 함께 보려면 "분실" 만
  await box(page).fill('분실')
  await expect(taskRow(page, '분실')).toBeVisible()
  await expect(pop(page).getByRole('link', { name: new RegExp(`분실 담당 ${tag}`) })).toBeVisible()
  const order = await pop(page).evaluate((el) => {
    const t = el.querySelector('.gsearch__tasks')!
    const hit = el.querySelector('.gsearch__hit')!
    return t.compareDocumentPosition(hit) & Node.DOCUMENT_POSITION_FOLLOWING
  })
  expect(order).toBeTruthy()
  // 선택하지 않은 Enter 는 기존과 같이 첫 객체 결과
  await box(page).press('Enter')
  await expect(page).toHaveURL(new RegExp(`/ko/people/${person.id}$`))

  // 비어 있는 칸의 Enter 는 동작하지 않는다
  await page.goto('/ko/assets')
  await box(page).click()
  await box(page).press('Enter')
  await expect(page).toHaveURL(/\/ko\/assets$/)
  expect(errors).toEqual([])
})

test('390px — 돋보기를 눌러 펼치고 업무 이름 아래 단계가 줄바꿈되며 가로로 넘치지 않는다 (R-343)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/assets')
  // 프로필 메뉴에서 열면 접힌 칸이 먼저 펼쳐진다
  await page.locator('.top__me').click()
  await page.getByRole('button', { name: '업무 안내' }).click()
  await expect(box(page)).toBeFocused()
  await expect(taskRow(page, '퇴사')).toBeVisible()
  const popBox = (await pop(page).boundingBox())!
  expect(popBox.x).toBeGreaterThanOrEqual(0)
  expect(popBox.x + popBox.width).toBeLessThanOrEqual(390)
  expect(await pop(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'guide-empty-390')
})

test('단계 링크는 모두 실제 화면을 연다 — 최고 관리자 (R-343)', async ({ page }) => {
  await page.goto('/ko/assets')
  await box(page).click()
  const hrefs = await pop(page).locator('a.gsearch__step').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!))])
  expect(hrefs.length).toBeGreaterThanOrEqual(10)
  for (const href of hrefs) {
    const res = await page.goto(href)
    expect(res?.status(), href).toBe(200)
    await expect(page.locator('main'), href).not.toContainText('페이지를 찾을 수 없습니다')
  }
})

const BASE = 'http://localhost:3000'

/** 로그인 계정을 준 일반 사용자 창(r339 와 같은 길) */
async function plainUser(browser: Browser, page: Page, personId: string, email: string) {
  const grant = await page.request.post('/api/admin/accounts', { data: { personId } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${180 + randomInt(5)}`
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

test('일반 사용자 — 본인 업무 2개, 두 번의 클릭으로 본인 상세 · 의견 보내기 창이 열린다 (R-343)', async ({ page, browser }) => {
  const tag = uniqueTag(6)
  const email = `e2e-r343u-${tag}@example.com`
  const res = await page.request.post('/api/directory/people', { data: { email, name: `E2E 안내 ${tag}`, orgId: null, jobRoleId: null } })
  expect(res.ok()).toBeTruthy()
  const person = (await res.json()) as { id: string }
  const { ctx, user } = await plainUser(browser, page, person.id, email)
  const errors = watchErrors(user)
  try {
    await user.goto('/ko')
    // 클릭 1 — 검색 칸
    await box(user).click()
    await expect(pop(user).getByRole('group')).toHaveCount(2)
    await expect(taskRow(user, '내 자산 확인')).toBeVisible()
    await expect(taskRow(user, '분실')).toBeVisible()
    await shot(user, 'guide-user-1280')
    // 클릭 2 — "내 자산 · 계정"
    await taskRow(user, '내 자산 확인').getByRole('option', { name: '내 자산 · 계정' }).click()
    await expect(user).toHaveURL(new RegExp(`/ko/people/${person.id}$`))
    await expect(user.locator('main')).toContainText(`E2E 안내 ${tag}`)

    // 의견 보내기 단계는 화면을 옮기지 않고 창을 연다
    await box(user).click()
    await taskRow(user, '내 자산 확인').getByRole('option', { name: '의견 보내기' }).click()
    await expect(user.getByRole('dialog')).toBeVisible()
    await expect(user).toHaveURL(new RegExp(`/ko/people/${person.id}$`))
    await user.keyboard.press('Escape')

    // 본인 업무의 단계 링크도 모두 실제 화면
    await box(user).click()
    const hrefs = await pop(user).locator('a.gsearch__step').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!))])
    for (const href of hrefs) expect((await user.goto(href))?.status(), href).toBe(200)
    expect(errors).toEqual([])
  } finally {
    await ctx.close()
  }
})
