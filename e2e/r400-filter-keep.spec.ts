import { expect, test, type Page } from '@playwright/test'
import { loginEither, STATE_FILE } from './helpers'

/**
 * 목록 조건 유지(03-decisions 13-439 · 리뷰 R-400, 기준 docs/design/mockup/filter-keep-0101/README.md 2 ~ 4절).
 *
 * 정기 점검 · 대시보드가 주소에만 거는 조건(반출 중 등)이 페이지 이동 · 필터 버튼 · 선택 칸 · 검색에서 사라지지 않는지,
 * 선택 칸이 없는 조건에는 "필터 해제" 가 있고 그 조건만 해제하는지, 상세의 목록 링크가 마지막으로 본 목록으로 돌아가는지 본다.
 * 결과 건수는 데이터에 따라 달라지므로 링크 · 숨은 칸의 주소로 판정한다.
 */

const hrefs = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''))
const paramsOf = (href: string) => new URL(href, 'http://x').searchParams

test('자산 목록 — 반출 중 조건이 필터 버튼 · 선택 칸 · 검색에서 유지되고 "필터 해제" 는 그 조건만 해제한다', async ({ page }) => {
  await page.goto('/ko/assets?carry=1&size=25')
  // 필터 폼(선택 칸 · 검색)의 숨은 칸 — 폼을 제출해도 carry · size 가 남는다
  const form = page.locator('.filter-bar__form').first()
  await expect(form.locator('input[type=hidden][name=carry]')).toHaveValue('1')
  await expect(form.locator('input[type=hidden][name=size]')).toHaveValue('25')
  // 상태 필터 버튼
  const status = await hrefs(page, '.status-filter a')
  expect(status.length).toBeGreaterThan(0)
  for (const h of status) expect(paramsOf(h).get('carry'), h).toBe('1')
  // 필터 폼을 제출해도(검색) 조건이 남는다
  await form.locator('input[type=search]').fill('e2e-r400')
  await form.locator('input[type=search]').press('Enter')
  await page.waitForURL((u) => u.searchParams.get('q') === 'e2e-r400')
  expect(new URL(page.url()).searchParams.get('carry')).toBe('1')
  expect(new URL(page.url()).searchParams.get('size')).toBe('25')
  // "필터 해제" — 반출 중만 해제하고 검색 · 건수는 유지(0건일 때 빈 목록 안내의 "필터 해제" 는 모든 조건을 해제하는 기존 링크)
  const clear = page.locator('.work-condition').getByRole('link', { name: '필터 해제' })
  await expect(clear).toHaveCount(1)
  const cleared = paramsOf((await clear.getAttribute('href'))!)
  expect(cleared.get('carry')).toBeNull()
  expect(cleared.get('q')).toBe('e2e-r400')
  expect(cleared.get('size')).toBe('25')
})

test('자산 목록 — 공개 후보는 "표시" 칸에 선택된 값으로 보인다', async ({ page }) => {
  await page.goto('/ko/assets?mark=candidate')
  // "표시" 칸은 공개 자산 기능이 켜졌을 때만 있다 — 꺼진 서버에서는 공개 후보 조건도 만들 수 없다
  test.skip(await page.locator('.assets__mark').count() === 0, '공개 자산 기능이 꺼진 서버')
  await expect(page.locator('select[name=mark]')).toHaveValue('candidate')
  await expect(page.locator('.work-condition')).toHaveCount(0)
})

test('변경 이력 — 작업 조건이 대상 종류 버튼 · 기간 폼에서 유지된다', async ({ page }) => {
  await page.goto('/ko/settings/changes?entity=person&work=LEFT')
  const buttons = await hrefs(page, '.status-filter a')
  expect(buttons.length).toBeGreaterThan(0)
  for (const h of buttons) expect(paramsOf(h).get('work'), h).toBe('LEFT')
  await expect(page.locator('.filter-bar__form input[type=hidden][name=work]').first()).toHaveValue('LEFT')
})

test('임직원 목록 — 페이지당 건수가 필터 폼에서 유지된다', async ({ page }) => {
  await page.goto('/ko/people?size=25')
  await expect(page.locator('.filter-bar__form input[type=hidden][name=size]').first()).toHaveValue('25')
})

test('소프트웨어 목록 — 관리 책임자 조건에 "필터 해제" 가 있고 그 조건만 해제한다', async ({ page }) => {
  // 없는 사람이어도 조건은 걸린다(결과 0건) — 링크만 본다
  await page.goto('/ko/software?managerId=00000000-0000-4000-8000-000000000400&type=SAAS')
  const clear = page.locator('.work-condition').getByRole('link', { name: '필터 해제' })
  await expect(clear).toHaveCount(1)
  const p = paramsOf((await clear.getAttribute('href'))!)
  expect(p.get('managerId')).toBeNull()
  expect(p.get('type')).toBe('SAAS')
})

test('상세의 [목록으로] · [← 계정 목록] 이 같은 탭에서 마지막으로 본 목록으로 가고, 로그아웃하면 삭제된다', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000', storageState: STATE_FILE, extraHTTPHeaders: { 'x-real-ip': '198.51.100.191' } })
  const page = await ctx.newPage()
  try {
    // 자산이 하나는 있어야 상세를 연다 — CI 의 파일 순서(나눠 실행)에 따라 앞에서 만든 자산이 없을 수 있다
    const made = await page.request.post('/api/lifecycle/assets', {
      headers: { origin: 'http://localhost:3000' },
      data: { name: 'E2E 목록 유지 자산', classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
    })
    expect(made.status()).toBe(201)
    // 본 적이 없으면 기본 목록
    await page.goto('/ko/assets')
    const first = page.locator('.assets__table tbody a').first()
    await expect(first).toBeVisible()
    const detail = (await first.getAttribute('href'))!
    await page.evaluate(() => sessionStorage.clear())
    await page.goto(detail)
    await expect(page.locator('.asset-page__crumb a')).toHaveAttribute('href', '/ko/assets')

    const list = '/ko/assets?status=IN_USE&status=STOCK&size=25'
    await page.goto(list)
    await page.goto(detail)
    const back = page.locator('.asset-page__crumb a')
    await expect(back).toHaveAttribute('href', list)
    await back.click()
    await page.waitForURL((u) => u.pathname + u.search === list)

    // 계정 권한 화면
    const accounts = '/ko/admin/users?q=example&size=25'
    await page.goto(accounts)
    const user = page.locator('a[href*="/ko/admin/users?user="]').first()
    await expect(user).toBeVisible()
    await page.goto((await user.getAttribute('href'))!)
    await expect(page.locator('.admin__back a')).toHaveAttribute('href', accounts)

    // 다른 경로의 값은 쓰지 않는다
    for (const bad of ['https://evil.example.com/ko/assets?page=2', '//evil.example.com/ko/assets', '/ko/assets/../people?size=25', '/ko/assets-x?page=2']) {
      await page.evaluate((v) => sessionStorage.setItem('k-itam.list.assets', v), bad)
      await page.goto(detail)
      await expect(page.locator('.asset-page__crumb a'), bad).toHaveAttribute('href', '/ko/assets')
    }

    // 로그아웃 — 저장한 목록 주소를 모두 삭제한다
    await page.goto(list)
    await page.locator('.top__me').click()
    await page.getByRole('button', { name: '로그아웃' }).click()
    await page.waitForURL((u) => u.pathname === '/ko/login')
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('k-itam.list.')))).toEqual([])
  } finally {
    await ctx.close()
  }
  // 로그아웃으로 공용 세션이 끝났으므로 다시 로그인해 저장한다(다른 IP — 로그인 횟수 제한)
  const again = await browser.newContext({ baseURL: 'http://localhost:3000', extraHTTPHeaders: { 'x-real-ip': '198.51.100.192' } })
  try {
    const p = await again.newPage()
    await loginEither(p)
    await again.storageState({ path: STATE_FILE })
  } finally {
    await again.close()
  }
})
