import { expect, test, type Page } from '@playwright/test'
import { watchErrors, uniqueTag } from './helpers'

/**
 * 리뷰 R-394 — 회수한 기기의 수리(docs/flows/lifecycle "회수한 기기의 수리", 03-decisions 13-435, 기준 그림 docs/design/mockup/repair-return-0101/).
 *
 * 회수 접수한 뒤 수리 입고한 기기의 [수리 완료] 선택 칸은 "수리 후 상태" · 값 "초기화 필요" 하나 · `title` "회수한 기기" 이고(비활성화하지 않음),
 * 저장하면 초기화 필요가 된다. 같은 기기가 수리 중이어도 재직자의 퇴사 정리 상자는 "회수할 자산" 이 없고 "퇴사 확정" 이 켜진다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('회수한 기기의 [수리 완료]는 초기화 필요 하나이고, 수리 중이어도 퇴사를 확정할 수 있다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const person = await post<{ id: string; name: string }>(page, '/api/directory/people', {
    email: `e2e-r394-${tag}@example.com`, name: `E2E 수리 대상 ${tag}`, orgId: null, jobRoleId: null,
  })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 수리 노트북 ${tag}`, classId: null, ...blank })
  for (const body of [{ action: 'ASSIGN', holderId: person.id }, { action: 'RETURN' }, { action: 'REPAIR_IN' }]) {
    await post(page, `/api/lifecycle/assets/${asset.id}/action`, body)
  }

  // ── 자산 상세 [수리 완료] ──
  await page.goto(`/ko/assets/${asset.id}`)
  await page.getByRole('button', { name: '수리 완료' }).click()
  const to = page.getByLabel('수리 후 상태')
  await expect(to).toBeEnabled()
  await expect(to).toHaveAttribute('title', '회수한 기기')
  await expect(to.locator('option')).toHaveText(['초기화 필요'])
  await shot(page, 'after-detail')

  // ── 퇴사 정리 상자 — 회수할 자산 없음, 퇴사 확정 켜짐(수리 중인 채로) ──
  await page.goto(`/ko/people/${person.id}?do=leave`)
  const box = page.getByRole('region', { name: '퇴사 정리' })
  await expect(box.getByRole('region', { name: /^회수할 자산/ })).toHaveCount(0)
  const leave = page.getByRole('region', { name: '퇴사 처리' })
  await leave.getByLabel('파기 예정일').fill('2999/01/01')
  const confirm = leave.getByRole('button', { name: '퇴사 확정' })
  await expect(confirm).toBeEnabled()
  await shot(page, 'after-leave')
  await confirm.click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('퇴사')

  // ── 퇴사 뒤 [수리 완료] 저장 → 초기화 필요, 사용자는 초기화 완료까지 남는다 ──
  await page.goto(`/ko/assets/${asset.id}`)
  await page.getByRole('button', { name: '수리 완료' }).click()
  await page.locator('.actions__panel').getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.actions__panel')).toHaveCount(0)
  await expect.poll(async () => {
    const a = (await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json()) as { opStatus: string; repairAfterReturn: boolean }
    return [a.opStatus, a.repairAfterReturn]
  }).toEqual(['WIPE_REQUIRED', false])
  expect(errors).toEqual([])
})
