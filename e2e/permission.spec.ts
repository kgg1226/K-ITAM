import { expect, test } from '@playwright/test'

/**
 * 비용 권한이 없는 사람에게 **404 가 나가야 한다**. 4-D 리뷰 전까지 다섯 화면이
 * 500 을 냈다 — api 는 404 를 내는데 화면만 새는 구멍이었다(07-permissions).
 *
 * 역할을 바꾸는 것은 DB 작업이라 여기서 하지 않는다. 대신 **열 수 없는 화면이
 * 사이드바에 올라오지 않는지**와, 없는 id 가 404 인지를 본다.
 */
test('없는 id 와 uuid 가 아닌 id 는 404 다 — 500 이 아니다', async ({ page }) => {
  for (const path of [
    '/ko/contracts/nope',
    '/ko/contracts/nope/edit',
    '/ko/software/nope',
    '/ko/contracts/00000000-0000-4000-8000-000000000000',
    '/ko/software/00000000-0000-4000-8000-000000000000',
  ]) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBe(404)
  }
})

test('사이드바의 모든 메뉴가 열린다 — 막다른 길이 없다', async ({ page }) => {
  await page.goto('/ko')
  const hrefs = await page.locator('aside nav a').evaluateAll((as) =>
    as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''),
  )
  expect(hrefs.length).toBeGreaterThan(5)
  for (const href of hrefs) {
    const res = await page.goto(href)
    expect(res?.status(), href).toBe(200)
  }
})
