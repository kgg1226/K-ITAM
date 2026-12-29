import { randomBytes, randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-333 — 메신저 발송 설정을 관리자 설정 › 알림 · 메신저 한 곳으로 통합하고, 일반 설정 › 받을 알림에서
 * 끌 수 없는 종류를 "항상 받는 알림 n종" 한 줄로 접는다(03-decisions 13-391, screens core-settings "받을 알림" · "받는 계정",
 * 기준 그림 docs/design/mockup/notify-merge-1229/).
 *
 * 테스트 계정은 최고 관리자라 받을 알림이 모두 끌 수 없는 종류다(접힌 줄만 보인다). 둘째 계정은 소프트웨어 관리 책임자만 맡은
 * 일반 계정 — 끌 수 있는 종류가 없고 링크도 없다. 임시 비밀번호는 api 응답에서 받아 이 테스트 안에서만 쓴다(r68-offboard 와 같은 길).
 * 이름은 지어낸 것, 메일은 example.com 이다(13-150). 출처 IP 는 문서용 예약 대역(RFC 5737) 203.0.113.200~249.
 */

const BASE = 'http://localhost:3000'
const DIR = process.env.SHOT_DIR ?? 'test-results/r333'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

test('받을 알림 — 끌 수 없는 종류는 접힌 한 줄(기본 닫힘 · n = 태그 수 · 키보드로 펼침), 메신저 링크는 최고 관리자만', async ({ page }) => {
  mkdirSync(DIR, { recursive: true })
  const errors = watchErrors(page)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/settings')
    const card = page.locator('#notify')
    // 메신저 스위치는 이 카드에 없다
    await expect(card.getByRole('switch')).toHaveCount(0)
    const always = card.locator('details.mute-always')
    await expect(always).toHaveCount(1)
    await expect(always).not.toHaveAttribute('open', '')
    const tags = always.locator('.mute-always__tags li')
    const n = await tags.count()
    expect(n).toBeGreaterThan(0)
    await expect(always.locator('summary')).toHaveText(`항상 받는 알림 ${n}종`)
    // 한 종류는 한 번만 — 두 이유로 받으면 "관리 책임자" 에만
    const names = await tags.allTextContents()
    expect(new Set(names).size).toBe(names.length)
    // 키보드로 펼친다
    await always.locator('summary').focus()
    await page.keyboard.press('Enter')
    await expect(always).toHaveAttribute('open', '')
    await expect(always.locator('.mute-always__head').first()).toBeVisible()
    for (const head of await always.locator('.mute-always__head').allTextContents()) expect(['관리 책임자', '최고 관리자']).toContain(head)
    await page.keyboard.press('Enter')
    await expect(always).not.toHaveAttribute('open', '')
    // 최고 관리자에게만 회색 링크
    await expect(card.getByRole('link', { name: '메신저 발송 설정 →' })).toHaveAttribute('href', '/ko/settings/admin/notify')
    expect(await overflowsX(page)).toBe(false)
    await always.locator('summary').click()
    await card.screenshot({ path: `${DIR}/settings-${width}-light.png` })
  }
  expect(errors).toEqual([])
})

test('알림 · 메신저 — 17종, 고정 5종은 구분선 아래 "최고 관리자 전원", 이상 행위 3종 스위치는 켠 채로 잠김, 설명은 title', async ({ page }) => {
  mkdirSync(DIR, { recursive: true })
  const errors = watchErrors(page)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/settings/admin/notify')
    await expect(page.locator('.receivers__table tbody tr')).toHaveCount(17)
    const fixed = page.locator('.receivers__fixed tr')
    await expect(fixed.locator('th')).toHaveText(['관리 책임자 처리 내역', '보안 의견', '권한 상승', '마스킹 해제 내보내기', '분산 대입 의심'])
    for (let i = 0; i < 5; i++) {
      await expect(fixed.nth(i)).toContainText('최고 관리자 전원')
      await expect(fixed.nth(i).getByRole('button', { name: /받는 계정 변경/ })).toHaveCount(0)
    }
    // 보안 의견의 메신저 발송은 변경할 수 있다 — 잠긴 것은 이상 행위 3종뿐
    await expect(fixed.nth(1).getByRole('switch')).toBeEnabled()
    for (let i = 2; i < 5; i++) {
      await expect(fixed.nth(i).getByRole('switch')).toBeDisabled()
      await expect(fixed.nth(i).getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    }
    // 받는 계정 설명은 카드 제목 title + 표의 설명(스크린 리더), 표 아래 문장은 없다
    const head = page.getByRole('heading', { name: '알림 수신 계정' })
    await expect(head).toHaveAttribute('title', /권한이 있는 사람 중에서만 선택할 수 있습니다/)
    await expect(page.locator('.receivers__table')).toHaveAccessibleDescription(/권한이 있는 사람 중에서만 선택할 수 있습니다/)
    await expect(page.locator('#receivers > p.form-help')).toHaveCount(0)
    expect(await overflowsX(page)).toBe(false)
    await page.locator('#receivers').screenshot({ path: `${DIR}/receivers-${width}-light.png` })
  }
  expect(errors).toEqual([])
})

test('받을 알림 — 끌 수 있는 종류가 없는 일반 계정은 접힌 줄만 보이고 메신저 링크가 없다', async ({ page, browser }) => {
  const tag = uniqueTag(7)
  const email = `e2e-r333-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 알림 책임 ${tag}`, orgId: null, jobRoleId: null })
  const managed = await post(page, '/api/account/software', { name: `E2E 알림 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  await post(page, `/api/account/software/${managed.id}/manager`, { personId: person.id, reason: 'e2e R-333 관리 책임자' })

  const ip = `203.0.113.${200 + randomInt(50)}`
  const other = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  try {
    const them = await other.newPage()
    const signIn = await other.request.post('/api/auth/sign-in/email', {
      headers: { 'x-real-ip': ip, 'content-type': 'application/json' },
      data: { email, password: granted.tempPassword },
    })
    expect(signIn.status()).toBe(200)
    const next = `${randomBytes(12).toString('base64url')}Aa1!`
    await them.goto('/ko/settings')
    await them.waitForURL(/\/password$/)
    await them.fill('#cur', granted.tempPassword!)
    await them.fill('#new', next)
    await them.fill('#again', next)
    await them.click('button[type=submit]')
    await them.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
    const accept = await other.request.post(`/api/account/software/${managed.id}/manager/accept`)
    expect(accept.status()).toBe(204)

    await them.goto('/ko/settings')
    const card = them.locator('#notify')
    await expect(card.locator('.mute-list')).toHaveCount(0)
    const always = card.locator('details.mute-always')
    await expect(always).toHaveCount(1)
    await always.locator('summary').click()
    await expect(always.locator('.mute-always__head')).toHaveText(['관리 책임자'])
    const n = await always.locator('.mute-always__tags li').count()
    await expect(always.locator('summary')).toHaveText(`항상 받는 알림 ${n}종`)
    // 담당 소프트웨어는 태그의 title
    await expect(always.locator('.mute-always__tags li').first()).toHaveAttribute('title', new RegExp(`E2E 알림 도구 ${tag}`))
    await expect(card.getByRole('link', { name: '메신저 발송 설정 →' })).toHaveCount(0)
  } finally {
    await other.close()
  }
})
