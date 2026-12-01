import { expect, test } from '@playwright/test'

/**
 * 작업명 꼬리표(03-decisions 13-70 · 13-100 · 13-101, 리뷰 R-44)를 **화면으로** 본다.
 * 변경 이력의 작업 칸은 열 가지 가운데 하나이고 묶음 색 꼬리표다. 이벤트의 고유한 말(보관 …)은 "내용" 맨 앞에 붙는다.
 * 자산 상세 "이력" 도 같은 꼬리표다. 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */
test('변경 이력 — 범례 다섯 · 생성 초록 · 수정 파랑 · 삭제 빨강, 보관은 작업명 "수정" 에 내용 맨 앞 "보관"', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  const code = Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  // 분류 하나를 만들고 · 고치고 · 지운다
  const made = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 꼬리표 ${tag}`, code } })
  expect(made.status()).toBe(201)
  const cls = (await made.json()) as { id: string; version: number }
  expect((await page.request.patch(`/api/classification/classes/${cls.id}`, { data: { version: cls.version, name: `E2E 꼬리표 바꿈 ${tag}` } })).status()).toBe(200)
  expect((await page.request.delete(`/api/classification/classes/${cls.id}`)).status()).toBe(204)
  // 계약 하나를 보관한다 — 작업명은 수정, 고유한 말은 보관
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 꼬리표 SW ${tag}`, vendor: null, type: 'SAAS', note: null } })
  const swId = ((await sw.json()) as { id: string }).id
  const c = await page.request.post('/api/cost/contracts', {
    data: {
      name: `E2E 꼬리표 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [swId],
    },
  })
  expect(c.status()).toBe(201)
  const contractId = ((await c.json()) as { id: string }).id
  const row = (await (await page.request.get(`/api/cost/contracts/${contractId}`)).json()) as { version: number }
  expect((await page.request.post(`/api/cost/contracts/${contractId}/state`, { data: { version: row.version, action: 'ARCHIVE', archived: true } })).status()).toBeLessThan(300)

  await page.goto('/ko/settings/changes')
  // 범례 — 묶음 다섯, 같은 꼬리표
  await expect(page.getByRole('list', { name: '작업 색 범례' }).locator('.tag--work')).toHaveText([
    '생성', '수정', '할당 · 회수 · 이동', '삭제 · 폐기 · 해제', '시스템 · 로그인',
  ])
  const rows = page.locator('.changes__table > tbody > tr')
  const classRows = rows.filter({ hasText: `분류 · E2E 꼬리표` }).filter({ hasText: tag })
  await expect(classRows.locator('.tag--work-make', { hasText: /^생성$/ })).toHaveCount(1)
  await expect(classRows.locator('.tag--work-change', { hasText: /^수정$/ })).toHaveCount(1)
  await expect(classRows.locator('.tag--work-remove', { hasText: /^삭제$/ })).toHaveCount(1)
  // 보관 — 작업 칸에는 열 가지 가운데 "수정", 무엇을 했는지는 내용 맨 앞
  const archived = rows.filter({ hasText: `E2E 꼬리표 계약 ${tag}` }).filter({ has: page.locator('.changes__what', { hasText: '보관' }) })
  await expect(archived).toHaveCount(1)
  await expect(archived.locator('.changes__work')).toHaveText('수정')
  await expect(archived.locator('.changes__summary')).toHaveText('보관 · 보관 여부 아니오 → 예')
  // 속성 정의를 하나 만들면 "키 … · 타입 텍스트" — 영문 값을 보이지 않는다(R-44 "열쇠 test · 종류 text")
  const parent = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 꼬리표 속성 ${tag}`, code: `${code}X` } })
  expect(parent.status()).toBe(201)
  const attr = await page.request.post('/api/classification/attr-defs', {
    data: { classId: ((await parent.json()) as { id: string }).id, key: `tag_${tag}`, label: `E2E 꼬리표 속성 ${tag}`, type: 'text', required: false, options: null },
  })
  expect(attr.status()).toBe(201)
  await page.reload()
  await expect(rows.filter({ hasText: `tag_${tag}` }).locator('.changes__summary')).toHaveText(`키 tag_${tag} · 타입 텍스트`)
  // 열 가지 밖의 말은 작업 칸에 없다
  await expect(rows.locator('.changes__work', { hasText: /^(편집|보관|해지|요청)$/ })).toHaveCount(0)
})

test('자산 상세 이력 — 같은 꼬리표(등록 → 생성, 할당 보라), 고유한 말은 꼬리표 뒤', async ({ page }) => {
  const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  const made = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 이력 꼬리표 ${Date.now()}`, classId: null, attrs: {}, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  // 할당 — 사람 하나에게. 할당 · 회수 · 이동 묶음(보라)
  const t = String(Date.now()).slice(-6)
  const person = await page.request.post('/api/directory/people', {
    data: { email: `e2e-work-tag-${t}@example.com`, name: `E2E 꼬리표 사람 ${t}`, orgId: null, jobRoleId: null },
  })
  expect(person.status()).toBe(201)
  const holderId = ((await person.json()) as { id: string }).id
  expect((await page.request.post(`/api/lifecycle/assets/${id}/action`, { data: { action: 'ASSIGN', holderId } })).status()).toBe(204)
  await page.goto(`/ko/assets/${id}`)
  // 이력은 최근 것이 위 — 할당 다음 생성
  const items = page.locator('.asset-history li')
  await expect(items.nth(0).locator('.tag--work-move')).toHaveText('할당')
  await expect(items.nth(1).locator('.tag--work-make')).toHaveText('생성')
  // 출처는 코드(ui)가 아니라 화면의 말(06-glossary "문자열 칸의 값")
  await expect(items.nth(0).locator('.asset-history__source')).toHaveText(/^화면/)
})
