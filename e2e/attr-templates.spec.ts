import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 단계 U-11 — 기본 속성 템플릿(03-flows 23)을 **화면으로** 본다. 패널을 열어 템플릿을 고르면 이미 있는 키(물려받은 것 포함)는
 * 고를 수 없고, 고른 줄이 한 번에 속성으로 들어간다. 빈 분류에서는 "기본 속성 템플릿에서 가져오기" 단추가 보인다.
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

  // 빈 분류에서는 "기본 속성 템플릿에서 가져오기"
  await page.goto(`/ko/settings/attributes?classId=${empty.id}`)
  await expect(page.locator('.attr-def__empty--box button')).toHaveText('기본 속성 템플릿에서 가져오기')

  await page.goto(`/ko/settings/attributes?classId=${nb.id}`)
  await expect(page.locator('.attr-tpl')).toHaveCount(0)
  await page.click('.attr-def__tools button:has-text("기본 속성 템플릿")')
  const panel = page.locator('.attr-tpl')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.attr-tpl__head .tag')).toHaveText(`E2E 템플릿 노트북 ${t}에 추가`)
  await expect(panel.locator('.attr-tpl__chip')).toHaveCount(8)
  await panel.locator('.attr-tpl__chip', { hasText: '노트북 · 데스크톱' }).click()
  await expect(panel.locator('.attr-tpl__sum')).toContainText('8개 · 새로 추가할 수 있는 것 6개')

  // 물려받은 키 · 이 분류에 있는 키는 고를 수 없다
  const row = (key: string) => panel.locator('.attr-tpl__row', { has: page.locator(`.attr-tpl__key:text-is("${key}")`) })
  await expect(row('maker').locator('input')).toBeDisabled()
  await expect(row('maker').locator('.tag')).toHaveText(`E2E 템플릿 대 ${t}에서 물려받음`)
  await expect(row('ram').locator('input')).toBeDisabled()
  await expect(row('ram').locator('.tag')).toHaveText('이미 있음')
  await expect(panel.locator('.attr-tpl__foot')).toContainText('6개 선택')

  // 둘을 빼고 넷을 추가한다
  await row('mac_address').locator('input').uncheck()
  await row('purchase_vendor').locator('input').uncheck()
  await expect(panel.locator('.attr-tpl__foot button.btn--primary')).toHaveText('선택한 4개 추가')
  await panel.locator('.attr-tpl__foot button.btn--primary').click()
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.attr-def__table tbody .attr-def__key')).toHaveText(['maker', 'ram', 'cpu', 'storage', 'mdm', 'disk_enc'])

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
