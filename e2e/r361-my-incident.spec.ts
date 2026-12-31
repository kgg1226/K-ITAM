import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 본인 임직원 상세의 보유 자산 줄 [사고 신고](03-decisions 13-408 · 리뷰 R-361, screens/directory "임직원 상세" 보유 자산).
 *
 * - 일반 사용자는 업무 안내 → "사고 신고" → 줄의 [사고 신고] 세 번의 클릭으로 그 자산의 신고 화면에 간다.
 * - 버튼 이름은 "사고 신고 {자산번호}" 이고 [회수 접수] 와 같은 높이다. 신고한 뒤 그 줄에는 버튼이 없다.
 * - 자산번호 링크는 링크 색(`--a700`)이다. 담당자가 남의 상세를 보면 [회수 접수] 만 있다. 390px 에서 버튼 이름이 줄바꿈되지 않는다.
 * 일반 사용자 로그인 출처 주소는 198.51.100.185 ~ 189.
 * 누구의 어떤 줄에 버튼이 있는지는 DB 테스트(modules/lifecycle/tests/person-assets.db.test.ts)가 본다.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.ok(), `${url} ${res.status()}`).toBeTruthy()
  return (await res.json()) as T
}
const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const BASE = 'http://localhost:3000'

/** 로그인 계정을 준 일반 사용자 창(r339 · r343 과 같은 길) */
async function plainUser(browser: Browser, page: Page, personId: string, email: string) {
  const grant = await page.request.post('/api/admin/accounts', { data: { personId } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${185 + randomInt(5)}`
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

test('일반 사용자 — 업무 안내에서 세 번의 클릭으로 신고 화면, 신고한 뒤 그 줄에는 버튼이 없다 · 담당자는 [회수 접수] 만 (R-361)', async ({ page, browser }) => {
  const tag = uniqueTag(6)
  const email = `e2e-r361-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 신고 ${tag}`, orgId: null, jobRoleId: null })
  const nb = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 신고 노트북 ${tag}` })
  const pc = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 수리 데스크톱 ${tag}` })
  for (const a of [nb, pc]) expect((await page.request.post(`/api/lifecycle/assets/${a.id}/action`, { data: { action: 'ASSIGN', holderId: person.id } })).ok()).toBeTruthy()
  expect((await page.request.post(`/api/lifecycle/assets/${pc.id}/action`, { data: { action: 'REPAIR_IN' } })).ok()).toBeTruthy()

  // 담당자(최고 관리자)가 남의 상세를 보면 — 사용 중 줄은 [회수 접수], 수리 중 줄은 태그만. 신고 버튼은 없다
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/people/${person.id}`)
  const mgrRegion = page.getByRole('region', { name: /보유 자산/ })
  await expect(mgrRegion.getByRole('button', { name: /^회수 접수 / })).toHaveCount(1)
  await expect(mgrRegion.getByRole('link', { name: /^사고 신고 / })).toHaveCount(0)
  await shot(page, 'manager-after-1280')

  const { ctx, user } = await plainUser(browser, page, person.id, email)
  const errors = watchErrors(user)
  try {
    await user.setViewportSize({ width: 1280, height: 900 })
    await user.goto('/ko')
    // 클릭 1 — 검색 칸 · 클릭 2 — 업무 안내 "사고 신고"
    await user.getByRole('combobox', { name: '자산번호 · 이름 · 사람 · 업무' }).click()
    await user.locator('#gsearch-pop').getByRole('option', { name: '사고 신고' }).click()
    await expect(user).toHaveURL(new RegExp(`/ko/people/${person.id}$`))

    const region = user.getByRole('region', { name: /보유 자산/ })
    const nbRow = region.getByRole('row', { name: new RegExp(`E2E 신고 노트북 ${tag}`) })
    const pcRow = region.getByRole('row', { name: new RegExp(`E2E 수리 데스크톱 ${tag}`) })
    const nbNo = (await nbRow.getByRole('link').first().textContent())!.trim()
    const pcNo = (await pcRow.getByRole('link').first().textContent())!.trim()
    // 자산번호는 링크 색, 수리 중 줄은 태그 아래에 버튼
    const linkColor = await nbRow.getByRole('link', { name: nbNo, exact: true }).evaluate((el) => getComputedStyle(el).color)
    const a700 = await user.evaluate(() => {
      const p = document.createElement('span'); p.style.color = 'var(--a700)'; document.body.append(p)
      const c = getComputedStyle(p).color; p.remove(); return c
    })
    expect(linkColor).toBe(a700)
    await expect(pcRow.locator('.tag')).toHaveText('수리 중')
    const pcBtn = pcRow.getByRole('link', { name: `사고 신고 ${pcNo}` })
    await expect(pcBtn).toBeVisible()
    const [tagBox, btnBox] = [await pcRow.locator('.tag').boundingBox(), await pcBtn.boundingBox()]
    expect(btnBox!.y).toBeGreaterThan(tagBox!.y + tagBox!.height - 1)
    await expect(region.getByRole('button')).toHaveCount(0)
    await shot(user, 'user-after-1280')

    // 390px — 버튼 이름이 한 줄이고 가로로 넘치지 않는다
    await user.setViewportSize({ width: 390, height: 844 })
    const btn = nbRow.getByRole('link', { name: `사고 신고 ${nbNo}` })
    await expect(btn).toBeVisible()
    const h = await btn.evaluate((el) => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(el).lineHeight) || 0])
    expect(h[0]).toBeLessThanOrEqual(34)
    expect(await overflowsX(user)).toBe(false)
    await shot(user, 'user-after-390')
    await user.setViewportSize({ width: 1280, height: 900 })

    // 클릭 3 — 줄의 [사고 신고] → 그 자산으로 신고 화면이 열린다
    await btn.click()
    await expect(user).toHaveURL(new RegExp(`/ko/incidents/report\\?asset=${nb.id}$`))
    await user.locator('.incidents__report input').fill('E2E 지하철에 두고 내림')
    await user.click('.incidents__report button[type=submit]')
    await user.waitForURL(`**/assets/${nb.id}`)

    // 신고한 자산의 줄에는 버튼이 없고, 수리 중 자산의 버튼은 남는다
    await user.goto(`/ko/people/${person.id}`)
    await expect(nbRow).toBeVisible()
    await expect(nbRow.getByRole('link', { name: /^사고 신고 / })).toHaveCount(0)
    await expect(pcRow.getByRole('link', { name: `사고 신고 ${pcNo}` })).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await ctx.close()
  }
})
