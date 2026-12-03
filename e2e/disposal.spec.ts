import { expect, test } from '@playwright/test'
import { backdateRetain } from './helpers'

/**
 * 묶음 F(03-flows 18 · 03-decisions 5-3 (가)) — 파기를 **화면으로** 본다.
 * 보유기간이 지난 퇴사자에게만 "파기" 가 나오고, 한 번 더 확인한 뒤 이름 · 이메일이 가려진다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 사람만 본다. 실제 개인정보를 쓰지 않는다.
 */
test('보유기간이 지난 퇴사자를 파기하면 이름 · 이메일이 가려지고 되돌릴 수 없다', async ({ page }) => {
  const tag = `${Date.now()}`.slice(-7)
  const name = `파기 시험 ${tag}`
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-dispose-${tag}@k-itam.local`, name, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  const p = (await res.json()) as { id: string; version: number }
  // 퇴사 처리한 뒤 보유기간이 지난 것으로 날을 당긴다 — 퇴사 처리는 내일보다 이른 파기 예정일을 받지 않는다(13-172 ②, R-79)
  expect((await page.request.patch(`/api/directory/people/${p.id}`, {
    data: { version: p.version, status: 'LEFT' },
  })).status()).toBe(204)
  await backdateRetain(p.id)
  // 보유기간이 남은 퇴사자에게는 "파기" 가 없다
  const keep = await page.request.post('/api/directory/people', {
    data: { email: `e2e-keep-${tag}@k-itam.local`, name: `보유 중 ${tag}`, orgId: null, jobRoleId: null },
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
  // 파기한 사람은 되돌리지 못한다(R-23)
  await expect(masked.getByRole('button', { name: '퇴사 되돌리기' })).toHaveCount(0)

  // 변경 이력에는 이름이 없다
  await page.goto('/ko/settings/changes')
  // 작업명은 "폐기", 고유한 말 "파기" 는 내용 맨 앞(03-decisions 13-100)
  const log = page.locator('.changes__table tbody tr').filter({ has: page.locator('.changes__work', { hasText: /^폐기$/ }) })
    .filter({ has: page.locator('.changes__what', { hasText: /^파기$/ }) }).filter({ hasText: p.id.slice(0, 8) })
  await expect(log).toHaveCount(1)
  await expect(log).not.toContainText(name)
})

/**
 * R-23(03-decisions "확정 (2026-11-19, 셋째)") — 파기 전의 퇴사자는 사유를 적고 재직으로 되돌린다.
 * 파기한 사람에게 "퇴사 되돌리기" 가 없는 것은 위 시험이 본다.
 */
test('파기 전의 퇴사자는 사유를 적어야 재직으로 되돌릴 수 있고, 변경 이력에 남는다', async ({ page }) => {
  const tag = `${Date.now()}`.slice(-7)
  const name = `되돌리기 시험 ${tag}`
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-revert-${tag}@k-itam.local`, name, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  const p = (await res.json()) as { id: string; version: number }
  expect((await page.request.patch(`/api/directory/people/${p.id}`, {
    data: { version: p.version, status: 'LEFT', retainUntil: '2999-01-01' },
  })).status()).toBe(204)

  await page.goto('/ko/people?status=LEFT')
  const row = page.locator('tr').filter({ hasText: name })
  await expect(row).toContainText('퇴사')
  await row.getByRole('button', { name: '퇴사 되돌리기' }).click()
  // 로그인 막음도 풀린다는 것을 알린다
  await expect(page.locator('.people__notice')).toContainText('로그인 계정 막음도 풀립니다')
  // 사유를 적기 전에는 누를 수 없다
  const confirm = row.getByRole('button', { name: '되돌리기 확정' })
  await expect(confirm).toBeDisabled()
  await row.getByRole('textbox', { name: `${name} 되돌리는 사유` }).fill(`E2E 시험 — 퇴사를 잘못 눌렀다 ${tag}`)
  await confirm.click()

  // 퇴사 목록에서 빠지고, 재직 목록에 파기 예정일 없이 나온다
  await expect(page.locator('tr').filter({ hasText: name })).toHaveCount(0)
  await page.goto('/ko/people?status=ACTIVE')
  const back = page.locator('tr').filter({ hasText: name })
  await expect(back).toContainText('재직')
  await expect(back).not.toContainText('파기 예정일')

  // 변경 이력에 "퇴사 되돌리기" 가 남는다
  await page.goto('/ko/settings/changes')
  // 작업명은 "수정", 고유한 말 "상태 변경" 은 내용 맨 앞(03-decisions 13-100)
  const log = page.locator('.changes__table tbody tr').filter({ has: page.locator('.changes__work', { hasText: /^수정$/ }) })
    .filter({ has: page.locator('.changes__what', { hasText: /^상태 변경$/ }) }).filter({ hasText: name })
  await expect(log.first()).toContainText('퇴사 되돌리기')
})
