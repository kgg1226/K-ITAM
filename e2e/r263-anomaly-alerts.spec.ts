import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 이상 행위 알림 셋(03-decisions 13-311 · 03-flows 17 "이상 행위 알림 셋" · 리뷰 R-263) — 알림함 · 받을 알림.
 *
 * - 한 아이디에 서로 다른 IP 여러 곳의 로그인 실패가 몰리면 "분산 대입 의심" 한 건(계정은 앞 두 글자만).
 * - 가림을 끈 즉시 내보내기는 "마스킹 해제 내보내기" 한 건.
 * - 알림함 줄의 점은 주황(빨강이 아님), 누르면 각자 로그인 이력 · 변경 이력으로 간다.
 * - 받을 알림에서는 "항상 받는 알림" 한 줄 안에 있고, 메신저 발송 스위치는 관리자 설정 › 알림 · 메신저 표에서 켠 채로 잠겨 있다(13-391).
 * 출처 IP 는 벤치마크 예약 대역 198.18.x.1 ~ 10(다른 테스트와 겹치지 않음). 아이디는 지어낸 example.com 주소다.
 */

const DIR = 'docs/review/captures/r263'
const BASE = 'http://localhost:3000'
const KINDS = '/ko/notifications?kind=LOGIN_SPRAY&kind=UNMASKED_EXPORT&kind=PRIVILEGE_RAISED'

async function spray(api: APIRequestContext, email: string) {
  const net = 1 + Math.floor(Math.random() * 250)
  for (let i = 1; i <= 10; i++) {
    const r = await api.post('/api/auth/sign-in/email', {
      headers: { 'x-real-ip': `198.18.${net}.${i}`, origin: BASE, 'content-type': 'application/json' },
      data: { email, password: 'wrong-password-e2e-0000' },
    })
    expect(r.status()).toBe(401)
  }
}

async function dotColor(page: Page, kind: string) {
  const row = page.locator('.inbox__item--unread', { has: page.locator('.inbox__kind', { hasText: kind }) }).first()
  await expect(row).toBeVisible()
  const dot = row.locator('.inbox__dot')
  await expect(dot).toHaveClass(/inbox__dot--check/)
  return dot.evaluate((el) => getComputedStyle(el).backgroundColor)
}

test.describe.configure({ mode: 'serial' })

test('r263 분산 대입 의심 · 마스킹 해제 내보내기 — 알림함 주황 점', async ({ page, playwright }) => {
  mkdirSync(DIR, { recursive: true })
  const errors = watchErrors(page)
  const t = uniqueTag(6).toLowerCase()
  const api = await playwright.request.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } })
  await spray(api, `zq${t}@example.com`)
  await api.dispose()
  expect((await page.request.post('/api/exports/instant', { data: { targets: ['accounts'], mask: false, reason: 'AUDIT' } })).status()).toBe(200)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(KINDS)
  const sprayRow = page.locator('.inbox__item', { hasText: 'zq***' }).first()
  await expect(sprayRow).toContainText('분산 대입 의심')
  await expect(sprayRow).toContainText('IP 10곳 · 실패 10회')
  await expect(sprayRow).not.toContainText(t)
  await expect(sprayRow.locator('a')).toHaveAttribute('href', /\/ko\/settings\/login-log\?result=FAIL$/)
  // 주황(--amber) — 메신저로도 가지만 빨간 점(--red)이 아니다
  const amber = await page.evaluate(() => {
    const p = document.createElement('i')
    p.style.color = 'var(--amber)'
    document.body.append(p)
    const c = getComputedStyle(p).color
    p.remove()
    return c
  })
  expect(await dotColor(page, '분산 대입 의심')).toBe(amber)
  expect(await dotColor(page, '마스킹 해제 내보내기')).toBe(amber)
  const exportRow = page.locator('.inbox__item--unread', { has: page.locator('.inbox__kind', { hasText: '마스킹 해제 내보내기' }) }).first()
  await expect(exportRow.locator('a')).toHaveAttribute('href', /\/ko\/settings\/changes\?detail=[0-9a-f-]{36}$/)
  await page.locator('.inbox__day').first().screenshot({ path: `${DIR}/inbox-1280-light.png` })

  // 누르면 그 변경 이력 줄이 펼쳐진다
  await exportRow.locator('a').click()
  await expect(page).toHaveURL(/\/ko\/settings\/changes\?detail=/)
  expect(errors).toEqual([])
})

for (const [w, theme] of [[390, 'light'], [1280, 'dark']] as const) {
  test(`r263 알림함 ${w} ${theme}`, async ({ page }) => {
    mkdirSync(DIR, { recursive: true })
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: w, height: 900 })
    expect((await page.request.post('/api/exports/instant', { data: { targets: ['accounts'], mask: false, reason: 'AUDIT' } })).status()).toBe(200)
    await page.goto(KINDS)
    await dotColor(page, '마스킹 해제 내보내기')
    expect(await overflowsX(page)).toBe(false)
    await page.locator('.inbox__day').first().screenshot({ path: `${DIR}/inbox-${w}-${theme}.png` })
  })
}

test('r263 받을 알림 — 이상 행위 셋은 항상 받는 알림 · 관리자 표의 메신저 발송 잠금', async ({ page }) => {
  mkdirSync(DIR, { recursive: true })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings')
  const always = page.locator('.mute-always')
  await always.locator('summary').click()
  for (const label of ['권한 상승', '마스킹 해제 내보내기', '분산 대입 의심']) {
    await expect(page.locator('.mute-list__row', { has: page.locator('b', { hasText: new RegExp(`^${label}$`) }) })).toHaveCount(0)
    await expect(always.locator('.mute-always__tags li', { hasText: new RegExp(`^${label}$`) })).toHaveCount(1)
  }
  await always.screenshot({ path: `${DIR}/settings-1280-light.png` })
  await page.goto('/ko/settings/admin/notify')
  for (const label of ['권한 상승', '마스킹 해제 내보내기', '분산 대입 의심']) {
    const sw = page.locator('.receivers__fixed tr').filter({ hasText: label }).getByRole('switch', { name: `${label} 메신저 발송` })
    await expect(sw).toBeDisabled()
    await expect(sw).toHaveAttribute('aria-checked', 'true')
  }
})
