import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-215 — 분실 신고 화면의 상단 경로 끝은 화면 제목과 같은 "분실 신고" 다(rulebook 04-ui "지금 위치").
 * 앞부분(묶음 머리 · 자산)은 보안 사고 목록과 같고, 사이드바는 자산을 표시한다. 이름은 지어낸 값이다.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */

// 마디 사이의 "›" 는 aria-hidden 꾸밈이라 뗀다
const crumbOf = async (page: Page) =>
  (await page.locator('.top__crumb > span').allInnerTexts()).map((t) => t.replace(/^\s*›\s*/, '').trim())

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null }

test('보안 사고 신고 — 상단 경로 끝이 화면 제목과 같다 (R-215)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/incidents')
  const list = await crumbOf(page)
  expect(list.at(-1)).toBe('보안 사고')

  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `예시 노트북 ${uniqueTag(6)}`, classId: null, eolUntil: null } })
  expect(res.status()).toBeLessThan(300)
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/ko/incidents/report?asset=${id}`)
  const title = await page.getByRole('heading', { level: 1 }).innerText()
  expect(title).toBe('보안 사고 신고')
  const crumb = await crumbOf(page)
  expect(crumb.at(-1)).toBe(title)
  expect(crumb.slice(0, -1)).toEqual(list.slice(0, -1))
  await expect(page.locator('.top__here')).toContainText('보안 사고 신고')
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r215-loss-report-crumb-light-1280.png` })
  expect(errors).toEqual([])
})
