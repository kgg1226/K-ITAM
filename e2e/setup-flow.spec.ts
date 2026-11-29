import { expect, test } from '@playwright/test'
import { ensureAdminPerson, ensurePeople } from './helpers'

/**
 * **화면만으로 끝까지 등록할 수 있는지.** 목록·상세만 만들고 등록 경로를 빠뜨리면
 * api 가 다 있어 모든 검사가 초록인데 시드 없이는 아무것도 만들 수 없다(07-pitfalls 38).
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 보므로 몇 번을 돌려도 같다.
 */
test('소프트웨어 → 플랜 → 계정 할당 → 공용계정 → 일괄 해제', async ({ page }) => {
  await ensurePeople(page, 3)
  // 공용 계정은 만든 사람이 임시 책임자다 — 시험 계정을 임직원과 이어 둔다(R-30)
  const me = await ensureAdminPerson(page)
  const tag = String(Date.now()).slice(-6)
  const sw = `E2E 흐름 ${tag}`

  // ── 소프트웨어 등록 ──
  await page.goto('/ko/software')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  await page.fill('#sw-name', sw)
  await page.click('.inline-form button:has-text("저장")')
  const card = page.locator('.software__table tbody tr').filter({ hasText: sw })
  await expect(card).toHaveCount(1)

  // ── 플랜 둘: 상한 있는 것과 없는 것 ──
  await card.locator('.software__name a').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()

  // 플랜 묶음은 개요 탭에 있다 — 처음 열면 계정 탭(03-decisions 13-34)
  await page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: '개요' }).click()
  await page.waitForURL(/\?tab=overview$/)
  await page.click('.costs__block:has-text("플랜") button:has-text("추가")')
  await page.fill('#plan-name', '상한 3석')
  await page.fill('#plan-seats', '3')
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator('.plans__row')).toHaveCount(1)

  await page.click('.costs__block:has-text("플랜") button:has-text("추가")')
  await page.fill('#plan-name', '상한 없음')
  // 좌석을 비운다 — null 은 0 과 뜻이 다르다(03-flows 10)
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator('.plans__row')).toHaveCount(2)
  await expect(page.locator('.plans__seat')).toContainText(['무제한'])

  // ── 계정 할당: 여러 명을 한 번에(계정 탭) ──
  await page.goto(detail)
  await page.click('button:has-text("계정 할당")')
  const people = page.locator('.assign fieldset input[type=checkbox]')
  const n = Math.min(3, await people.count())
  // 건너뛰지 않는다 — 전제는 위에서 만들었다. 비어 있으면 그것이 결함이다.
  expect(n, '할당할 임직원이 화면에 없다').toBeGreaterThan(0)
  for (let i = 0; i < n; i++) await people.nth(i).check()
  await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: '상한 3석' })
  await page.click('.assign button:has-text("계정 할당")')
  await expect(page.locator('.assign .field-done')).toContainText(`${n}명`)

  // 좌석 집계에 바로 반영된다 — 개요 탭의 플랜 묶음, 계정 탭의 플랜 묶음 머리 둘 다
  await page.goto(`${detail}?tab=overview`)
  const capped = page.locator('.plans__row').filter({ has: page.locator('.seat__bar') })
  await expect(capped.locator('.plans__seat .num')).toContainText(`${n} / 3`)
  await page.goto(detail)
  await expect(page.locator('tr.accounts__group').filter({ hasText: '상한 3석' })).toContainText(`${n} / 3석`)

  // ── 공용계정: 책임자와 명단이 둘 다 있어야 저장된다 ──
  await page.goto('/ko/accounts/shared')
  await page.click('button:has-text("공용계정 등록")')
  await page.locator('#shared-sw').selectOption({ label: sw })
  await page.click('.assign button:has-text("저장")')
  await expect(page.locator('.assign .field-error')).toContainText('책임자')

  // 책임자는 지정할 수 있는 사람(로그인 계정이 이어진 재직자)에서 고른다 — 본인을 고르면 곧바로 맡는다
  await page.locator('#shared-responsible').selectOption({ label: me })
  await page.click('.assign button:has-text("저장")')
  await expect(page.locator('.assign .field-error')).toContainText('접근 가능자')

  await page.fill('#shared-login', `shared-${tag}`)
  const access = page.locator('.assign fieldset input[type=checkbox]')
  await access.nth(0).check()
  await page.click('.assign button:has-text("저장")')
  await expect(page.locator('.shared-card').filter({ hasText: `shared-${tag}` })).toHaveCount(1)

  // ── 일괄 해제: DELETE 가 version 을 받으므로 본문 없이 보내면 400 이다 ──
  // 여러 명 해제는 소프트웨어 상세의 계정 표에서 한다 — 계정 관리 표는 "회수 필요" 줄만 고른다(03-decisions 13-47)
  await page.goto(detail)
  const rows = page.locator('table.accounts tbody tr').filter({ has: page.locator('td:first-child input[type=checkbox]') })
  const count = await rows.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < Math.min(2, count); i++) {
    await rows.nth(i).locator('td:first-child input[type=checkbox]').check()
  }
  await page.getByRole('region', { name: '고른 항목 일괄 처리' }).getByRole('button', { name: /^선택한 \d+개 해제$/ }).click()
  await expect(page.locator('.field-done')).toContainText('해제')
})
