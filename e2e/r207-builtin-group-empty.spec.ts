import { expect, test } from '@playwright/test'

/**
 * R-207 — 마이그레이션이 만든 "자산 담당자" 권한 그룹(기본 제공)이 권한 그룹 탭에 보인다. **빈 테스트 DB(마이그레이션 · 시드만)에서만
 * 돈다** — `E2E_EMPTY_DB=1` 일 때. 공용 테스트 DB 는 DB 테스트(test:db)과 함께 쓰여 그 그룹이 지워져 있을 수 있다(예전 admin.spec 의 단언).
 */
test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')

test('권한 그룹 탭 — 마이그레이션이 만든 "자산 담당자" 그룹이 기본 제공으로 하나 있다', async ({ page }) => {
  await page.goto('/ko/admin/groups')
  const row = page.locator('.admin__person').filter({ hasText: '자산 담당자' })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('기본 제공')
})
