import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 임직원 상세 › 보유 자산에서 바로 할당 · 회수 접수(03-decisions 13-394 ① · 리뷰 R-339, screens/directory "임직원 상세").
 *
 * - 열은 자산번호 · 이름 · 동작, 할당일은 이름 아래 보조 글자다.
 * - 사용 중인 줄 끝 [회수 접수] — 누르면 그 줄이 "초기화 필요" 태그로 바뀌고 초점은 구역 제목으로 간다.
 * - [자산 할당](접힘)을 펼치면 재고 후보를 읽는다. 검색해도 선택은 유지되고, "n개 할당" 한 번으로 모두 할당한다.
 * - 키보드만으로 펼치기 · 검색 · 선택 · 할당이 된다. 390px 에서 가로로 넘치지 않는다.
 * - 펼친 뒤 다른 사람에게 할당된 자산은 "자산번호 — 이유" 로 남고 나머지는 할당된다. 일반 사용자의 본인 상세에는 버튼 · 구획이 없다.
 * 일반 사용자 로그인 출처 주소는 198.51.100.170 ~ 174(다른 테스트와 겹치지 않음).
 * 후보 범위(재고 · 사고 없음 · 보조저장매체 제외 · 관리 책임자는 맡은 것만)와 구획 표시 판정은 DB 테스트
 * (modules/lifecycle/tests/person-assets.db.test.ts)가 본다.
 */
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.ok(), `${url} ${res.status()}`).toBeTruthy()
  return (await res.json()) as T
}
const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('임직원 상세 보유 자산 — [자산 할당]으로 두 대를 한 번에 할당하고 줄 끝 [회수 접수]로 회수한다 (R-339)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const person = await post(page, '/api/directory/people', { email: `e2e-r339-${tag}@example.com`, name: `E2E 할당 ${tag}`, orgId: null, jobRoleId: null })
  const held = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 보유 노트북 ${tag}` })
  expect((await page.request.post(`/api/lifecycle/assets/${held.id}/action`, { data: { action: 'ASSIGN', holderId: person.id } })).ok()).toBeTruthy()
  await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 예비 노트북 ${tag}` })
  await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 예비 모니터 ${tag}` })

  await page.goto(`/ko/people/${person.id}`)
  const region = page.getByRole('region', { name: /보유 자산/ })
  await expect(region.getByRole('columnheader')).toHaveText(['자산번호', '이름', '동작'])
  const heldRow = region.getByRole('row', { name: new RegExp(`E2E 보유 노트북 ${tag}`) })
  await expect(heldRow.locator('.person-assets__on')).toHaveText(/^\d{4}\/\d{2}\/\d{2} 할당$/)
  const heldNo = (await heldRow.getByRole('link').textContent())!.trim()
  await expect(heldRow.getByRole('button', { name: `회수 접수 ${heldNo}` })).toBeVisible()

  // [자산 할당] — 키보드로 펼치고 검색한다
  const summary = region.locator('.person-grant > summary')
  await expect(summary).toHaveText('자산 할당')
  await summary.focus()
  await page.keyboard.press('Enter')
  const form = region.getByRole('form', { name: '자산 할당' })
  const search = form.getByRole('searchbox', { name: '자산번호 · 이름 · 분류 검색' })
  await page.keyboard.press('Tab')
  await expect(search).toBeFocused()
  await page.keyboard.type(`예비 노트북 ${tag}`)
  const laptop = form.getByRole('checkbox', { name: new RegExp(`E2E 예비 노트북 ${tag}`) })
  await expect(laptop).toBeVisible()
  await expect(form.getByRole('checkbox')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(laptop).toBeFocused()
  await page.keyboard.press('Space')
  await expect(laptop).toBeChecked()

  // 다른 검색으로 바꿔도 앞의 선택은 맨 위에 남는다
  await search.fill(`예비 모니터 ${tag}`)
  const monitor = form.getByRole('checkbox', { name: new RegExp(`E2E 예비 모니터 ${tag}`) })
  await expect(monitor).toBeVisible()
  await expect(form.getByRole('checkbox').first()).toHaveAccessibleName(new RegExp(`E2E 예비 노트북 ${tag}`))
  await expect(laptop).toBeChecked()
  await monitor.check()
  await form.getByRole('button', { name: '2개 할당' }).click()

  await expect(region.getByRole('row', { name: new RegExp(`E2E 예비 노트북 ${tag}`) })).toBeVisible()
  await expect(region.getByRole('row', { name: new RegExp(`E2E 예비 모니터 ${tag}`) })).toBeVisible()
  await expect(region.locator('.person-card__count')).toHaveText('3개')
  await expect(search).toBeFocused() // 할당 뒤 초점은 검색 칸에 남는다
  await search.fill(tag)
  await expect(form).toContainText('검색 결과가 없습니다.')

  // 줄 끝 [회수 접수] — 줄은 "초기화 필요" 태그가 되고 초점은 구역 제목으로
  await heldRow.getByRole('button', { name: `회수 접수 ${heldNo}` }).click()
  await expect(heldRow.locator('.tag')).toHaveText('초기화 필요')
  await expect(heldRow.getByRole('button')).toHaveCount(0)
  await expect(page.locator('#person-assets-title')).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(region).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  await region.locator('.person-grant > summary').click()
  await expect(region.getByRole('form', { name: '자산 할당' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

const BASE = 'http://localhost:3000'

/** 로그인 계정을 준 일반 사용자 창(r133 과 같은 길) */
async function plainUser(browser: Browser, page: Page, personId: string, email: string) {
  const grant = await page.request.post('/api/admin/accounts', { data: { personId } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${170 + randomInt(5)}`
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

test('임직원 상세 [자산 할당] — 펼친 뒤 다른 사람에게 할당된 자산은 이유가 남고 나머지는 할당, 일반 사용자 본인 상세에는 버튼이 없다 (R-339)', async ({ page, browser }) => {
  const tag = uniqueTag(6)
  const email = `e2e-r339u-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 할당 본인 ${tag}`, orgId: null, jobRoleId: null })
  const other = await post(page, '/api/directory/people', { email: `e2e-r339o-${tag}@example.com`, name: `E2E 할당 다른 ${tag}`, orgId: null, jobRoleId: null })
  const a = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 경합 노트북 ${tag}` })
  await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 경합 모니터 ${tag}` })

  await page.goto(`/ko/people/${person.id}`)
  const region = page.getByRole('region', { name: /보유 자산/ })
  await region.locator('.person-grant > summary').click()
  const form = region.getByRole('form', { name: '자산 할당' })
  await form.getByRole('searchbox').fill(tag)
  await expect(form.getByRole('checkbox')).toHaveCount(2)
  const aNo = (await form.getByRole('checkbox', { name: new RegExp(`E2E 경합 노트북 ${tag}`) }).locator('xpath=..').locator('.person-assign__no').textContent())!.trim()
  for (const c of await form.getByRole('checkbox').all()) await c.check()
  // 화면을 연 뒤 다른 사람이 먼저 할당했다
  expect((await page.request.post(`/api/lifecycle/assets/${a.id}/action`, { data: { action: 'ASSIGN', holderId: other.id } })).ok()).toBeTruthy()
  await form.getByRole('button', { name: '2개 할당' }).click()
  await expect(form.getByRole('alert')).toContainText(`${aNo} — `)
  await expect(region.getByRole('row', { name: new RegExp(`E2E 경합 모니터 ${tag}`) })).toBeVisible()
  await expect(region.getByRole('row', { name: new RegExp(`E2E 경합 노트북 ${tag}`) })).toHaveCount(0)

  // 일반 사용자는 본인 상세에서 보유 자산을 보지만 [회수 접수] · [자산 할당]이 없다
  const { ctx, user } = await plainUser(browser, page, person.id, email)
  await user.goto(`/ko/people/${person.id}`)
  const mine = user.getByRole('region', { name: /보유 자산/ })
  await expect(mine.getByRole('row', { name: new RegExp(`E2E 경합 모니터 ${tag}`) })).toBeVisible()
  await expect(mine.getByRole('button')).toHaveCount(0)
  await expect(mine.locator('.person-grant')).toHaveCount(0)
  await ctx.close()
})
