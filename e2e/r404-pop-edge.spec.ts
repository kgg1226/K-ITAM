import { expect, test, type Locator, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-404(rulebook 04-ui "폰 너비") — 펼치는 상자는 360px 에서도 화면 안에 보인다. 버튼에 맞춘 위치에서 화면 밖으로 나간 만큼만 안쪽으로
 * 옮겨 좌우 여백 16px 을 지키고, 1280px 에서는 위치를 바꾸지 않는다. 왼쪽으로 나간 상자는 가로 스크롤을 만들지 않으므로(`overflowsX` 로 못 찾음)
 * 상자의 좌표로 확인한다. 대상: 알림 목록(종) · 제목 줄 ⋯ 메뉴 · 여러 개 선택 칸 · 사람 선택 칸. 클라우드 탭 목록 상자는 r294 에서 본다.
 * 지어낸 이름만 쓴다.
 */
const WIDTHS = [360, 390, 768, 1280]
const M = 16

/** 상자의 좌우 끝이 화면 안 16px 이상인지 — 소수점 반올림 오차 0.5px 허용 */
async function inside(page: Page, box: Locator, what: string) {
  const vw = await page.evaluate(() => document.documentElement.clientWidth)
  await expect(box).toBeVisible()
  await expect.poll(async () => {
    const r = (await box.boundingBox())!
    return { left: r.x >= M - 0.5, right: r.x + r.width <= vw - M + 0.5 }
  }, { message: `${what} · ${vw}px` }).toEqual({ left: true, right: true })
}

let swId = ''
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  const res = await page.request.post('/api/account/software', {
    headers: { origin: 'http://localhost:3000' },
    data: { name: `예시 문서함 ${uniqueTag(5)}`, vendor: '예시 공급사', type: 'SAAS', note: null },
  })
  expect(res.status()).toBe(201)
  swId = ((await res.json()) as { id: string }).id
  await page.close()
})

for (const width of WIDTHS) {
  test(`${width}px — 알림 목록 · ⋯ 메뉴가 화면 안에 열린다`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    // 알림 목록 — 모든 화면의 종
    await page.goto('/ko')
    await page.locator('.top__tools .top__icon[aria-haspopup="dialog"]').click()
    const bell = page.locator('.pop--bell')
    await inside(page, bell, '알림 목록')
    if (width === 1280) expect(await bell.evaluate((el) => el.style.translate)).toBe('')
    await page.keyboard.press('Escape')

    // ⋯ 메뉴 — 소프트웨어 상세 · 월별 비용의 제목 줄, 자산 목록 필터 줄의 "0건인 필터 더 보기". 자산 목록의 ⋯ 는 0건인 상태가 있을 때만
    // 생기므로(누적 DB 에서는 모든 상태에 자산이 있을 수 있음) 일치하는 자산이 없는 검색어로 열어 모든 상태를 0건으로 만든다
    const none = `/ko/assets?q=${encodeURIComponent(`없는 자산 ${uniqueTag(6)}`)}`
    // 화면마다 그 ⋯ 를 정확히 가리킨다 — 제목 줄(.page-head__actions) · 상태 필터 줄(.status-filter)
    const heads: [string, string][] = [
      [`/ko/software/${swId}`, 'main .page-head__actions > .more'],
      ['/ko/costs', 'main .page-head__actions > .more'],
      [none, 'main .status-filter > .more'],
    ]
    for (const [path, where] of heads) {
      await page.goto(path)
      const more = page.locator(where)
      await expect(more, `${path} ⋯`).toHaveCount(1)
      await more.locator('> button').click()
      const menu = more.locator('.pop--more')
      await inside(page, menu, `${path} ⋯`)
      if (width === 1280) expect(await menu.evaluate((el) => el.style.translate)).toBe('')
      await page.keyboard.press('Escape')
    }
    expect(await overflowsX(page)).toBe(false)
    expect(errors).toEqual([])
  })

  for (const [path, label] of [['/ko/assets', '자산 목록'], ['/ko/accounts', '소프트웨어 계정']] as const) {
    test(`${width}px — ${label}의 여러 개 선택 칸 · 사람 선택 칸이 화면 안에 열린다`, async ({ page }) => {
      const errors = watchErrors(page)
      await page.setViewportSize({ width, height: 900 })
      await page.goto(path)
      // 720px 아래에서는 필터 칸이 "필터" 버튼 하나로 접힌다 — 먼저 편다
      const fold = page.locator('.filter-fold')
      if (width < 720 && !(await fold.evaluate((el) => (el as HTMLDetailsElement).open))) await fold.locator('.filter-fold__toggle').click()
      const buttons = page.locator('.filter-bar .check-menu__btn')
      const n = await buttons.count()
      expect(n).toBeGreaterThan(1)
      for (let i = 0; i < n; i++) {
        const menu = page.locator('.filter-bar .check-menu').nth(i)
        const btn = buttons.nth(i)
        await btn.scrollIntoViewIfNeeded()
        await btn.click()
        await inside(page, menu.locator('.check-menu__panel'), `${label} 필터 ${i + 1}번째 칸`)
        await page.keyboard.press('Escape')
        await expect(menu.locator('.check-menu__panel')).toBeHidden()
      }
      expect(errors).toEqual([])
    })
  }
}
