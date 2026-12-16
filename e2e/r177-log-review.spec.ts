import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-177 — 로그 점검 기록(03-flows 25 · 03-decisions 13-241, 기준 그림 log-review-1215).
 * ① 점검 전 → 기록 창(이상 있음 · 메모 없으면 안내) → 저장 → 점검 뒤 한 줄, 대시보드 오늘 할 일 "로그 점검" 이 사라진다.
 *    지난달분 기록은 하나뿐이라(같은 달 두 번째는 거절) **빈 시험 DB 에서만 돈다** — `E2E_EMPTY_DB=1`.
 * ② 로그인 이력 권한이 없는 사용자 — api 404, 오늘 할 일에 "로그 점검" 이 없다(공용 시험 DB 에서도 돈다).
 * 출처 IP 는 문서용 예약 대역 198.51.100.2 ~ 4(다른 시험과 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

/** 한국 시각 기준 지난달 번호(1월이면 12) */
function lastMonth(): number {
  const kst = new Date(Date.now() + 9 * 3_600_000)
  const m = kst.getUTCMonth() // 0 = 1월
  return m === 0 ? 12 : m
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

const VIEWS = [['light', 1280], ['dark', 1280], ['light', 390]] as const

test('점검 전 → 기록 → 점검 뒤, 오늘 할 일이 사라진다 (R-177)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 시험 DB 에서만 — E2E_EMPTY_DB=1')
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const n = lastMonth()
  const line = page.getByRole('region', { name: '로그인 이력 · 변경 이력 점검' })

  // 대시보드 — 무채색 카드 하나
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko')
  const today = page.getByRole('region', { name: '로그 점검', exact: true })
  await expect(today).toBeVisible()
  await expect(today).toContainText(`${n}월분 미완료`)
  await expect(today).not.toHaveClass(/today-card--/)
  await shot(page, 'r177-dashboard-today-light-1280')

  // 점검 전
  for (const [theme, width] of VIEWS) {
    await view(page, '/ko/settings/login-log', theme, width)
    await expect(line).toContainText(`${n}월분 점검 · 미완료`)
    await expect(line.getByRole('button', { name: '점검 기록 남기기' })).toBeVisible()
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `r177-before-${theme}-${width}`)
  }

  // 기록 창 — 이상 있음인데 메모가 없으면 안내
  await view(page, '/ko/settings/login-log', 'light', 1280)
  await line.getByRole('button', { name: '점검 기록 남기기' }).click()
  const dlg = page.getByRole('dialog', { name: `${n}월분 점검 기록` })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('radio', { name: '이상 없음' })).toBeChecked()
  await dlg.getByRole('radio', { name: '이상 있음' }).check()
  await expect(dlg.getByRole('radio', { name: '이상 있음' })).toBeChecked()
  await dlg.getByRole('textbox').fill('   ')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg.getByRole('alert')).toContainText('메모')
  await shot(page, 'r177-dialog-light-1280')
  await dlg.getByRole('textbox').fill('같은 IP 의 새벽 실패 묶음 — 본인 확인 완료(예시)')
  await shot(page, 'r177-dialog-filled-light-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()

  // 점검 뒤 — 버튼 없음, 이상 있음은 주황 글자
  for (const [theme, width] of VIEWS) {
    await view(page, '/ko/settings/login-log', theme, width)
    await expect(line).toContainText(new RegExp(`${n}월분 점검 · \\d{4}/\\d{2}/\\d{2} · 이상 있음 · `))
    await expect(line.getByRole('button')).toHaveCount(0)
    await expect(line.locator('.log-review__issue')).toHaveText('이상 있음')
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `r177-after-${theme}-${width}`)
  }

  // 같은 달 두 번째 저장은 거절
  const again = await page.request.post('/api/ip-guard/log-review', { data: { result: 'OK', memo: '' } })
  expect(again.status()).toBe(409)

  // 대시보드 — 카드가 사라진다
  await page.goto('/ko')
  await expect(page.locator('.today-card')).not.toHaveCount(0)
  await expect(page.getByRole('region', { name: '로그 점검', exact: true })).toHaveCount(0)
  await shot(page, 'r177-dashboard-done-light-1280')
  expect(errors).toEqual([])
})

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r177-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 점검 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const ip = `198.51.100.${2 + randomInt(3)}`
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

test('권한 — 로그인 이력 권한이 없으면 api 404, 오늘 할 일에 "로그 점검" 이 없다 (R-177)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const { user, close } = await loginPlain(browser, page, uniqueTag(5))
  try {
    expect((await user.request.get('/api/ip-guard/log-review')).status()).toBe(404)
    expect((await user.request.post('/api/ip-guard/log-review', { data: { result: 'OK', memo: '' } })).status()).toBe(404)
    await user.goto('/ko')
    await expect(user.getByRole('region', { name: '로그 점검', exact: true })).toHaveCount(0)
  } finally {
    await close()
  }
})
