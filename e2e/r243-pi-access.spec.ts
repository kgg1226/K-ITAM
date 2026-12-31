import { randomBytes, randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 개인정보 접속기록(03-flows 36 · 03-decisions 13-289 · 리뷰 R-243) — 기록 묶음의 "개인정보 접속기록" 탭.
 *
 * - 임직원 목록 · 상세를 열면 그 열람이 탭에 남는다(목록은 범위, 상세는 사람 이름).
 * - 가림을 끈 즉시 내보내기는 사유를 고르기 전에는 생성 버튼이 눌리지 않고, api 도 사유 없이는 400.
 * - 사유를 고르면 파일이 만들어지고 탭에 "내보내기" 줄과 사유가 남는다.
 * - 로그인 이력 권한이 없으면 탭 주소가 404.
 * 사람 이름 · 이메일은 지어낸 값과 example.com 만. 출처 IP 는 198.51.100.250~252(다른 테스트와 겹치지 않음).
 */

const DIR = 'docs/review/captures/r243'
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r243-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 접속 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const ip = `198.51.100.${250 + randomInt(3)}`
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

test.describe.configure({ mode: 'serial' })

test('r243 열람 · 가림 끈 내보내기 사유 — 탭에 남는다', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(DIR, { recursive: true })
  const errors = watchErrors(page)
  const t = uniqueTag(5)
  const name = `윤가상${t}`
  const p = await post(page, '/api/directory/people', { email: `e2e-r243-${t.toLowerCase()}@example.com`, name, orgId: null, jobRoleId: null })

  // ── 열람 — 목록과 상세 ──
  await page.goto('/ko/people?status=CURRENT')
  await page.goto(`/ko/people/${p.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name)

  // ── 가림 끈 내보내기 — api 는 사유 없이 400 ──
  expect((await page.request.post('/api/exports/instant', { data: { targets: ['accounts'], mask: false } })).status()).toBe(400)
  expect((await page.request.post('/api/exports/instant', { data: { targets: ['accounts'], mask: false, reason: 'OTHER' } })).status()).toBe(400)

  // ── 화면 — 끄면 사유 칸이 열리고, 고르기 전에는 버튼이 막힌다 ──
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/exports')
    const form = page.locator('.exports__new')
    await expect(form.getByRole('combobox', { name: '내보내기 사유' })).toHaveCount(0)
    await form.getByRole('switch', { name: '개인정보 가리기' }).click()
    const reason = form.getByRole('combobox', { name: '내보내기 사유' })
    await expect(reason).toBeVisible()
    await expect(form.getByRole('button', { name: '다운로드' })).toBeDisabled()
    await reason.selectOption('OTHER')
    await expect(form.getByRole('button', { name: '다운로드' })).toBeDisabled()
    await form.getByRole('textbox', { name: '메모' }).fill('외부 감사 요청')
    await expect(form.getByRole('button', { name: '다운로드' })).toBeEnabled()
    expect(await overflowsX(page), `/ko/exports ${width} 가 가로로 넘친다`).toBe(false)
    await page.screenshot({ path: `${DIR}/export-reason-${width}.png`, fullPage: true })
  }
  const form = page.locator('.exports__new')
  // 저장되면 버튼 아래 완료 한 줄(13-390 ①) — 결과 카드는 없다
  await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), form.getByRole('button', { name: '다운로드' }).click()])
  await expect(form.locator('.exports__done')).toContainText('다운로드함 · K-ITAM_내보내기_')

  // ── 탭 ──
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/settings/pi-access')
    await expect(page.getByRole('tab', { name: '개인정보 접속기록', selected: true }).or(page.locator('[aria-current="page"]', { hasText: '개인정보 접속기록' })).first()).toBeVisible()
    const table = page.getByRole('region', { name: '개인정보 접속기록 목록' })
    await expect(table.locator('tbody tr').filter({ hasText: `${name} · 임직원 상세` })).toHaveCount(1)
    await expect(table.locator('tbody tr').filter({ hasText: '임직원 목록 · 퇴사 제외' }).first()).toBeVisible()
    const exp = table.locator('tbody tr').filter({ hasText: '소프트웨어 계정 목록 · 마스킹 끔' }).filter({ hasText: '기타 · 외부 감사 요청' }).first()
    await expect(exp).toBeVisible()
    await expect(exp.locator('.tag')).toHaveText('내보내기')
    expect(await overflowsX(page), `/ko/settings/pi-access ${width} 가 가로로 넘친다`).toBe(false)
    await page.screenshot({ path: `${DIR}/pi-access-${width}.png`, fullPage: false })
  }
  expect(errors).toEqual([])
})

test('r243 권한 — 로그인 이력 권한이 없으면 탭이 404', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const { user, close } = await loginPlain(browser, page, uniqueTag(5))
  try {
    const res = await user.goto('/ko/settings/pi-access')
    expect(res?.status()).toBe(404)
  } finally {
    await close()
  }
})
