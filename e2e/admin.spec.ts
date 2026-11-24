import { expect, test } from '@playwright/test'
import { ensurePeople } from './helpers'

/**
 * 최고 관리자 설정 — 권한 그룹 · 사용자별 권한 · 권한 부여 · 권한 변경 기록 · 실제 권한 내보내기(단계 U-3, 03-flows 22).
 * **최고 관리자 지정은 여기서 하지 않는다** — 사람의 최고 관리자가 생기면 시드 계정(이 시험이 쓰는 계정)의 로그인이
 * 막힌다(03-decisions 8-2). 그 길은 DB 시험(tests/app/permissions.db.test.ts)이 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */

test('프로필 메뉴의 최고 관리자 설정 — 탭 셋이 열리고, 마이그레이션이 만든 "자산 담당자" 그룹이 있다', async ({ page }) => {
  await page.goto('/ko')
  await page.click('.top__me')
  await page.click('.pop--me a:has-text("최고 관리자 설정")')
  await page.waitForURL(/\/ko\/admin\/users/)
  await expect(page.locator('h1')).toHaveText('최고 관리자 설정')
  const tabs = page.locator('.tabs a')
  await expect(tabs).toHaveText(['사용자별 권한', '권한 그룹', '권한 변경 기록'])

  await page.click('.tabs a:has-text("권한 그룹")')
  await page.waitForURL(/\/ko\/admin\/groups/)
  await expect(page.locator('.admin__person').filter({ hasText: '자산 담당자' })).toHaveCount(1)
  await expect(page.locator('.admin__person').filter({ hasText: '자산 담당자' })).toContainText('기본 제공')
})

test('권한 그룹을 만들고, 권한 부여로 계정을 만들어 그 그룹에 넣으면 실제 권한과 기록이 남는다', async ({ page }) => {
  await ensurePeople(page, 3)
  const tag = String(Date.now()).slice(-6)
  const group = `E2E 감사 대응 ${tag}`

  // ── 그룹 만들기: 변경 이력 조회 · 내보내기 조회만, 삭제가 없는 항목은 줄이 그어져 고를 수 없다 ──
  await page.goto('/ko/admin/groups?group=new')
  await page.fill('.admin__pair input >> nth=0', group)
  const row = (name: string) => page.locator('.admin__table tr').filter({ has: page.locator(`th:text-is("${name}")`) })
  await row('변경 이력').locator('button:has-text("조회")').click()
  await expect(row('변경 이력').locator('button:has-text("삭제")')).toBeDisabled()
  await expect(row('변경 이력')).toHaveClass(/admin__dirty/)
  await row('내보내기').locator('button:has-text("조회")').click()
  await page.fill('.admin__save input[placeholder^="예:"]', '감사 대응 조회 전용 그룹 신설')
  await page.click('.admin__save button:has-text("저장")')
  await page.waitForURL(/\/ko\/admin\/groups\?group=[0-9a-f-]{36}$/)
  await expect(page.locator('.admin__person.on')).toContainText(group)
  await expect(page.locator('.admin__person.on')).toContainText('조회 전용')

  // ── 권한 부여: 계정이 없는 임직원이면 임시 비밀번호가 한 번 보인다(이미 있으면 잇기만 한다) ──
  await page.goto('/ko/admin/users')
  await page.click('button:has-text("권한 부여")')
  const pick = page.locator('.admin__grant select')
  const value = await pick.locator('option', { hasText: 'e2e-person-1@asset-ledger.local' }).getAttribute('value')
  await pick.selectOption(value!)
  await page.click('.admin__grant button:has-text("계정 확인 · 만들기")')
  await expect(page.locator('.admin__temp')).toBeVisible()
  await page.click('.admin__temp button:has-text("닫기")')
  await page.waitForURL(/\/ko\/admin\/users\?user=/)
  await expect(page.locator('.admin__name')).toContainText('점검 대상 1')

  // ── 그 사람을 그룹에 넣고 사유와 함께 저장 ──
  await page.locator('.admin__who select.admin__add').selectOption({ label: group })
  await expect(page.locator('.admin__chip').filter({ hasText: group })).toHaveCount(1)
  await expect(row('변경 이력').locator('button[aria-pressed=true]')).toHaveText('조회')
  await expect(row('변경 이력').locator('.tag').filter({ hasText: group })).toHaveCount(1)
  await page.fill('.admin__save input', '감사 준비 — 변경 이력 열람')
  await page.click('.admin__save button:has-text("저장")')
  await expect(page.locator('.field-done')).toHaveText('저장했습니다. 다음 요청부터 적용됩니다.')
  await page.reload()
  await expect(page.locator('.admin__person.on')).toContainText(group)

  // ── 권한 변경 기록과 실제 권한 내보내기 ──
  await page.goto('/ko/admin/log')
  const log = page.locator('.admin__table--log tbody tr')
  await expect(log.filter({ hasText: '감사 준비 — 변경 이력 열람' }).first()).toContainText('그룹 소속')
  await expect(log.filter({ hasText: '감사 대응 조회 전용 그룹 신설' }).first()).toContainText('그룹 구성')
  const res = await page.request.get('/api/admin/permissions/export')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-disposition']).toContain('attachment')
  const csv = await res.text()
  expect(csv).toContain('e2e-person-1@asset-ledger.local')
  expect(csv).toContain(`그룹: ${group}`)
})
