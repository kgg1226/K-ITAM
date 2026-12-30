import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-342(03-decisions 13-396 ①, flows/core-common 49 "시작 순서", screens/lifecycle-dashboard "시작 순서") — 새 설치의 대시보드에
 * 시작 순서만 보이고 값이 없는 카드는 숨는다. 버튼 여섯이 각 등록 화면을 열고, "숨기기" 뒤에는 기존 카드가 보이며 일반 설정의 "모두 다시 보기" 로 돌아온다.
 *
 * 등록이 하나도 없는 DB 에서만 볼 수 있으므로 다른 테스트가 자료를 만들기 전에 도는 `empty` 프로젝트가 돌린다(playwright.config.ts).
 * 준비 단계(`auth.setup.ts`)가 e2e 계정의 시작 순서를 숨겨 두므로(기존 대시보드 테스트의 단언 유지) 여기서 다시 켜고, 끝나면 다시 숨긴다.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const setShown = async (page: Page, shown: boolean) => {
  const res = await page.request.post('/api/settings/guides', { data: shown ? { key: 'start-order', dismissed: false } : { key: 'start-order' } })
  expect(res.status()).toBe(204)
}
const card = (page: Page) => page.getByRole('region', { name: '시작 순서' })

test.describe.configure({ mode: 'serial' })
test.afterAll(async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: 'e2e/.auth/state.json', extraHTTPHeaders: { origin: 'http://localhost:3000' } })
  const page = await ctx.newPage()
  await setShown(page, false)
  await ctx.close()
})

test('새 설치 — 시작 순서만 보이고 값이 없는 카드는 없다. 다음 단계 하나만 주 버튼', async ({ page }) => {
  const errors = watchErrors(page)
  await setShown(page, true)
  await page.goto('/ko')
  const box = card(page)
  await expect(box).toBeVisible()
  await expect(box).toContainText(/[0-5] \/ 6 완료/)
  await expect(box.getByRole('listitem')).toHaveCount(6)
  // 값이 없는 카드 · 0건만 있는 오늘 할 일은 그리지 않는다 — 자리(간격)도 남지 않는다
  await expect(page.locator('.dash .info-card')).toHaveCount(0)
  await expect(page.locator('.dash .soon-card')).toHaveCount(0)
  await expect(page.locator('.dash__figures')).toBeHidden()
  await expect(page.locator('.dash__soon')).toBeHidden()
  await expect(box.locator('.btn--primary')).toHaveCount(1)
  // 같은 글의 버튼 둘은 접근성 이름으로 구분한다
  await expect(box.getByRole('link', { name: '임직원 CSV 가져오기' })).toBeVisible()
  await expect(box.getByRole('link', { name: '자산 CSV 가져오기' })).toBeVisible()
  await shot(page, 'start-order-1280')
  expect(errors).toEqual([])
})

test('버튼 여섯이 각 등록 화면을 연다', async ({ page }) => {
  await setShown(page, true)
  const targets: [string | RegExp, RegExp][] = [
    ['분류 추가', /\/ko\/settings\/classification\?new=1$/],
    [/^(조직|직무) 추가$/, /\/ko\/settings\/(org|job-roles)\?new=1$/],
    ['임직원 CSV 가져오기', /\/ko\/import\?kind=people$/],
    ['자산 CSV 가져오기', /\/ko\/import\?kind=asset$/],
    ['소프트웨어 등록', /\/ko\/software\?new=1$/],
    ['계약 등록', /\/ko\/contracts\/new$/],
  ]
  for (const [name, url] of targets) {
    await page.goto('/ko')
    await card(page).getByRole('link', { name, exact: typeof name === 'string' }).click()
    await expect(page).toHaveURL(url)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
})

test('키보드만으로 버튼 여섯과 "업무 안내" · "숨기기" 에 닿는다', async ({ page }) => {
  await setShown(page, true)
  await page.goto('/ko')
  const reached = new Set<string>()
  for (let i = 0; i < 80 && reached.size < 8; i++) {
    await page.keyboard.press('Tab')
    const name = await page.evaluate(() => {
      const el = document.activeElement
      return el?.closest('.start-order') ? (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() : null
    })
    if (name) reached.add(name)
  }
  expect(reached.size).toBe(8)
  expect(reached).toContain('숨기기')
  expect(reached).toContain('업무 안내')
})

test('머리의 "업무 안내" 는 화면을 옮기지 않고 검색 칸의 업무 목록을 연다 (R-343)', async ({ page }) => {
  await setShown(page, true)
  await page.goto('/ko')
  await card(page).getByRole('button', { name: '업무 안내' }).click()
  await expect(page).toHaveURL(/\/ko$/)
  await expect(page.getByRole('combobox', { name: '자산번호 · 이름 · 사람 · 업무' })).toBeFocused()
  await expect(page.locator('#gsearch-pop').getByRole('group', { name: '입사', exact: true })).toBeVisible()
  await shot(page, 'start-order-guide-1280')
})

test('720px 이하는 세로 목록, 390px 에서 가로 넘침이 없다', async ({ page }) => {
  await setShown(page, true)
  await page.setViewportSize({ width: 700, height: 900 })
  await page.goto('/ko')
  const xs = await card(page).getByRole('listitem').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)))
  expect(new Set(xs).size).toBe(1)
  await expect(card(page).locator('.start-order__sub').first()).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko')
  await expect(card(page)).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'start-order-390')
})

test('숨기면 기존 카드가 보이고, 일반 설정의 "모두 다시 보기" 로 돌아온다', async ({ page }) => {
  await setShown(page, true)
  await page.goto('/ko')
  await card(page).getByRole('button', { name: '숨기기' }).click()
  await expect(card(page)).toBeHidden()
  await expect(page.locator('.dash .info-card').first()).toBeVisible()
  await page.reload()
  await expect(card(page)).toBeHidden()

  await page.goto('/ko/settings')
  await expect(page.locator('#guides')).toContainText(/닫아 둔 안내 [1-9]\d*개/)
  await page.getByRole('button', { name: '모두 다시 보기' }).click()
  await expect(page.locator('#guides')).toContainText('닫아 둔 안내 0개')
  await page.goto('/ko')
  await expect(card(page)).toBeVisible()
})
