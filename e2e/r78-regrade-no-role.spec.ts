import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-78(QA 순회 2026-12-03 넷째 #1, 03-decisions 13-172 ①) — 직무 없는 사람이 든 자산은 직무 변경의 "남은 건" 이 아니다.
 *
 * 직무 없는 사람에게 자산을 배정하면 자산은 `INHERITED` · 물려준 직무 없음으로 남는다. 그 사람의 상세에
 * "n건이 아직 바뀌지 않았습니다" 줄이 뜨면 안 된다 — 누르면 자산이 직접 지정(`MANUAL`)으로 바뀌어 뒤에 직무를 주어도
 * 등급이 따라가지 않는다. 직무를 주면 그 자산이 새 직무의 등급을 받는 것까지 본다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

test('직무 없는 사람의 상세에 "아직 바뀌지 않았습니다" 줄이 없고, 직무를 주면 자산이 새 등급을 받는다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-7)
  const person = await post<{ id: string; name: string }>(page, '/api/directory/people', {
    email: `e2e-r78-${tag}@example.com`, name: `E2E 직무 없음 ${tag}`, orgId: null, jobRoleId: null,
  })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 직무 없음 노트북 ${tag}`, classId: null, ...blank })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: person.id })
  const held = (await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json()) as { assetNo: string; ciaSource: string }
  expect(held.ciaSource).toBe('INHERITED')

  // ── 남은 건 0 — api 와 화면 ──
  const pending = (await (await page.request.get(`/api/directory/people?pending=${person.id}`)).json()) as { affected: number }
  expect(pending.affected).toBe(0)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/people/${person.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(person.name)
  // 그 사람이 든 자산은 상세에 보인다 — 줄이 없는 것이 빈 화면 때문이 아니다
  await expect(page.getByText(held.assetNo).first()).toBeVisible()
  await expect(page.getByText('건이 아직 바뀌지 않았습니다.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '남은 건 이어 갱신' })).toHaveCount(0)
  await page.screenshot({ path: 'test-results/r78-person-no-role-1280-light.png', fullPage: true })

  // ── 직무를 주면 그 자산도 새 직무의 등급을 받는다 ──
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; cia: { c: number; i: number; a: number } }[]
  const role = roles[0]!
  const list = (await (await page.request.get('/api/directory/people')).json()) as { id: string; version: number }[]
  const version = list.find((p) => p.id === person.id)!.version
  const res = await page.request.patch(`/api/directory/people/${person.id}`, { data: { version, jobRoleId: role.id } })
  expect(res.status()).toBeLessThan(300)
  const after = (await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json()) as { cia: { c: number; i: number; a: number }; ciaSource: string }
  expect(after.ciaSource).toBe('INHERITED')
  expect(after.cia).toEqual(role.cia)

  expect(errors).toEqual([])
})
