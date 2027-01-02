import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-224 — 정기 점검 "운영 권한 목록 확인"(연 1회, 최고 관리자, 03-decisions 13-274 · ISMS-P 2.2.5).
 * 연 1회 구획의 마지막 줄(구성도 현행화 다음) → 업무 이름 title 에 확인 대상 넷(AWS · GitHub · 서버 접속 · 최고 관리자) —
 * 줄 글자에는 늘어놓지 않는다(design-system v3.9) → 줄 끝 링크 "권한 내보내기 →" 는 권한 검토 줄과 같은 곳(기록 › 권한 변경 기록 "실제 권한 내보내기").
 * 업무 · 기간 기록은 한 번뿐이라 완료 기록은 **빈 테스트 DB 에서만**(`E2E_EMPTY_DB=1`), 줄 · title · 링크는 공용 DB 에서도 돈다.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const empty = process.env.E2E_EMPTY_DB === '1'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const row = (page: Page) => page.locator('tr.checks__row[data-task="OPS_ACCESS_REVIEW"]')

test('운영 권한 목록 확인 — 연 1회 줄 · 확인 대상 title · 실제 권한 내보내기 링크 · 완료 기록 (R-224)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)

  // ① 연 1회 구획 — 구성도 현행화 다음 줄, 대상 기간은 연도 꼴
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/checks')
  const name = row(page).locator('.checks__task')
  await expect(name).toHaveText('운영 권한 목록 확인')
  await expect(page.locator('tr.checks__row[data-task="NETWORK_MAP_REVIEW"] + tr.checks__row')).toHaveAttribute('data-task', 'OPS_ACCESS_REVIEW')
  await expect(row(page).locator('.checks__period')).toHaveText(/^\d{4}$/)

  // ② 확인 대상 넷은 title 로만 — 줄 글자에는 없다
  await expect(name).toHaveAttribute('title', '확인 대상 · AWS · GitHub · 서버 접속 · 최고 관리자')
  await expect(row(page)).not.toContainText('AWS')

  // ③ 줄 끝 링크 — 권한 검토 줄과 같은 대상
  const link = row(page).getByRole('link', { name: '권한 내보내기 →' })
  await expect(link).toHaveAttribute('href', '/ko/exports?target=users')
  await expect(page.locator('tr.checks__row[data-task="PERMISSION_REVIEW"]').getByRole('link')).toHaveAttribute('href', '/ko/exports?target=users')

  if (empty) {
    await expect(row(page).locator('.checks__state')).toContainText(/기한 지남|미완료/)
    await shot(page, 'r224-checks-open-light-1280')
    await page.setViewportSize({ width: 390, height: 900 })
    await page.reload()
    expect(await overflowsX(page)).toBe(false)
    await expect(name).toBeVisible()
    await shot(page, 'r224-checks-open-light-390')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.reload()
  }

  // ④ 링크 — 내보내기 화면을 "K-ITAM 사용자 · 권한" 하나만 선택한 상태로 연다(13-390 ③ · 리뷰 R-329)
  await link.click()
  await page.waitForURL(/\/ko\/exports\?target=users$/)
  await expect(page.locator('.exports__new').getByRole('checkbox', { name: 'K-ITAM 사용자 · 권한', exact: true })).toBeChecked()

  // ⑤ 완료 기록 — 앞 해(기한 지남)와 올해를 차례로 남기면 완료 줄, 앱 밖 셋은 메모로
  if (empty) {
    await page.goto('/ko/settings/checks')
    for (let i = 0; i < 2; i++) {
      const period = (await row(page).locator('.checks__period').textContent())!.trim()
      await row(page).getByRole('button', { name: '완료 기록' }).click()
      const dlg = page.getByRole('dialog', { name: `운영 권한 목록 확인 · ${period} 완료 기록` })
      await expect(dlg).toBeVisible()
      if (i === 1) await dlg.getByRole('textbox').fill('AWS · GitHub · 서버 접속 목록 확인(예시)')
      await dlg.getByRole('button', { name: '저장' }).click()
      await expect(dlg).toBeHidden()
      if (i === 0) await expect(row(page).locator('.checks__period')).not.toHaveText(period)
    }
    await expect(row(page).locator('.checks__state')).toContainText(/^완료 · \d{4}\/\d{2}\/\d{2} · .+/)
    await expect(row(page).getByRole('button')).toHaveCount(0)
    await shot(page, 'r224-checks-done-light-1280')
    await page.setViewportSize({ width: 390, height: 900 })
    await page.reload()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'r224-checks-done-light-390')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/settings/changes')
    await expect(page.getByText(/운영 권한 목록 확인 · \d{4}/).first()).toBeVisible()
  }

  expect(errors).toEqual([])
})
