import { expect, test, type Page } from '@playwright/test'
import { overflowsX, pickPerson, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-256 — 핵심 자산 복구 계획 · 복구 테스트 기록 · 재해 복구 테스트 줄(03-flows 40 · 26, 13-302).
 * - 가용성 3 자산 상세 "복구 계획" 구획(줄 다섯) · 머리 태그 "복구 계획 없음" · 구획 ⋯ 의 두 창
 * - 목표 밖 테스트는 개선 사항 필수 · 걸린 시간만 주황 · 기록 둘 이상이면 "기록 n건"
 * - 자산 목록 "복구 계획" 선택 칸 · 정기 점검 연 1회 "재해 복구 테스트" 줄 · 즉시 내보내기 대상 줄
 * 기능 "핵심 자산 복구 계획" 은 저장 api 로 켜고 끝에서 다시 끈다. 이 테스트가 만든 직무 · 사람 · 자산만 본다(목록은 검색어를 함께 건다).
 * 메일은 example.com, 이름은 지어낸 값.
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'recovery-plan', on, reason: '테스트 — 핵심 자산 복구 계획' } })
  expect(r.status()).toBe(200)
}

async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('관리자 — 복구 계획 구획 · 창 둘 · 목록 선택 칸 · 점검 줄 · 내보내기 줄 (R-256)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)

  // 가용성 3 직무의 사람에게 할당하면 자산이 그 점수를 물려받는다 — 핵심 자산
  const role = `결제 운영 ${tag}`
  expect((await page.request.post('/api/directory/job-roles', { data: { name: role, cia: { c: 2, i: 2, a: 3 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id
  const person = await page.request.post('/api/directory/people', {
    data: { email: `e2e-r256-${tag.toLowerCase()}@example.com`, name: `한서진 ${tag}`, orgId: null, jobRoleId },
  })
  expect(person.status()).toBe(201)
  const personId = ((await person.json()) as { id: string }).id
  const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  const made = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `결제 서버 ${tag}` } })
  expect(made.status()).toBe(201)
  const assetId = ((await made.json()) as { id: string }).id
  expect((await page.request.post(`/api/lifecycle/assets/${assetId}/action`, { data: { action: 'ASSIGN', holderId: personId } })).ok()).toBe(true)
  const detail = `/ko/assets/${assetId}`

  // 기능이 꺼져 있으면 구획도 api 도 없다
  await feature(page, false)
  await page.goto(detail)
  await expect(page.locator('#asset-recovery-title')).toHaveCount(0)
  expect((await page.request.put(`/api/lifecycle/assets/${assetId}/recovery`, { data: { version: null, rto: 'H4' } })).status()).toBe(404)

  await feature(page, true)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(detail)
  const section = page.locator('section.asset-recovery')
  await expect(section.locator('h2')).toHaveText('복구 계획')
  await expect(section.locator('.tag--caution')).toHaveText('복구 계획 없음')
  await expect(section.locator('dt')).toHaveText(['복구 목표', '대체 수단', '복구 담당', '절차 문서', '최근 테스트'])
  // 관리 책임자가 없으면 복구 담당도 비어 있다
  await expect(section.locator('dd').nth(2)).toHaveText('—')
  await expect(section.locator('.asset-recovery__none')).toHaveText('없음')
  await shot(page, 'r256-detail-empty-light-1280')

  // ⋯ "복구 계획 수정" — 테스트 기록 메뉴는 계획이 있을 때만
  await section.getByRole('button', { name: '복구 계획 더 보기' }).click()
  await expect(section.locator('.pop--more a')).toHaveText(['복구 계획 수정'])
  await section.locator('.pop--more a', { hasText: '복구 계획 수정' }).click()
  const plan = page.getByRole('dialog', { name: '복구 계획 수정' })
  await expect(plan).toBeVisible()
  await plan.getByLabel('복구 목표 시간').selectOption('H4')
  await plan.getByLabel('데이터 손실 허용').selectOption('D1')
  await plan.getByLabel('대체 수단').fill('예비 서버로 수동 전환')
  // 담당자 칸은 검색형(13-362 · R-280) — 비어 있으면 기본값 "관리 책임자" 를 흐린 글로 보인다
  const owner = plan.locator('button[id$="-owner"]')
  await expect(owner).toHaveText('관리 책임자')
  await pickPerson(plan, owner, `한서진 ${tag}`, personId)
  await expect(owner).toHaveText(`한서진 ${tag}`)
  await shot(page, 'r256-plan-dialog-light-1280')
  await plan.getByRole('button', { name: '저장' }).click()
  await expect(plan).toBeHidden()
  await expect(section.locator('dd').first()).toHaveText('4시간 · 데이터 1일')
  await expect(section.locator('.tag--caution')).toHaveCount(0)
  await expect(section.locator('dd').nth(2)).toHaveText(`한서진 ${tag}`)

  // 테스트 기록 — 목표(4시간) 밖이면 개선 사항 필수, 걸린 시간만 주황
  await page.goto(`${detail}?recovery=test`)
  const test1 = page.getByRole('dialog', { name: '복구 테스트 기록' })
  await expect(test1).toBeVisible()
  await test1.getByLabel('걸린 시간 시간').fill('5')
  await test1.getByLabel('걸린 시간 분').selectOption('10')
  await expect(test1.getByRole('button', { name: '기록' })).toBeDisabled()
  await expect(test1.getByLabel('개선 사항')).toHaveAttribute('required', '')
  await test1.getByLabel('개선 사항').fill('전환 절차 순서 보완')
  await shot(page, 'r256-test-dialog-light-1280')
  await test1.getByRole('button', { name: '기록' }).click()
  await expect(test1).toBeHidden()
  const last = section.locator('dd').nth(4)
  await expect(last.locator('.asset-recovery__warn')).toHaveText('5시간 10분')
  await expect(last.locator('.asset-recovery__warn')).toHaveAttribute('title', '목표 밖')

  // 둘째 기록 — 같은 날 목표 안. 기록 2건 → 표 창
  const r2 = await page.request.post(`/api/lifecycle/assets/${assetId}/recovery/tests`, {
    data: { testedOn: await page.evaluate(() => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)), hours: 3, minutes: 0 },
  })
  expect(r2.status()).toBe(204)
  // 목표 밖인데 개선 사항이 없으면 서버도 막는다
  expect((await page.request.post(`/api/lifecycle/assets/${assetId}/recovery/tests`, {
    data: { testedOn: '2026-01-01', hours: 9, minutes: 0 },
  })).status()).toBe(400)
  await page.goto(detail)
  await expect(last.getByRole('button', { name: '기록 2건' })).toBeVisible()
  await shot(page, 'r256-detail-light-1280')
  await view(page, detail, 'dark', 1280)
  await shot(page, 'r256-detail-dark-1280')
  await view(page, detail, 'light', 390)
  expect(await overflowsX(page), '자산 상세 390px 가로 넘침').toBe(false)
  await shot(page, 'r256-detail-light-390')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(detail)
  await last.getByRole('button', { name: '기록 2건' }).click()
  const records = page.getByRole('dialog', { name: '복구 테스트 기록' })
  await expect(records.locator('tbody tr')).toHaveCount(2)
  await expect(records.locator('tbody tr td:nth-child(3)')).toHaveText(['목표 안', '목표 밖'])
  await shot(page, 'r256-records-light-1280')
  await records.getByRole('button', { name: '닫기' }).click()

  // 자산 목록 — 선택 칸 · 결과 문장
  await page.goto(`/ko/assets?recovery=core&q=${encodeURIComponent(tag)}`)
  await expect(page.locator('#recovery')).toHaveValue('core')
  await expect(page.locator('#recovery option')).toHaveText(['전체', '핵심 자산', '복구 계획 없음', '테스트 기록 없음', '테스트 1년 지남'])
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.goto(`/ko/assets?recovery=untested&q=${encodeURIComponent(tag)}`)
  await expect(page.locator('tbody tr')).toHaveCount(0)
  await page.goto(`/ko/assets?recovery=core&q=${encodeURIComponent(tag)}`)
  await shot(page, 'r256-assets-light-1280')

  // 정기 점검 연 1회 줄 · 링크
  await page.goto('/ko/settings/checks')
  const row = page.locator('tr[data-task="DR_TEST"]')
  await expect(row.locator('th')).toHaveText('재해 복구 테스트')
  await expect(row.getByRole('link', { name: '자산 목록 →' })).toHaveAttribute('href', /recovery=core/)

  // 즉시 내보내기 대상 줄
  await page.goto('/ko/exports')
  await expect(page.getByText('핵심 자산 복구 계획', { exact: true })).toBeVisible()

  expect(errors).toEqual([])
})
