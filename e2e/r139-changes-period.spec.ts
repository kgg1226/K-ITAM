import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-139 — 변경 이력의 기간 날짜 칸 아래에 "이번 달 · 지난달 · 올해 · 전체 기간" 버튼(03-decisions 13-232).
 * 앞의 셋은 내보내기와 같은 계산으로 두 날짜 칸을 채우고, "전체 기간" 은 비운다. 선택 상태는 `aria-pressed` —
 * 날짜 칸을 직접 고치면 풀린다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r139/).
 */

/** 한국 날짜 기준 버튼 값 — 화면과 같은 규칙(core/domain/day `quickPeriod`)을 시험 안에서 따로 센다 */
function expected(now = new Date()) {
  const today = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1]
  const mm = String(pm).padStart(2, '0')
  const last = String(new Date(Date.UTC(py, pm, 0)).getUTCDate()).padStart(2, '0')
  return {
    thisMonth: { from: `${today.slice(0, 8)}01`, to: today },
    lastMonth: { from: `${py}-${mm}-01`, to: `${py}-${mm}-${last}` },
    thisYear: { from: `${today.slice(0, 4)}-01-01`, to: today },
  }
}

const slash = (d: string) => d.replaceAll('-', '/')
const group = (page: Page) => page.getByRole('group', { name: '기간 빠르게 고르기' })
const btn = (page: Page, name: string) => group(page).getByRole('button', { name, exact: true })

async function pressedNames(page: Page): Promise<string[]> {
  return group(page).locator('button[aria-pressed="true"]').allTextContents()
}

test('변경 이력 — 기간 버튼 넷이 날짜 칸을 채우고 선택 상태를 보인다(R-139)', async ({ page }) => {
  const errors = watchErrors(page)
  const want = expected()
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/changes')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

  // 순서 · 처음 열 때는 "전체 기간" 이 선택
  await expect(group(page).getByRole('button')).toHaveText(['이번 달', '지난달', '올해', '전체 기간'])
  expect(await pressedNames(page)).toEqual(['전체 기간'])
  if (process.env.SHOT_DIR) await page.locator('.filter-bar').screenshot({ path: `${process.env.SHOT_DIR}/r139-changes-period-all-light-1280.png` })

  // 이번 달 — 주소 · 날짜 칸 · 선택 상태
  await btn(page, '이번 달').click()
  await expect(page).toHaveURL(new RegExp(`from=${want.thisMonth.from}&to=${want.thisMonth.to}`))
  await expect(page.getByLabel('시작일', { exact: true })).toHaveValue(slash(want.thisMonth.from))
  await expect(page.getByLabel('종료일', { exact: true })).toHaveValue(slash(want.thisMonth.to))
  await expect(btn(page, '이번 달')).toHaveAttribute('aria-pressed', 'true')
  await expect(btn(page, '전체 기간')).toHaveAttribute('aria-pressed', 'false')
  if (process.env.SHOT_DIR) await page.locator('.filter-bar').screenshot({ path: `${process.env.SHOT_DIR}/r139-changes-period-thismonth-light-1280.png` })

  // 지난달 · 올해
  await btn(page, '지난달').click()
  await expect(page).toHaveURL(new RegExp(`from=${want.lastMonth.from}&to=${want.lastMonth.to}`))
  await expect(page.getByLabel('종료일', { exact: true })).toHaveValue(slash(want.lastMonth.to))
  expect(await pressedNames(page)).toEqual(['지난달'])
  await btn(page, '올해').click()
  await expect(page).toHaveURL(new RegExp(`from=${want.thisYear.from}&to=${want.thisYear.to}`))
  await expect(btn(page, '올해')).toHaveAttribute('aria-pressed', 'true')

  // 목록이 그 기간으로 거른다 — 보이는 줄의 날짜가 모두 올해 안
  const days = await page.locator('.changes__table tbody td.changes__num').allTextContents()
  for (const d of days) expect(d.slice(0, 10) >= slash(want.thisYear.from)).toBe(true)

  // 날짜 칸을 직접 고치면 어느 버튼과도 같지 않아 선택이 풀린다
  await page.locator('.date-field:has(#from) .date-field__native').fill('2020-01-02', { force: true })
  await expect(page).toHaveURL(/from=2020-01-02/)
  await expect(group(page).locator('button[aria-pressed="true"]')).toHaveCount(0)

  // 전체 기간 — 두 날짜가 주소와 칸에서 빠진다
  await btn(page, '전체 기간').click()
  await expect(page).not.toHaveURL(/from=|to=/)
  await expect(page.getByLabel('시작일', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('종료일', { exact: true })).toHaveValue('')
  expect(await pressedNames(page)).toEqual(['전체 기간'])
  expect(errors).toEqual([])
})

test('변경 이력 — 기간 버튼은 대상 종류 거르기를 그대로 든다(R-139)', async ({ page }) => {
  const errors = watchErrors(page)
  const want = expected()
  await page.goto('/ko/settings/changes?entity=person')
  await btn(page, '지난달').click()
  await expect(page).toHaveURL(new RegExp(`entity=person.*from=${want.lastMonth.from}&to=${want.lastMonth.to}`))
  // "이 조건으로 내보내기" 도 같은 기간을 든다
  const exp = page.getByRole('link', { name: '이 조건으로 내보내기' })
  if (await exp.count()) await expect(exp).toHaveAttribute('href', new RegExp(`start=${want.lastMonth.from}&end=${want.lastMonth.to}`))
  expect(errors).toEqual([])
})

test('변경 이력 — 390px 에서도 기간 버튼이 날짜 칸 아래에 보인다(R-139)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/changes?from=2026-01-01')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  // 고른 날짜가 있으면 필터 접기가 펼쳐진다
  await expect(btn(page, '이번 달')).toBeVisible()
  const fromBox = await page.getByLabel('시작일', { exact: true }).boundingBox()
  const btnBox = await btn(page, '이번 달').boundingBox()
  expect(btnBox!.y).toBeGreaterThan(fromBox!.y)
  if (process.env.SHOT_DIR) await page.locator('.filter-bar').screenshot({ path: `${process.env.SHOT_DIR}/r139-changes-period-light-390.png` })
  expect(errors).toEqual([])
})
