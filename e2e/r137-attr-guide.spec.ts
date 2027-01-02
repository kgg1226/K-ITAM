import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-137(rulebook 04-ui "적게 적는다") — 분류 화면의 속성 카드. 예전 속성 정의 화면을 합치면서(03-decisions 13-464 · 리뷰 R-431) "사용 안내" 상자는 없앴다.
 * 추가 · 템플릿 버튼과 추가 칸은 `classification` 수정 권한이 있을 때만 그리고, 권한이 없으면 할 일도 적지 않는다.
 * 일반 사용자 로그인 출처 주소는 192.0.2.71 ~ 99(다른 테스트와 겹치지 않음). 이름 · 주소는 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'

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

/** 분류 하나를 만들어 id 를 준다 — 속성이 없는 새 분류 */
async function emptyClass(page: Page, name: string) {
  const res = await page.request.post('/api/classification/classes', {
    data: { name, code: await unusedClassCode(page, 'G'), parentId: null, defaultCia: null, defaultImportance: null, retentionMonths: null },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

test('속성 카드 — 분류를 선택하면 열리고, 수정 권한이 있을 때만 추가 버튼 · 추가 칸이 있다(R-137)', async ({ browser, page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const cls = await emptyClass(page, `E2E R137 ${tag}`)
  await page.setViewportSize({ width: 1280, height: 900 })
  // 분류를 선택하기 전에는 속성 카드가 없다
  await page.goto('/ko/settings/classification')
  await expect(page.locator('.attr-def')).toHaveCount(0)
  await page.goto(`/ko/settings/classification?class=${cls.id}`)
  const card = page.getByRole('region', { name: '속성 입력 칸 0개' })
  await expect(card.locator('.attr-def__tools').getByRole('button', { name: '기본 속성 템플릿' })).toBeVisible()
  await card.getByRole('link', { name: '속성 추가' }).click()
  await expect(card.getByRole('region', { name: '속성 추가' })).toBeVisible()
  await shot(page, 'r137-attrs-manager-light-1280')

  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    await user.setViewportSize({ width: 1280, height: 900 })
    // 주소로 추가 칸을 열어도 그리지 않는다
    await user.goto(`/ko/settings/classification?class=${cls.id}&attr=new`)
    const seen = user.getByRole('region', { name: '속성 입력 칸 0개' })
    await expect(seen.locator('.attr-def__empty')).toHaveText('이 분류에는 속성이 없습니다.')
    await expect(seen.locator('.attr-def__tools')).toHaveCount(0)
    await expect(seen).not.toContainText('속성 추가')
    await shot(user, 'r137-attrs-view-light-1280')
  } finally {
    await ctx.close()
  }
  expect(errors).toEqual([])
})
