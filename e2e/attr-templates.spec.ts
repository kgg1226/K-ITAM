import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 단계 U-11 — 기본 속성 템플릿(03-flows 23)을 **화면으로** 본다. 패널을 열어 템플릿을 고르면 이미 있는 키(물려받은 것 포함)는
 * 고를 수 없고, 고른 줄이 한 번에 속성으로 들어간다. 빈 분류에서도 같은 단추다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다.
 */

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function addClass(page: Page, name: string, code: string, parentId: string | null) {
  const res = await page.request.post('/api/classification/classes', { data: { parentId, name, code } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

test('기본 속성 템플릿 — 이미 있는 키는 고를 수 없고, 고른 줄이 한 번에 들어간다', async ({ page }) => {
  const errors = watchErrors(page)
  const t = letters()
  const big = await addClass(page, `E2E 템플릿 대 ${t}`, `${t}A`, null)
  const nb = await addClass(page, `E2E 템플릿 노트북 ${t}`, `${t}B`, big.id)
  const empty = await addClass(page, `E2E 템플릿 빈 ${t}`, `${t}C`, null)
  for (const data of [
    { classId: big.id, key: 'maker', label: '제조사', type: 'text', required: true, options: null },
    { classId: nb.id, key: 'ram', label: '메모리', type: 'select', required: false, options: ['8 GB', '16 GB'] },
  ]) expect((await page.request.post('/api/classification/attr-defs', { data })).status()).toBe(201)

  // 빈 분류에서도 카드 머리의 같은 버튼
  await page.goto(`/ko/settings/classification?class=${empty.id}`)
  await expect(page.locator('.attr-def__empty')).toBeVisible()
  await expect(page.locator('.attr-def__tools button')).toHaveText('기본 속성 템플릿')

  await page.goto(`/ko/settings/classification?class=${nb.id}`)
  await expect(page.locator('.attr-tpl')).toHaveCount(0)
  await page.click('.attr-def__tools button:has-text("기본 속성 템플릿")')
  const panel = page.locator('.attr-tpl')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.attr-tpl__head .tag')).toHaveText(`E2E 템플릿 노트북 ${t}에 추가`)
  // 아홉 — 일곱(R-196)에 보호설비(R-269) · 무선 AP(R-272)를 더했다
  await expect(panel.locator('.attr-tpl__chip')).toHaveCount(9)
  await expect(panel.locator('.attr-tpl__chip').filter({ hasText: '소프트웨어' })).toHaveCount(0)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r196-template-panel-light-1280.png` })
  await panel.locator('.attr-tpl__chip', { hasText: '노트북 · 데스크톱' }).click()
  await expect(panel.locator('.attr-tpl__sum')).toContainText('8개 · 새로 추가할 수 있는 것 6개')

  // 물려받은 키 · 이 분류에 있는 키는 고를 수 없다
  const row = (key: string) => panel.locator('.attr-tpl__row', { has: page.locator(`.attr-tpl__key:text-is("${key}")`) })
  await expect(row('maker').locator('input')).toBeDisabled()
  await expect(row('maker').locator('.tag')).toHaveText(`E2E 템플릿 대 ${t}에서 물려받음`)
  await expect(row('ram').locator('input')).toBeDisabled()
  await expect(row('ram').locator('.tag')).toHaveText('이미 있음')
  // 아무것도 고르지 않은 채 열린다 — 0개면 추가 단추가 잠긴다(13-177 · R-92)
  await expect(panel.locator('.attr-tpl__foot')).toContainText('0개 선택')
  await expect(panel.locator('.attr-tpl__foot button.btn--primary')).toBeDisabled()

  // 넷을 골라 추가한다
  for (const key of ['cpu', 'storage', 'mdm', 'disk_enc']) await row(key).locator('input').check()
  await expect(panel.locator('.attr-tpl__foot button.btn--primary')).toHaveText('선택한 4개 추가')
  await panel.locator('.attr-tpl__foot button.btn--primary').click()
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.attr-def__table tbody td:first-child')).toHaveText([/^제조사/, '메모리', 'CPU', '저장 공간', 'MDM 등록', '디스크 암호화'])

  // 다시 열면 방금 넣은 넷도 "이미 있음"
  await page.click('.attr-def__tools button:has-text("기본 속성 템플릿")')
  await panel.locator('.attr-tpl__chip', { hasText: '노트북 · 데스크톱' }).click()
  await expect(panel.locator('.attr-tpl__sum')).toContainText('새로 추가할 수 있는 것 2개')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)

  // 휴대폰 너비에서도 패널이 화면 안에 들어온다
  await page.setViewportSize({ width: 390, height: 800 })
  await page.click('.attr-def__tools button:has-text("기본 속성 템플릿")')
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('기본 속성 템플릿 — 노트북 분류에서 열면 노트북 템플릿이 아무것도 고르지 않은 채 보인다(13-177 · R-92)', async ({ page }) => {
  const errors = watchErrors(page)
  const t = uniqueTag()
  // 분류 이름이 정확히 "노트북" 이어야 템플릿과 맞는다 — 겹치지 않게 자기만의 상위 아래에 둔다
  const top = await addClass(page, `E2E R92 ${t}`, await unusedClassCode(page, 'N'), null)
  const nb = await addClass(page, '노트북', await unusedClassCode(page, 'O'), top.id)
  const mac = await addClass(page, `노바북 ${t}`, await unusedClassCode(page, 'P'), nb.id)
  const panel = page.locator('.attr-tpl')

  for (const id of [nb.id, mac.id]) {
    await page.goto(`/ko/settings/classification?class=${id}`)
    await page.locator('.attr-def__tools button').click()
    await expect(panel).toBeVisible()
    // 하위 "노바북" 은 상위 "노트북" 으로 올라가 찾는다
    await expect(panel.locator('.attr-tpl__chip[aria-pressed="true"]')).toHaveText('노트북 · 데스크톱')
    await expect(panel.locator('.attr-tpl__sum strong')).toHaveText('노트북 · 데스크톱')
    await expect(panel.locator('.attr-tpl__row input:checked')).toHaveCount(0)
    await expect(panel.locator('.attr-tpl__foot')).toContainText('0개 선택')
    const add = panel.locator('.attr-tpl__foot button.btn--primary')
    await expect(add).toHaveText('선택한 0개 추가')
    await expect(add).toBeDisabled()
    // 항목 묶음에 이름이 있다(읽기 프로그램)
    await expect(panel.getByRole('group', { name: '노트북 · 데스크톱 템플릿 항목' })).toBeVisible()
  }

  // 템플릿을 바꾸어도 고른 것은 비운 채 — "전체 선택" 은 그대로 쓴다
  await panel.locator('.attr-tpl__row input').first().check()
  await expect(panel.locator('.attr-tpl__foot')).toContainText('1개 선택')
  await panel.locator('.attr-tpl__chip', { hasText: '모니터' }).click()
  await expect(panel.locator('.attr-tpl__row input:checked')).toHaveCount(0)
  await expect(panel.locator('.attr-tpl__foot button.btn--primary')).toBeDisabled()
  await panel.locator('.attr-tpl__all').click()
  await expect(panel.locator('.attr-tpl__foot button.btn--primary')).toHaveText('선택한 4개 추가')
  await expect(panel.locator('.attr-tpl__foot button.btn--primary')).toBeEnabled()

  // 닫았다 다시 열면 지금 분류에 맞는 템플릿으로 · 고른 것 없이 돌아온다
  await page.keyboard.press('Escape')
  await page.locator('.attr-def__tools button').click()
  await expect(panel.locator('.attr-tpl__chip[aria-pressed="true"]')).toHaveText('노트북 · 데스크톱')
  await expect(panel.locator('.attr-tpl__row input:checked')).toHaveCount(0)
  expect(errors).toEqual([])
})
