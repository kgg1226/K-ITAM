import { expect, test } from '@playwright/test'

/**
 * 묶음 F(03-flows 18 · 03-decisions 5-3 (가)) — 파기를 **화면으로** 본다.
 * 보유기간이 지난 퇴사자에게만 "파기" 가 나오고, 한 번 더 확인한 뒤 이름 · 이메일이 가려진다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 사람만 본다. 실제 개인정보를 쓰지 않는다.
 */
test('보유기간이 지난 퇴사자를 파기하면 이름 · 이메일이 가려지고 되돌릴 수 없다', async ({ page }) => {
  const tag = `${Date.now()}`.slice(-7)
  const name = `파기 시험 ${tag}`
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-dispose-${tag}@asset-ledger.local`, name, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  const p = (await res.json()) as { id: string; version: number }
  // 보유기간이 이미 지난 날로 퇴사 처리한다
  expect((await page.request.patch(`/api/directory/people/${p.id}`, {
    data: { version: p.version, status: 'LEFT', retainUntil: '2020-01-01' },
  })).status()).toBe(204)
  // 보유기간이 남은 퇴사자에게는 "파기" 가 없다
  const keep = await page.request.post('/api/directory/people', {
    data: { email: `e2e-keep-${tag}@asset-ledger.local`, name: `보유 중 ${tag}`, orgId: null, jobRoleId: null },
  })
  const k = (await keep.json()) as { id: string; version: number }
  await page.request.patch(`/api/directory/people/${k.id}`, { data: { version: k.version, status: 'LEFT', retainUntil: '2999-01-01' } })

  await page.goto('/ko/people?status=LEFT')
  await expect(page.locator('tr').filter({ hasText: `보유 중 ${tag}` }).getByRole('button', { name: '파기' })).toHaveCount(0)

  const row = page.locator('tr').filter({ hasText: name })
  await row.getByRole('button', { name: '파기' }).click()
  // 되돌릴 수 없다는 것을 한 번 더 알린다
  await expect(row).toContainText('되돌릴 수 없습니다')
  await row.getByRole('button', { name: '파기 확정' }).click()

  // 이름 · 이메일이 가려진 줄
  const masked = page.locator('tr').filter({ hasText: `disposed-${p.id}@disposed.invalid` })
  await expect(masked).toContainText('파기됨')
  await expect(page.locator('tr').filter({ hasText: name })).toHaveCount(0)
  await expect(masked.getByRole('button', { name: '파기' })).toHaveCount(0)

  // 변경 이력에는 이름이 없다
  await page.goto('/ko/settings/changes')
  const log = page.locator('.changes__table tbody tr').filter({ hasText: 'PERSON_DISPOSE' }).filter({ hasText: p.id.slice(0, 8) })
  await expect(log).toHaveCount(1)
  await expect(log).not.toContainText(name)
})
