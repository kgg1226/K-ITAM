import { expect, test, type Page } from '@playwright/test'

/**
 * 속성 정의 수정(리뷰 R-43, 03-decisions 13-60 · 13-69 · 13-95, 기준 그림 U5)과 분류 화면으로의 통합(13-464 · 리뷰 R-431)을 **화면으로** 본다.
 * 분류 화면의 속성 카드 — 줄 끝 "수정" 이 목록 위에 수정 칸을 열고(초점은 제목으로), 키 · 타입 잠금과 필수 막는 문구가 보이고, 선택지 순서를 키보드로 바꾸고,
 * 저장하면 칸이 닫히며 초점이 그 줄의 "수정" 으로 돌아온다. "빈 자산 n대 보기 →" 는 그 자산만 걸러진 자산 목록으로 간다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다.
 */

const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function post(page: Page, url: string, data: unknown) {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBe(201)
  return (await res.json()) as { id: string }
}

test('줄 끝 "수정" 으로 칸을 열고 잠금 · 막는 문구를 보며 고친다 — 빈 자산 보기는 걸러진 자산 목록으로 간다', async ({ page }) => {
  const t = letters()
  const big = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 속성 대 ${t}`, code: `${t}A` })
  const leaf = await post(page, '/api/classification/classes', { parentId: big.id, name: `E2E 속성 소 ${t}`, code: `${t}B` })
  // 대분류에 선택 목록 — 소분류가 물려받는다. 소분류에는 자기 속성 하나(지우기 확인용)
  const usage = await post(page, '/api/classification/attr-defs', {
    classId: big.id, key: 'e2e_usage', label: `용도 ${t}`, type: 'select', required: false, options: ['개발', '디자인', '테스트'],
  })
  await post(page, '/api/classification/attr-defs', { classId: leaf.id, key: 'e2e_memo', label: `메모 ${t}`, type: 'text', required: false, options: null })
  await post(page, '/api/lifecycle/assets', { name: `E2E 속성 자산 1 ${t}`, classId: leaf.id, attrs: { e2e_usage: '개발' }, ...blank })
  const empty = await post(page, '/api/lifecycle/assets', { name: `E2E 속성 자산 2 ${t}`, classId: leaf.id, attrs: {}, ...blank })
  await post(page, '/api/lifecycle/assets', { name: `E2E 속성 자산 3 ${t}`, classId: leaf.id, attrs: { e2e_usage: '디자인' }, ...blank })
  const emptyNo = ((await (await page.request.get(`/api/lifecycle/assets/${empty.id}`)).json()) as { assetNo: string }).assetNo
  const tail = /(\d+)$/.exec(emptyNo)![1]

  await page.goto(`/ko/settings/classification?class=${leaf.id}`)
  // 상위 분류의 줄에는 태그가 있고 키는 라벨의 title 에 있다
  await expect(page.locator('.attr-def__table tbody tr').filter({ hasText: `용도 ${t}` }).locator('.tag')).toHaveText('상위 분류')
  await expect(page.locator('.attr-def__table tbody tr').filter({ hasText: `메모 ${t}` }).locator('.tag')).toHaveCount(0)
  await expect(page.locator('.attr-def__table tbody tr').filter({ hasText: `메모 ${t}` }).locator('td').first()).toHaveAttribute('title', `메모 ${t} · 키 e2e_memo`)
  // 상위 분류의 줄은 ⋯(삭제)이 없고, 이 분류의 줄은 있다 — 빨간 삭제 단추는 줄에 없다
  await expect(page.locator('.attr-def__table .btn--danger')).toHaveCount(0)
  await expect(page.getByRole('button', { name: `용도 ${t} 더 보기` })).toHaveCount(0)
  await expect(page.getByRole('button', { name: `메모 ${t} 더 보기` })).toBeVisible()

  // ── 열기 — 초점이 칸 제목으로 ──
  await page.getByRole('link', { name: `용도 ${t} 수정` }).click()
  await expect(page).toHaveURL(new RegExp(`attr=${usage.id}`))
  const form = page.getByRole('form', { name: /속성 수정/ })
  await expect(form.getByRole('heading', { name: /속성 수정/ })).toBeFocused()
  // 정의된 곳 · 적용 범위(폐기 제외) · 키 잠금 · 타입 잠금(값이 있는 자산 2대)
  await expect(form.locator('.attr-edit__where')).toContainText(`정의된 곳 E2E 속성 대 ${t} · E2E 속성 대 ${t} 및 하위 분류(E2E 속성 소 ${t})에 적용 · 3대`)
  await expect(form.getByLabel('키', { exact: true })).toHaveJSProperty('readOnly', true)
  await expect(form.getByLabel('키', { exact: true })).toHaveAccessibleDescription('가져오기 · 내보내기의 열 이름이라 변경하지 않습니다')
  await expect(form.getByLabel('타입', { exact: true })).toHaveAccessibleDescription('값이 있는 자산 2대 — 값이 없을 때만 변경됩니다')

  // ── 필수 — 값이 빈 자산이 있어 막힌다. 눌러도 켜지지 않고 까닭을 읽는다 ──
  const required = form.getByRole('checkbox', { name: '필수' })
  const why = `[E2E 속성 소 ${t} ${tail}]에 값이 비어 있어 필수로 지정할 수 없습니다.`
  await expect(required).toHaveAttribute('aria-disabled', 'true')
  await expect(required).toHaveAccessibleDescription(why)
  // aria-disabled 라 Tab 으로 닿고(까닭을 듣는다) 눌러도 켜지지 않는다
  await required.focus()
  await expect(required).toBeFocused()
  await page.keyboard.press('Space')
  await expect(required).not.toBeChecked()

  // ── 선택지 — 쓰는 것은 잠금, 안 쓰는 것은 ×. 순서는 위 · 아래 단추로(키보드) ──
  const items = form.locator('.attr-edit__option-list li')
  await expect(items).toHaveCount(3)
  await expect(items.locator('.attr-edit__option-count')).toHaveText(['1대', '1대', '0대'])
  await expect(items.nth(0).locator('.attr-edit__lock')).toHaveText('잠금')
  await expect(form.getByRole('button', { name: '개발 삭제' })).toHaveCount(0)
  await expect(form.getByRole('button', { name: '테스트 삭제' })).toBeVisible()
  await form.getByRole('button', { name: '테스트 위로' }).focus()
  await page.keyboard.press('Enter')
  await expect(items.locator('.attr-edit__option-value')).toHaveText(['개발', '테스트', '디자인'])
  // 옮긴 뒤에도 초점은 그 선택지의 같은 단추에 남는다
  await expect(form.getByRole('button', { name: '테스트 위로' })).toBeFocused()
  // 결과는 숨긴 상태 줄 한 곳이 한 번 읽는다
  await expect(form.getByRole('status')).toHaveText('테스트 — 3개 중 2번째')
  // 칸 안의 Enter 는 저장이 아니라 선택지 더하기다
  await form.getByLabel('새 선택지').fill('운영')
  await form.getByLabel('새 선택지').press('Enter')
  await expect(items.locator('.attr-edit__option-value')).toHaveText(['개발', '테스트', '디자인', '운영'])
  await expect(page).toHaveURL(new RegExp(`attr=${usage.id}`))

  // ── 저장 — 칸이 닫히고 초점이 그 줄의 "수정" 으로 ──
  await form.getByLabel('라벨', { exact: true }).fill(`용도 바꿈 ${t}`)
  await form.getByRole('button', { name: '저장' }).click()
  await expect(page).not.toHaveURL(/attr=/)
  const edit = page.getByRole('link', { name: `용도 바꿈 ${t} 수정` })
  await expect(edit).toBeFocused()
  // 선택지는 타입 칸의 title 에 저장한 순서대로
  await expect(page.locator('.attr-def__table tbody tr').filter({ hasText: `용도 바꿈 ${t}` }).locator('td').nth(1)).toHaveAttribute('title', '선택 목록 (개발 · 테스트 · 디자인 · 운영)')

  // ── 빈 자산 보기 → 그 자산만 걸러진 자산 목록, 꼬리표를 누르면 풀린다 ──
  await edit.click()
  await page.getByRole('link', { name: '빈 자산 1대 보기 →' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets\\?attrEmpty=${usage.id}`))
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(1)
  await expect(page.locator('.assets__table tbody tr')).toContainText(emptyNo)
  const tag = page.getByRole('link', { name: `용도 바꿈 ${t} 값이 빈 자산 필터 해제` })
  await expect(tag).toBeVisible()
  // 다른 거르기를 바꿔도 이 거르기는 들고 간다
  await page.getByLabel('자산번호 · 이름 · 시리얼').fill(emptyNo)
  await page.getByLabel('자산번호 · 이름 · 시리얼').press('Enter')
  await expect(page).toHaveURL(/q=/)
  await expect(page).toHaveURL(/attrEmpty=/)
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(1)
  await tag.click()
  await expect(page).not.toHaveURL(/attrEmpty=/)

  // ── 걸 수 없는 거르기는 무시하지 않는다 — 0건과 까닭 ──
  await page.goto('/ko/assets?attrEmpty=00000000-0000-4000-8000-000000000000')
  await expect(page.getByRole('status').filter({ hasText: '필터를 걸 속성이 없습니다' })).toBeVisible()
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(0)

  // ── 지우기는 ⋯ 안 ──
  await page.goto(`/ko/settings/classification?class=${leaf.id}`)
  const more = page.getByRole('button', { name: `메모 ${t} 더 보기` })
  // 키보드 — ⋯ 열기 → Tab 으로 삭제 → Esc 로 닫으면 초점이 ⋯ 단추로 돌아온다(리뷰 78)
  await more.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '삭제' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '삭제' })).toBeHidden()
  await expect(more).toBeFocused()
  await more.click()
  await page.getByRole('button', { name: '삭제' }).click()
  await expect(page.locator('.attr-def__table tbody tr').filter({ hasText: `메모 ${t}` })).toHaveCount(0)

  // ── 예전 속성 정의 주소는 고른 분류와 연 칸을 그대로 넘긴다 ──
  await page.goto(`/ko/settings/attributes?classId=${leaf.id}&edit=${usage.id}`)
  await expect(page).toHaveURL(new RegExp(`/ko/settings/classification\\?class=${leaf.id}&attr=${usage.id}$`))
  await expect(form).toBeVisible()

  // ── 라벨이 길어도 "상위 분류" 태그와 [수정]은 가려지지 않는다 — 390px 에서는 태그가 라벨 아래 줄로 내려간다 ──
  await post(page, '/api/classification/attr-defs', { classId: big.id, key: 'e2e_long', label: `자산 라벨 부착 여부와 부착 위치 ${t}`, type: 'boolean', required: true, options: null })
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/ko/settings/classification?class=${leaf.id}`)
    const row = page.locator('.attr-def__table tbody tr').filter({ hasText: `부착 위치 ${t}` })
    const cell = (await row.locator('td').first().boundingBox())!
    const tag = (await row.locator('.tag').boundingBox())!
    expect(tag.x + tag.width, `태그 ${width}`).toBeLessThanOrEqual(cell.x + cell.width)
    const edit = (await row.getByRole('link', { name: /수정$/ }).boundingBox())!
    expect(edit.x + edit.width, `수정 ${width}`).toBeLessThanOrEqual(width)
  }
})
