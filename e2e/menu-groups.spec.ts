import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 묶음 메뉴(03-decisions 13-73, 리뷰 R-50) — 사이드바 아홉 줄(13-253 네트워크 구성도), 소프트웨어 · 조직 · 분류 · 기록은 사이드바 한 줄 + 탭 줄.
 * **탭은 기존 화면 주소로 가는 링크다** — 탭을 오가도 주소가 지금(R-50 전)과 같은지 화면으로 본다.
 * 테스트 계정은 최고 관리자라 탭이 다 보인다(권한마다 줄어드는 모습은 `tests/arch/menu-groups.test.ts` 가 본다).
 */

const GROUPS = [
  { menu: '소프트웨어', tabs: [['소프트웨어', '/ko/software'], ['소프트웨어 계정', '/ko/accounts'], ['공용 계정', '/ko/accounts/shared']] },
  { menu: '조직', tabs: [['임직원', '/ko/people'], ['조직도', '/ko/settings/org'], ['직무 및 보안 등급', '/ko/settings/job-roles']] },
  { menu: '분류', tabs: [['분류', '/ko/settings/classification'], ['속성 정의', '/ko/settings/attributes'], ['설치 위치', '/ko/settings/locations']] },
  { menu: '기록', tabs: [['변경 이력', '/ko/settings/changes'], ['로그인 이력', '/ko/settings/login-log'], ['개인정보 접속기록', '/ko/settings/pi-access'], ['접속 위치', '/ko/settings/access-location'], ['내보내기', '/ko/exports'], ['정기 점검', '/ko/settings/checks']] },
] as const

const side = (page: Page) => page.getByRole('navigation', { name: '주 메뉴' })
const tabLine = (page: Page) => page.getByRole('navigation', { name: '화면 묶음' })

test('소프트웨어 · 조직 · 분류 · 기록 — 사이드바 줄을 누르면 첫 탭, 탭을 오가도 주소는 지금 화면 그대로', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko')
  for (const g of GROUPS) {
    await side(page).getByRole('link', { name: g.menu, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${g.tabs[0][1]}$`))
    await expect(tabLine(page).getByRole('link')).toHaveText(g.tabs.map(([name]) => name))
    for (const [name, href] of g.tabs) {
      await tabLine(page).getByRole('link', { name, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`${href}$`))
      // 사이드바는 묶음 줄을, 탭 줄은 지금 탭을, 상단 경로는 "묶음 메뉴 › 탭"(탭 이름이 묶음 이름과 같으면 하나만)
      await expect(side(page).locator('a[aria-current="page"]')).toHaveText(g.menu)
      await expect(tabLine(page).locator('a[aria-current="page"]')).toHaveText(name)
      await expect(page.locator('.top__crumb')).toHaveText(new RegExp(name === g.menu ? `${g.menu}$` : `${g.menu}\\s*›\\s*${name}$`))
      // 화면 제목이 탭 이름으로 시작한다 — "조직" 화면은 "조직도"(06-glossary), 분류는 "분류 관리"
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^${name}`))
    }
  }
  expect(errors).toEqual([])
})

test('상세 화면 — 탭 줄 없이 사이드바는 묶음 줄, 상단 경로는 그 목록의 탭', async ({ page }) => {
  // 빈 DB 를 전제하지 않는다 — 테스트가 쓸 임직원 한 명을 만든다(이름 · 이메일은 테스트용)
  const t = Date.now().toString(36)
  const made = await page.request.post('/api/directory/people', {
    data: { email: `e2e-r50-${t}@example.com`, name: `E2E 묶음 ${t}`, orgId: null, jobRoleId: null },
  })
  expect(made.status()).toBe(201)
  await page.goto('/ko/people')
  await page.getByRole('link', { name: `E2E 묶음 ${t}` }).click()
  await expect(page).toHaveURL(/\/ko\/people\/[0-9a-f-]{36}$/)
  await expect(side(page).locator('a[aria-current="page"]')).toHaveText('조직')
  await expect(page.locator('.top__crumb')).toHaveText(/조직\s*›\s*임직원/)
  await expect(tabLine(page)).toHaveCount(0)
})

test('390px — 위로 접힌 사이드바 아홉 줄과 탭 줄이 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/ko/people', '/ko/settings/attributes', '/ko/settings/changes']) {
    await page.goto(path)
    await expect(side(page).getByRole('link')).toHaveCount(9)
    await expect(tabLine(page)).toBeVisible()
    expect(await overflowsX(page), path).toBe(false)
  }
})
