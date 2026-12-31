import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-382(03-decisions 13-425, 기준 그림 mockup/cost-period-1231/) — 월별 비용의 기간 칸.
 * 시작 월만 종료 월보다 뒤로 선택하면 오류 화면이 아니라 메뉴 · 탭 · 필터 줄이 그대로 있고 날짜 칸 아래에 이유를 표시한다.
 * 카드 · 막대 · 표는 그리지 않고, 주기 버튼은 제자리에 있다. 이어서 종료 월을 선택하면 바로 막대가 보인다. 390px 도 같다.
 */
const MSG = '종료 월이 시작 월보다 앞섭니다.'

/** 한국 달 'YYYY-MM' 에서 n달 뒤 */
function kstMonth(n: number): string {
  const d = new Date(Date.now() + 9 * 3_600_000)
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}
const shown = (p: string) => p.replace('-', '/')

async function pickMonth(page: Page, label: string, period: string, param: string) {
  const box = page.getByLabel(label, { exact: true })
  await box.fill(shown(period))
  await box.press('Enter')
  await expect.poll(() => new URL(page.url()).searchParams.get(param)).toBe(period)
}

for (const width of [1280, 390]) {
  test(`월별 비용 — 시작 월만 종료 월보다 뒤로 선택하면 이유를 표시하고, 종료 월을 선택하면 막대가 보인다(${width}px)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/costs')
    await expect(page.locator('.costs__block').first()).toBeVisible()
    // 390px 에서는 기간 칸이 "필터" 로 접혀 있다 — 펼친다
    const fold = page.locator('.filter-fold__toggle')
    if (await fold.isVisible()) await fold.click()
    const before = await page.locator('.filter-bar > .status-filter').boundingBox()

    // 기본 종료 월은 6달 뒤 — 시작 월만 그보다 뒤(7달 뒤)로
    await pickMonth(page, '시작 월', kstMonth(7), 'from')
    const alert = page.getByRole('alert').filter({ hasText: MSG })
    await expect(alert).toHaveText(MSG)
    // 메뉴 · 탭 · 제목은 그대로, 카드 · 막대 · 표는 없다
    await expect(page.getByRole('navigation').first()).toBeVisible()
    await expect(page.getByRole('heading', { name: '월별 비용', level: 1 })).toBeVisible()
    await expect(page.locator('.costs__block')).toHaveCount(0)
    await expect(page.locator('.cost-figs')).toHaveCount(0)
    // 종료 칸이 이유를 가리킨다
    const to = page.getByLabel('종료 월', { exact: true })
    await expect(to).toHaveAttribute('aria-invalid', 'true')
    await expect(to).toHaveAttribute('aria-describedby', 'period-err')
    // 주기 버튼은 제자리(오류 줄이 칸 묶음 높이에 들어가지 않는다)
    if (width === 1280) {
      const after = await page.locator('.filter-bar > .status-filter').boundingBox()
      const head = await page.getByRole('heading', { name: '월별 비용', level: 1 }).boundingBox()
      // 카드가 빠져 줄 전체가 위로 오므로 제목과의 거리로 비교하지 않고, 같은 줄의 시작 칸과의 세로 차이로 본다
      const fromBox = await page.getByLabel('시작 월', { exact: true }).boundingBox()
      expect(before && after && head && fromBox).toBeTruthy()
      expect(Math.round(after!.y - fromBox!.y)).toBe(18)
      // 오류 줄은 시작 칸의 왼쪽 끝에 맞춘다
      const errBox = await alert.boundingBox()
      expect(Math.round(errBox!.x)).toBe(Math.round(fromBox!.x))
    }
    expect(await overflowsX(page)).toBe(false)

    // 이어서 종료 월을 더 뒤로 — 바로 조회
    await pickMonth(page, '종료 월', kstMonth(12), 'to')
    await expect(page.getByRole('heading', { name: '월별', exact: true, level: 2 })).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: MSG })).toHaveCount(0)
    expect(errors.filter((e) => !e.includes('favicon'))).toEqual([])
  })
}

test('월별 비용 — 1,200개월을 넘는 기간은 조회하지 않고 이유를 표시한다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const res = await page.goto('/ko/costs?from=2026-01&to=2999-12')
  expect(res?.status()).toBe(200)
  await expect(page.getByRole('alert').filter({ hasText: '기간은' })).toHaveText('기간은 100년 이하로 입력하십시오.')
  await expect(page.locator('.costs__block')).toHaveCount(0)
})
