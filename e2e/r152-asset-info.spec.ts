import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-152 — 자산 목록 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/AssetsInfo.png`).
 * - 테스트 계정(최고 관리자) — 이 테스트가 만든 분류 둘의 자산 여섯을 분류로 걸러 세 카드(운영 상태 · 분류 · 무상 수리 만료)와 목록 카드를 본다.
 *   값은 거른 목록과 같다. 항목을 누르면 그 값으로 걸러진다. 밝은 · 어두운 × 1280 · 390px 에서 가로 넘침 없음.
 * - 값이 적을 때 — 맞는 자산이 없는 검색어로 거르면 세 카드 모두 빈 그림 대신 "아직 기록이 없습니다".
 * - 권한 그룹 없는 사용자 — 자산 목록과 같은 조회 범위라 세 카드의 수가 최고 관리자와 같다(카드에는 사람 이름이 없다).
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 둔다(r126 과 같은 길). 출처 IP 는 문서용 예약 대역
 * 203.0.113.100 ~ 149(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com 이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

/** 분류 둘(노트북 · 모니터)과 자산 여섯 — 사용 중 셋 · 재고 하나 · 수리 중 하나 · 초기화 필요 하나, 무상 수리 만료는 지남 · 임박 · 먼 날 · 없음 */
async function seed(page: Page, tag: string) {
  const nb = await post<{ id: string }>(page, '/api/classification/classes', { parentId: null, name: `E2E 노트북 ${tag}`, code: await unusedClassCode(page, 'N') })
  const mo = await post<{ id: string }>(page, '/api/classification/classes', { parentId: null, name: `E2E 모니터 ${tag}`, code: await unusedClassCode(page, 'M') })
  const person = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r152-${tag}@example.com`, name: `자산 ${tag}`, orgId: null, jobRoleId: null })
  const plan: [string, string, string | null, string[]][] = [
    [nb.id, '개발용 노트북 14인치', kstDay({ days: 390 }), ['ASSIGN']],
    [mo.id, '사무용 모니터 27인치', kstDay({ days: 17 }), ['ASSIGN']],
    [nb.id, '디자인용 노트북 16인치', kstDay({ days: 110 }), ['ASSIGN', 'REPAIR_IN']],
    [mo.id, '회의실 모니터', kstDay({ days: 200 }), []],
    [nb.id, '개발용 노트북 13인치', kstDay({ days: -18 }), ['ASSIGN', 'RETURN']],
    [nb.id, '사무용 노트북 15인치', null, ['ASSIGN']],
  ]
  for (const [classId, name, warrantyUntil, actions] of plan) {
    const a = await post<{ id: string }>(page, '/api/lifecycle/assets', {
      name: `${name} ${tag}`, classId, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil, eolUntil: null,
    })
    for (const action of actions) {
      await post(page, `/api/lifecycle/assets/${a.id}/action`, action === 'ASSIGN' ? { action, holderId: person.id } : action === 'REPAIR_IN' ? { action, repairTo: 'IN_STOCK' } : { action })
    }
  }
  return { nb: nb.id, mo: mo.id }
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r152-user-${tag}@example.com`
  const { id } = await post<{ id: string }>(page, '/api/directory/people', { email, name: `E2E 자산 보기 ${tag}`, orgId: null, jobRoleId: null })
  const { tempPassword } = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: id })
  expect(tempPassword).toBeTruthy()
  const ip = `203.0.113.${100 + randomInt(50)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: tempPassword },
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

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('자산 목록 세 카드 — 거른 목록과 같은 값, 누르면 거름, 밝은 · 어두운 × 1280 · 390px (R-152)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const { nb, mo } = await seed(page, tag)
  const url = `/ko/assets?classId=${nb}&classId=${mo}`

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  const status = card(page, '운영 상태')
  await expect(status.getByRole('img')).toHaveAttribute('aria-label', '운영 상태 6대 — 사용 중 3, 재고 1, 수리 중 1, 초기화 필요 1')
  await expect(status.locator('.info-card__note')).toHaveText('6대')
  // 초기화 필요만 주의색(주황), 분실 0 은 무채색
  await expect(status.getByRole('link', { name: '초기화 필요' })).toHaveClass(/is-warn/)
  await expect(status.getByRole('link', { name: '분실' })).not.toHaveClass(/is-bad/)

  const cls = card(page, '분류')
  await expect(cls.locator('.info-card__note')).toHaveText('2종')
  await expect(cls.locator('.assets__bars li')).toHaveCount(2)
  await expect(cls.locator('.assets__bars li').first()).toContainText(`E2E 노트북 ${tag}`)
  await expect(cls.locator('.assets__bars li').first().locator('b')).toHaveText('4')

  const tl = card(page, '무상 수리 만료')
  await expect(tl.locator('.info-card__note')).toHaveText('만료일 없음 1대')
  // 1년 안의 점 넷(−18 · 17 · 110 · 200일), 390일은 오른쪽 끝 "1년 넘음 1대"
  await expect(tl.locator('.assets__tl-dot')).toHaveCount(4)
  await expect(tl.locator('.assets__tl-ends')).toContainText('1년 넘음 1대')
  // 이미 만료된 점(−18일)은 회색 — 붉은색은 쓰지 않는다(13-409 · 리뷰 R-362). 17일 뒤는 주황
  await expect(tl.locator('.assets__tl-dot--d3')).toHaveCount(0)
  await expect(tl.locator('.assets__tl-dot--d2')).toHaveCount(1)
  await expect(tl.locator('.assets__tl-label .dday.d0', { hasText: '18일 지남' })).toHaveCount(1)
  await expect(tl.getByText('18일 지남')).toBeVisible()
  await expect(tl.getByText('17일 전')).toBeVisible()

  await expect(page.getByRole('region', { name: '자산 목록', exact: true })).toBeVisible()
  await shot(page, 'r152-assets-light-1280')

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (!(theme === 'light' && width === 1280)) await shot(page, `r152-assets-${theme}-${width}`)
    }
  }

  // 항목을 누르면 그 값으로 거른다 — 분류 거르기는 들고 간다
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  await card(page, '운영 상태').getByRole('link', { name: '수리 중' }).click()
  await expect(page).toHaveURL(/status=REPAIR/)
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(1)
  await expect(page.locator('.assets__table tbody tr')).toContainText(`디자인용 노트북 16인치 ${tag}`)
  await page.goto(url)
  await card(page, '분류').getByRole('link', { name: `E2E 모니터 ${tag}` }).click()
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('값이 적을 때 — 세 카드가 빈 그림 대신 안내 한 줄(R-152)', async ({ page }) => {
  await page.goto(`/ko/assets?q=${encodeURIComponent(`없는 자산 ${uniqueTag(6)}`)}`)
  for (const name of ['운영 상태', '분류', '무상 수리 만료']) {
    await expect(card(page, name).locator('.info-card__empty')).toHaveText('아직 기록이 없습니다')
  }
  await expect(card(page, '운영 상태').getByRole('img')).toHaveCount(0)
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/ko/assets?q=${encodeURIComponent('없는 자산 예시')}`)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      expect(await overflowsX(page)).toBe(false)
      await shot(page, `r152-assets-empty-${theme}-${width}`)
    }
  }
})

test('권한 그룹 없는 사용자 — 자산 목록과 같은 조회 범위로 세 카드를 본다(R-152)', async ({ browser, page }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  const { nb, mo } = await seed(page, tag)
  const url = `/ko/assets?classId=${nb}&classId=${mo}`
  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    // 자산 목록은 조회 권한이 있는 모든 사람이 같은 자산을 본다 — 카드의 수도 같다. 카드는 사람 이름을 싣지 않는다(공개 범위와 무관)
    await page.goto(url)
    const res = await user.goto(url)
    expect(res?.status()).toBeLessThan(400)
    for (const name of ['운영 상태', '분류', '무상 수리 만료']) {
      await expect(card(user, name).locator('.info-card__note')).toHaveText(await card(page, name).locator('.info-card__note').innerText())
    }
    await expect(card(user, '운영 상태').getByRole('img')).toHaveAttribute('aria-label', '운영 상태 6대 — 사용 중 3, 재고 1, 수리 중 1, 초기화 필요 1')
    await expect(user.getByRole('region', { name: '자산 목록', exact: true })).toBeVisible()
    await shot(user, 'r152-assets-plain-user')
  } finally {
    await ctx.close()
  }
})
