import { expect, test, type Locator, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-411(03-decisions 13-443 · design-system "버튼" — 주 버튼은 정렬한 쪽의 끝) — 왼쪽 정렬한 묶음은 [저장] [취소] 순서다.
 * 설치 위치의 추가 · 수정, 직무의 기본 라이선스, 의견 상세의 반려 사유 · 상태 직접 지정 다섯 묶음에서 [저장] 이 [취소] 왼쪽에 있고,
 * Tab 순서도 같다(HTML 순서). 이름은 지어낸 값이다.
 */
test.describe.configure({ mode: 'serial' })

const tag = uniqueTag(6)
const ids = { role: '', feedback: '' }

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  const origin = { origin: 'http://localhost:3000' }
  expect((await page.request.post('/api/directory/job-roles', { headers: origin, data: { name: `E2E 버튼 순서 ${tag}`, cia: { c: 1, i: 1, a: 1 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  ids.role = roles.find((r) => r.name === `E2E 버튼 순서 ${tag}`)!.id
  const fb = await page.request.post('/api/feedback', {
    headers: origin,
    data: { kind: 'BUG', title: `E2E 버튼 순서 ${tag}`, happened: '버튼 순서가 다릅니다.', expected: '저장이 먼저입니다.', screenPath: '/ko/assets' },
  })
  expect(fb.status()).toBe(201)
  ids.feedback = ((await fb.json()) as { id: string }).id
  await page.close()
})

/** [저장] 이 [취소] 의 왼쪽에 있고, Tab 으로 [저장] 다음이 [취소] 다 */
async function saveFirst(page: Page, scope: Locator, save: string) {
  const s = scope.getByRole('button', { name: save, exact: true })
  const c = scope.getByRole('button', { name: '취소', exact: true }).or(scope.getByRole('link', { name: '취소', exact: true }))
  const [a, b] = [await s.boundingBox(), await c.boundingBox()]
  expect(a && b && a.x < b.x, `[${save}] 버튼이 [취소] 왼쪽에 있어야 합니다`).toBe(true)
  await s.focus()
  await page.keyboard.press('Tab')
  await expect(c).toBeFocused()
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1280, height: 900 }) })

test('설치 위치 추가 · 수정 — [저장] [취소]', async ({ page }) => {
  const errors = watchErrors(page)
  const name = `예시 전산실 ${tag}`
  await page.goto('/ko/settings/locations?new=1')
  const add = page.getByRole('form', { name: '위치 추가' })
  await saveFirst(page, add, '저장')
  await add.getByLabel('이름').fill(name)
  await add.getByRole('button', { name: '저장' }).click()
  const row = page.locator(`tr[data-location="${name}"]`)
  await expect(row).toBeVisible()
  await row.getByRole('link', { name: '수정' }).click()
  await saveFirst(page, page.getByRole('form', { name: `${name} 수정` }), '저장')
  expect(errors).toEqual([])
})

test('직무 기본 라이선스 — [저장] [취소]', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto(`/ko/settings/job-roles?role=${ids.role}`)
  await page.getByRole('button', { name: '기본 라이선스 추가' }).click()
  await saveFirst(page, page.locator('.job-defaults__edit .inline-form'), '저장')
  expect(errors).toEqual([])
})

test('의견 상세 반려 사유 · 상태 직접 지정 — [저장] [취소]', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto(`/ko/feedback?id=${ids.feedback}`)
  await page.locator('.fb-detail').getByRole('button', { name: '반려', exact: true }).click()
  const reject = page.locator('.fb-detail__reject .fb-detail__row')
  await saveFirst(page, reject, (await reject.locator('button[type=submit]').innerText()).trim())
  await page.getByRole('button', { name: '상태 메뉴' }).click()
  await page.getByRole('menuitem', { name: '상태 직접 지정' }).or(page.getByRole('button', { name: '상태 직접 지정' })).first().click()
  await saveFirst(page, page.locator('.fb-detail__manual .fb-detail__row'), '저장')
  expect(errors).toEqual([])
})
