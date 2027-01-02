import { expect, test, type Locator, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-413(rulebook 04-ui "저장한 뒤의 화면") — 저장한 뒤 뒤로 가기로 돌아온 화면은 저장한 내용을 보이고,
 * 목록은 떠날 때의 스크롤 위치와 누른 링크의 포커스로 돌아온다.
 *
 * - 자산 등록 · 계약 삭제(`router.replace`) · 임직원 CSV 가져오기 · 메신저 변경 · 실사 [확인] · 의견 보내기 뒤의 화면
 * - 자산 목록 → 상세 → "교체 안 함" → 뒤로: 1280px · 390px 에서 스크롤 위치 · 누른 링크 포커스, 저장하지 않았을 때도 같다
 * - 응답을 기다리는 동안 휠을 사용하면 복원하지 않는다. 누른 링크가 목록에 없으면 건수 줄에 포커스(마우스면 테두리 없음)
 *
 * 이 테스트가 만든 자산 · 계약 · 조직 · 직무 · 사람 · 의견만 본다. 이름은 지어낸 값, 메일은 example.com(03-decisions 13-150).
 */
test.describe.configure({ mode: 'serial' })

const tag = uniqueTag(6)
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const ORIGIN = { origin: 'http://localhost:3000' }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { headers: ORIGIN, data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 뒤로 가기를 주소가 `re` 에 맞을 때까지(최대 4번) — 클라이언트 이동만 거친다 */
async function backTo(page: Page, re: RegExp) {
  for (let i = 0; i < 4; i += 1) {
    await page.goBack()
    if (re.test(page.url())) return
  }
  throw new Error(`뒤로 가기로 ${re} 에 도달하지 못했습니다 — ${page.url()}`)
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY)

/** 지금 포커스가 있는 요소의 href · 테두리 여부 */
const focused = (page: Page) => page.evaluate(() => {
  const e = document.activeElement as HTMLElement
  return { tag: e.tagName, href: e.getAttribute('href'), cls: e.className, ring: e.matches(':focus-visible') }
})

test('자산 등록 — 등록한 뒤 뒤로 가면 목록과 건수에 등록한 자산이 있다', async ({ page }) => {
  const errors = watchErrors(page)
  const name = `E2E 뒤로 등록 ${tag}`
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets?q=${encodeURIComponent(name)}`)
  await expect(page.locator('main tbody tr')).toHaveCount(0)
  await page.locator('main a.btn--primary[href="/ko/assets/new"]').click()
  await page.waitForURL(/\/ko\/assets\/new$/)
  await page.fill('#name', name)
  const save = page.locator('main form button[type=submit]')
  await save.click()
  // 분류 없이 저장하면 한 번 더 묻는다(버튼 글이 바뀐다)
  if (!/\/assets\/[0-9a-f-]{36}$/.test(page.url())) {
    await page.waitForTimeout(300)
    if (!/\/assets\/[0-9a-f-]{36}$/.test(page.url())) await save.click()
  }
  await page.waitForURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  await backTo(page, /\/ko\/assets\?q=/)
  await expect(page.locator('main tbody tr').filter({ hasText: name })).toHaveCount(1)
  expect(errors).toEqual([])
})

test('계약 삭제 — 삭제한 상세는 방문 기록에 없고, 뒤로 가면 필터한 목록에 그 계약이 없고 건수 줄에 포커스', async ({ page }) => {
  const errors = watchErrors(page)
  const sw = await post(page, '/api/account/software', { name: `E2E 뒤로 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const made: string[] = []
  for (const n of ['가', '나']) {
    made.push((await post(page, '/api/cost/contracts', {
      name: `E2E 뒤로 계약 ${tag} ${n}`, vendor: null, cycle: 'ONETIME', amount: '10000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', months: 12, renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })).id)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  const list = `/ko/contracts?q=${encodeURIComponent(`E2E 뒤로 계약 ${tag}`)}`
  await page.goto(list)
  await expect(page.locator('main tbody tr')).toHaveCount(2)
  await page.locator('main tbody a[href*="/contracts/"]').filter({ hasText: '가' }).click()
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)
  await page.getByRole('button', { name: '삭제', exact: true }).first().click()
  await page.locator('.contract__confirm').getByRole('button', { name: '삭제', exact: true }).click()
  await page.waitForURL(/\/ko\/contracts$/)
  // replace 라서 뒤로 한 번에 필터한 목록 — 삭제한 상세로 돌아가지 않는다
  await page.goBack()
  await page.waitForURL(/\/ko\/contracts\?q=/)
  await expect(page.locator('main tbody tr')).toHaveCount(1)
  await expect(page.locator('main tbody')).not.toContainText(`${tag} 가`)
  await expect.poll(async () => (await focused(page)).cls).toContain('pager__sum')
  expect((await focused(page)).ring, '마우스로 이동했으면 포커스 테두리가 없다').toBe(false)
  expect(errors).toEqual([])
})

test('임직원 CSV 가져오기 — 적용한 뒤 뒤로 가면 목록에 가져온 사람이 있다', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const orgName = `뒤로 ${tag}`
  const roleName = `뒤로 직무 ${tag}`
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: orgName })
  await post(page, '/api/directory/job-roles', { name: roleName, cia: { c: 1, i: 1, a: 1 } })
  const email = `r413-${tag}@example.com`
  const csv = '\u{FEFF}' + [['이름', '이메일', '조직', '직책', '직무'], ['한가람', email, orgName, '', roleName]]
    .map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/people?orgId=${org.id}`)
  await expect(page.locator('main tbody tr')).toHaveCount(0)
  await page.locator('main .more__btn').first().click()
  await page.locator('main a[href*="kind=people"]').first().click()
  await page.waitForURL(/\/ko\/import\?kind=people/)
  await page.setInputFiles('#people-import-file', { name: `r413-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  const preview = page.getByRole('region', { name: '미리보기' })
  await preview.getByRole('button', { name: '1명 적용' }).click()
  await expect(page.locator('main [role=status]').filter({ hasText: /적용/ }).first()).toBeVisible()
  await backTo(page, /\/ko\/people\?orgId=/)
  await expect(page.locator('main tbody tr').filter({ hasText: '한가람' })).toHaveCount(1)
  expect(errors).toEqual([])
})

async function pickMessenger(page: Page, value: 'SLACK' | 'TEAMS') {
  const box = page.locator('#messenger')
  const select = box.getByLabel('메신저', { exact: true })
  if ((await select.inputValue()) === value) return
  await select.selectOption(value)
  await box.getByRole('button', { name: '변경', exact: true }).first().click()
  const done = box.getByRole('status').filter({ hasText: '메신저를 변경했습니다.' })
  const dialog = page.getByRole('dialog')
  await expect(done.or(dialog)).toBeVisible()
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: '변경', exact: true }).click()
  await expect(done).toBeVisible()
}

test('메신저 변경 — 다른 설정 탭을 보고 뒤로 가면 변경한 메신저가 선택되어 있다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/admin/integrations')
  const select = () => page.locator('#messenger').getByLabel('메신저', { exact: true })
  const before = await select().inputValue()
  const next = before === 'TEAMS' ? 'SLACK' : 'TEAMS'
  try {
    await pickMessenger(page, next)
    await page.getByRole('link', { name: '회사 정보', exact: true }).first().click()
    await page.waitForURL(/\/settings\/admin\/company/)
    await page.goBack()
    await page.waitForURL(/\/settings\/admin\/integrations/)
    await expect(select()).toHaveValue(next)
  } finally {
    await page.goto('/ko/settings/admin/integrations')
    await pickMessenger(page, before === 'TEAMS' ? 'TEAMS' : 'SLACK')
  }
  expect(errors).toEqual([])
})

test('실사 [확인] — 자산을 열었다 돌아와도, 다른 쪽을 보고 돌아와도 확인한 자산은 확인함', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  page.on('dialog', (d) => d.accept())
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/audit?size=10')
  const pendingRows = () => page.locator('.audit__table').first().locator('tbody tr').filter({ has: page.getByRole('button', { name: '확인', exact: true }) })
  // 열린 회차가 없거나 1쪽에 미확인이 2대 미만이면 자산 12대로 새 회차를 연다
  if (!(await page.locator('.audit__controls').count()) || (await pendingRows().count()) < 2 || !(await page.locator('.pager__nav a[rel=next]').count())) {
    for (let i = 0; i < 12; i += 1) await post(page, '/api/lifecycle/assets', { name: `E2E 뒤로 실사 ${tag} ${i + 1}`, classId: null, ...blank })
    if (await page.locator('.audit__controls').count()) {
      await page.click('.audit__controls button')
      await expect(page.locator('.audit__open')).toBeVisible({ timeout: 60_000 })
    }
    await page.fill('.audit__open input', `E2E R-413 실사 ${tag}`)
    await page.click('.audit__open button[type=submit]')
    await expect(page.locator('.audit__controls')).toBeVisible({ timeout: 30_000 })
    await page.goto('/ko/audit?size=10')
  }
  const rowOf = (no: string) => page.locator('.audit__table').first().locator('tbody tr').filter({ hasText: no })

  // ① 확인 → 자산 열기 → 뒤로
  const first = pendingRows().first()
  const no1 = (await first.locator('td').first().textContent())!.trim()
  await first.getByRole('button', { name: '확인', exact: true }).click()
  await expect(rowOf(no1)).toContainText('확인함')
  await rowOf(no1).locator('a[href*="/assets/"]').first().click()
  await page.waitForURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  await page.goBack()
  await page.waitForURL(/\/ko\/audit/)
  await expect(rowOf(no1)).toContainText('확인함')
  await expect(rowOf(no1).getByRole('button', { name: '확인', exact: true })).toHaveCount(0)

  // ② 확인 → 다음 쪽 → 뒤로
  const second = pendingRows().first()
  const no2 = (await second.locator('td').first().textContent())!.trim()
  await second.getByRole('button', { name: '확인', exact: true }).click()
  await expect(rowOf(no2)).toContainText('확인함')
  await page.locator('.pager__nav a[rel=next]').click()
  await page.waitForURL(/page=2/)
  await page.goBack()
  await page.waitForURL((u) => !/page=2/.test(u.href))
  await expect(rowOf(no2)).toContainText('확인함')
  await expect(rowOf(no1)).toContainText('확인함')
  expect(errors).toEqual([])
})

test('의견 보내기 — 의견함에서 보내면 같은 화면의 목록에 보낸 의견이 있다', async ({ page }) => {
  const errors = watchErrors(page)
  const title = `E2E 뒤로 의견 ${tag}`
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/feedback')
  await expect(page.locator('main')).not.toContainText(title)
  await page.locator('.top__send').click()
  const dialog = page.locator('dialog[open]')
  await dialog.getByLabel('제목').fill(title)
  await dialog.getByLabel('현상').fill('저장한 뒤의 화면을 확인합니다.')
  await dialog.getByRole('button', { name: '보내기', exact: true }).click()
  await expect(dialog.getByRole('status').or(dialog.locator('[role=status]')).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('main')).toContainText(title)
  expect(errors).toEqual([])
})

// ── 스크롤 위치 · 포커스 ──
const listTag = `E2E 뒤로 목록 ${tag}`
const listUrl = `/ko/assets?q=${encodeURIComponent(listTag)}&size=50`

test.describe('자산 목록 — 상세에서 저장하고 뒤로 가면 떠날 때의 위치와 누른 링크', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
    for (let i = 0; i < 40; i += 1) await post(page, '/api/lifecycle/assets', { name: `${listTag} ${String(i + 1).padStart(2, '0')}`, classId: null, ...blank })
    await page.close()
  })

  /** 끝에서 6번째 줄의 링크를 화면에 두고 누른다. 누르기 직전의 스크롤 위치와 href 를 돌려준다 */
  async function openNearEnd(page: Page, n: number): Promise<{ y: number; href: string; link: Locator }> {
    await page.goto(listUrl)
    const links = page.locator('main tbody a[href*="/ko/assets/"]')
    await expect(links).toHaveCount(40)
    const link = links.nth(40 - n)
    await link.scrollIntoViewIfNeeded()
    const y = await scrollY(page)
    expect(y, '목록이 한 화면보다 길어야 한다').toBeGreaterThan(300)
    const href = (await link.getAttribute('href'))!
    await link.click()
    await page.waitForURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
    return { y, href, link }
  }

  async function noReplace(page: Page) {
    const box = page.getByRole('checkbox', { name: '교체 안 함' })
    const saved = page.waitForResponse((r) => r.request().method() !== 'GET' && /\/api\/lifecycle\/assets\//.test(r.url()))
    await box.click()
    expect((await saved).ok()).toBe(true)
    await expect(box).toBeChecked()
  }

  for (const width of [1280, 390]) {
    test(`${width}px — 교체 안 함 저장 뒤 뒤로: 스크롤 위치와 누른 링크의 포커스`, async ({ page }) => {
      const errors = watchErrors(page)
      await page.setViewportSize({ width, height: 700 })
      const { y, href } = await openNearEnd(page, width === 1280 ? 6 : 7)
      await noReplace(page)
      await page.goBack()
      await page.waitForURL(/\/ko\/assets\?q=/)
      await expect.poll(() => scrollY(page), { timeout: 10_000 }).toBeGreaterThan(y - 3)
      expect(Math.abs((await scrollY(page)) - y), `떠날 때 ${y}px`).toBeLessThanOrEqual(2)
      await expect.poll(async () => (await focused(page)).href).toBe(href)
      expect((await focused(page)).ring, '마우스로 눌렀으면 포커스 테두리가 없다').toBe(false)
      expect(errors).toEqual([])
    })
  }

  test('저장하지 않고 뒤로 — 위치 유지와 누른 링크의 포커스', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 })
    const { y, href } = await openNearEnd(page, 8)
    await page.goBack()
    await page.waitForURL(/\/ko\/assets\?q=/)
    await expect.poll(async () => (await focused(page)).href).toBe(href)
    expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(2)
  })

  test('응답을 기다리는 동안 휠을 사용하면 복원하지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 })
    const { y } = await openNearEnd(page, 10)
    await noReplace(page)
    await page.route(/_rsc=/, async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue() })
    await page.goBack()
    await page.waitForTimeout(200)
    await page.mouse.move(600, 400)
    await page.mouse.wheel(0, -200)
    await page.waitForURL(/\/ko\/assets\?q=/)
    await expect(page.locator('main tbody a[href*="/ko/assets/"]')).toHaveCount(40)
    await page.waitForTimeout(800)
    await page.unroute(/_rsc=/)
    expect(Math.abs((await scrollY(page)) - y), `떠날 때 ${y}px 로 돌아가지 않는다`).toBeGreaterThan(50)
  })
})
