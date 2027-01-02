import { test, expect, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'
import { seedOsChoices } from './os-choices'

/**
 * "하드웨어 상위 OS 지원" → "설치 가능한 최신 OS"(03-decisions 13-447 · 리뷰 R-417, screens/eol "설치 가능한 최신 OS").
 * 구획 제목 · 입력 칸 · 표의 열 · 해석 오류 · 변경 이력의 대상과 칸이 같은 이름이고, 두 화면이 390px 에서 가로로 밀리지 않는다.
 */
const pushed = (page: Page) => page.evaluate(() => {
  window.scrollTo(9999, window.scrollY)
  const x = window.scrollX
  window.scrollTo(0, window.scrollY)
  return x
})

for (const width of [1280, 390]) {
  test(`${width}px — 보안 지원 종료와 변경 이력이 "설치 가능한 최신 OS" 로 표시된다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const model = `E2E-R417-${uniqueTag(6)}`
    const unseed = await seedOsChoices()
    try {
    await page.goto('/ko/eol')
    const hw = page.locator('.eol__hw')
    await expect(hw.getByRole('heading', { level: 2, name: '모델별 설치 가능한 최신 OS' })).toBeVisible()
    await expect(hw.getByRole('heading', { level: 2, name: '모델별 설치 가능한 최신 OS' })).toHaveAttribute('title', '이 모델에 설치할 수 있는 가장 최신 OS입니다. 새 OS가 발표되어도 자동으로 변경되지 않습니다.')

    await hw.locator('button:has-text("등록")').click()
    await expect(page.locator('label[for=hw-os]')).toHaveText('설치 가능한 최신 OS')
    await page.fill('#hw-model', model)
    // 직접 입력한 값을 해석할 수 없음(13-450 · 리뷰 R-420 에서 문장 대체) — 버전 칸에 공백만
    await page.selectOption('#hw-os', '__free')
    // 포커스가 이름 칸으로 이동한 뒤에 입력한다 — 먼저 입력하면 버전 칸의 공백이 이름 칸에 들어가 저장 요청이 나가지 않는다
    const osName = page.getByRole('textbox', { name: 'OS 이름' })
    await expect(osName).toBeFocused()
    await osName.fill('windows')
    await page.fill('#hw-os-release', ' ')
    await page.click('.inline-form button:has-text("저장")')
    await expect(hw.locator('.field-error')).toHaveText('설치 가능한 최신 OS와 버전을 각각 입력하십시오. 예: Windows, 11 24H2')
    await page.selectOption('#hw-os', 'windows')
    await page.selectOption('#hw-os-release', '11-24h2')
    await page.click('.inline-form button:has-text("저장")')
    const row = hw.locator('.hw tbody tr').filter({ hasText: model })
    await expect(row).toHaveCount(1)
    await expect(hw.locator('.hw thead th').nth(1)).toHaveText('설치 가능한 최신 OS')
    // 값은 한 줄(screens/eol 표 "입력 칸 · 표의 열")
    const lines = await row.locator('.hw__maxos').evaluate((el) => {
      const r = document.createRange(); r.selectNodeContents(el)
      return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size
    })
    expect(lines).toBe(1)
    expect(await pushed(page)).toBe(0)

    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
    await page.goto(`/ko/settings/changes?entity=hw_support&from=${today}&to=${today}`)
    const log = page.locator('.changes__table tbody tr').filter({ hasText: model })
    await expect(log.first()).toContainText('모델별 설치 가능한 최신 OS')
    await expect(log.first()).toContainText('설치 가능한 최신 OS')
    await expect(page.locator('.changes__table')).not.toContainText(/기기 지원 종료|최대 OS/)
    expect(await pushed(page)).toBe(0)

    // 되돌린다
    await page.goto('/ko/eol')
    await page.locator('.eol__hw .hw tbody tr').filter({ hasText: model }).locator('button:has-text("삭제")').click()
    await expect(page.locator('.eol__hw .hw tbody tr').filter({ hasText: model })).toHaveCount(0)
    } finally { await unseed() }
  })
}
