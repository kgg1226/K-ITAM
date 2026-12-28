import { randomInt } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { overflowsX, pickChip, watchErrors } from './helpers'

/**
 * 리뷰 R-174 — 권한 그룹 편집의 소속 인원 칸이 390px 에서 카드 · 화면 밖으로 나가지 않는다. 칸은 폼 안 여러 사람 칸(13-365 · 13-367 ②)이라
 * 긴 이름(60자)은 후보 줄에서 줄바꿈되고, 고르면 칩이 입력 칸 위에 생긴다.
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
    const add = page.locator('.admin__line .pick--many')
    await expect(add).toBeVisible()
    await add.locator('input.pick__search').fill(LONG.slice(0, 20))
    await expect(add.getByRole('option').filter({ hasText: LONG }).first()).toBeVisible()
    const { sel, card } = await add.evaluate((e) => ({
      sel: Math.max(e.getBoundingClientRect().right, e.querySelector('.pick__pop')?.getBoundingClientRect().right ?? 0),
      card: e.closest('section.card')!.getBoundingClientRect().right,
    }))
    expect(sel, theme).toBeLessThanOrEqual(card)
    expect(await overflowsX(page), theme).toBe(false)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), theme).toBeLessThanOrEqual(390)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r174-group-member-${theme}-390.png`, fullPage: true })
  }

  // 1280px — 고르면 칩이 생긴다(추가 동작 그대로)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/admin/groups')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const many = page.locator('.admin__line .pick--many')
  await pickChip(many, LONG.slice(0, 20))
  await expect(many.locator('.pick__chip', { hasText: LONG })).toBeVisible()
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r174-group-member-light-1280.png`, fullPage: true })
  expect(errors).toEqual([])
})
