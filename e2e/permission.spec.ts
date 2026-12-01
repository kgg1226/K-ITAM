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
    // 자산은 uuid 를 거르지 않아 Prisma 까지 내려갔다(리뷰 01 R-7).
    '/ko/assets/nope',
    '/ko/assets/nope/edit',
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

/**
 * **메뉴에서 빼면서 탭이 유일한 진입점이 된 화면이 있다** — 지원 종료·공용 계정·계약.
 * 사이드바만 돌면 그 셋이 검사에서 빠지므로 탭도 함께 돈다(rulebook 04-ui).
 */
test('모든 탭이 열리고 돌아올 길이 있다', async ({ page }) => {
  // 조직 · 분류 · 기록은 묶음 메뉴의 첫 탭(리뷰 R-50) — 임직원 · 조직도 · 직무 및 보안 등급 · 속성 정의 · 로그인 이력 · 내보내기도 탭으로만 들어간다
  const roots = ['/ko/assets', '/ko/accounts', '/ko/costs', '/ko/people', '/ko/settings/classification', '/ko/settings/changes']
  for (const root of roots) {
    await page.goto(root)
    const tabs = await page.locator('.tabs a').evaluateAll((as) =>
      as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''),
    )
    // 묶음마다 둘 이상이어야 탭이 그려진다. 하나뿐이면 묶을 이유가 없다.
    expect(tabs.length, `${root} 의 탭`).toBeGreaterThan(1)
    // 상위 화면 자신이 탭에 있어야 돌아올 길이 있다.
    expect(tabs, `${root} 에서 돌아올 길`).toContain(root)
    for (const href of tabs) {
      const res = await page.goto(href)
      expect(res?.status(), href).toBe(200)
      // 들어간 화면에도 같은 묶음의 탭이 그려진다.
      await expect(page.locator('.tabs a').first()).toBeVisible()
    }
  }
})
