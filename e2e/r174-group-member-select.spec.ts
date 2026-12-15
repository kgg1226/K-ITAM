import { randomInt } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-174 — 권한 그룹 편집의 "인원 추가" 고르기 칸이 390px 에서 카드 · 화면 밖으로 나가지 않는다.
 * `.admin__line` 값 칸 minmax(0, 1fr) + `.admin__add` max-width 100%. 긴 이름(60자)은 고르기 칸 안에서 잘리고 펼친 목록은 그대로.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r174/).
 */
const LONG = ('예시 긴이름 사용자 ' + '가나다라마바사아자차'.repeat(6)).slice(0, 60)

test('권한 그룹 — 이름 60자 계정이 있어도 390px 에서 인원 추가 칸이 카드 안, 1280px 에서 추가 동작 그대로(R-174)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomInt(1e6)
  const p = await page.request.post('/api/directory/people', { data: { email: `r174-${tag}@example.com`, name: LONG, orgId: null, jobRoleId: null } })
  expect(p.status()).toBe(201)
  const person = await p.json()
  const a = await page.request.post('/api/admin/accounts', { data: { personId: person.id } })
  expect([200, 201]).toContain(a.status())

  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/ko/admin/groups')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const add = page.locator('select.admin__add')
    await expect(add).toBeVisible()
    await expect(add.locator('option', { hasText: LONG })).toHaveCount(1)
    const { sel, card } = await add.evaluate((e) => ({
      sel: e.getBoundingClientRect().right,
      card: e.closest('section.card')!.getBoundingClientRect().right,
    }))
    expect(sel, theme).toBeLessThanOrEqual(card)
    expect(await overflowsX(page), theme).toBe(false)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme).toBeLessThanOrEqual(390)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r174-group-member-${theme}-390.png`, fullPage: true })
  }

  // 1280px — 고르면 칩이 생기고 고르기 칸에서 빠진다(추가 동작 그대로)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/admin/groups')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await page.locator('select.admin__add').selectOption({ label: LONG })
  await expect(page.locator('.admin__chip', { hasText: LONG })).toBeVisible()
  await expect(page.locator('select.admin__add option', { hasText: LONG })).toHaveCount(0)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r174-group-member-light-1280.png`, fullPage: true })
  expect(errors).toEqual([])
})
