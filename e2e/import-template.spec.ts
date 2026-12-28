import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 단계 U-9 — CSV 예시 파일(03-flows 14 "예시 파일", 05-questions U9-1 · U9-2 (가))를 **화면으로** 본다.
 * 최하위 분류 둘을 고르면 속성 열이 한 번씩 들어가고, 받은 파일을 그대로 올리면 "예시 행 1건 건너뜀" 만 나온다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다.
 */

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function addClass(page: Page, name: string, code: string, parentId: string | null) {
  const res = await page.request.post('/api/classification/classes', { data: { parentId, name, code } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}
async function addAttr(page: Page, data: Record<string, unknown>) {
  return page.request.post('/api/classification/attr-defs', { data: { required: false, options: null, ...data } })
}

test('예시 파일 — 분류 둘의 속성 열이 한 번씩, 받은 파일을 그대로 올리면 예시 행만 건너뜀', async ({ page }) => {
  const errors = watchErrors(page)
  const t = letters()
  const big = await addClass(page, `E2E 예시 대 ${t}`, `${t}A`, null)
  const one = await addClass(page, `E2E 예시 하나 ${t}`, `${t}B`, big.id)
  const two = await addClass(page, `E2E 예시 둘 ${t}`, `${t}C`, big.id)
  expect((await addAttr(page, { classId: big.id, key: 'e2e_maker', label: `E2E 제조사 ${t}`, type: 'text', required: true })).status()).toBe(201)
  expect((await addAttr(page, { classId: one.id, key: 'e2e_ram', label: `E2E 메모리 ${t}`, type: 'select', options: ['8 GB', '16 GB'] })).status()).toBe(201)
  expect((await addAttr(page, { classId: two.id, key: 'e2e_mdm', label: `E2E MDM ${t}`, type: 'boolean' })).status()).toBe(201)
  // 라벨이 자산의 고정 칸과 같으면 저장되지 않는다(U9-1 (가))
  expect((await addAttr(page, { classId: one.id, key: 'e2e_warranty', label: '보증 만료일', type: 'date' })).status()).toBe(400)

  await page.goto('/ko/import')
  await expect(page.locator('.import__steps li[aria-current="step"]')).toHaveText('1예시 파일 다운로드')
  await expect(page.locator('.import__template')).toContainText('분류를 선택하십시오')
  // 상위 분류(대)는 고를 수 없다 — 말단만 경로로 보인다
  await expect(page.locator('.import__chip', { hasText: `E2E 예시 대 ${t} › E2E 예시 하나 ${t}` })).toHaveCount(1)
  await expect(page.locator('.import__chip', { hasText: new RegExp(`^E2E 예시 대 ${t}$`) })).toHaveCount(0)

  await page.locator('.import__chip', { hasText: `E2E 예시 하나 ${t}` }).click()
  await expect(page).toHaveURL(new RegExp(`class=${one.id}`))
  await page.locator('.import__chip', { hasText: `E2E 예시 둘 ${t}` }).click()
  await expect(page).toHaveURL(new RegExp(`class=${one.id}&class=${two.id}`))
  await expect(page.locator('.import__chip.on')).toHaveCount(2)

  const cols = page.locator('.import__attrs tbody td:first-child')
  await expect(cols).toHaveText(['속성:e2e_maker', '속성:e2e_ram', '속성:e2e_mdm'])
  await expect(page.locator('.import__attrs tbody tr').first()).toContainText(`E2E 예시 대 ${t}에서 물려받음`)
  await expect(page.locator('.import__csvbox')).toContainText(`예시-0001,,예시 자산,${t}B,`)
  await expect(page.locator('.import__download .mono')).toContainText(`자산 가져오기 예시_${t}B-${t}C_`)

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('.import__download a')])
  expect(download.suggestedFilename()).toMatch(new RegExp(`^자산 가져오기 예시_${t}B-${t}C_\\d{4}-\\d{2}-\\d{2}\\.csv$`))
  const body = readFileSync((await download.path())!)
  expect(body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]))

  // 받은 파일을 그대로 올린다
  await page.setInputFiles('.import__form input[type=file]', { name: download.suggestedFilename(), mimeType: 'text/csv', buffer: body })
  await page.click('.import__form button[type=submit]')
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)
  await expect(page.locator('.import__counts')).toContainText('예시 행 1건 건너뜀')
  await expect(page.locator('.import__counts')).toContainText('오류 0')
  await expect(page.locator('.import__table tbody tr')).toHaveCount(0)
  await expect(page.locator('.import__steps li[aria-current="step"]')).toHaveText('3미리보기 · 충돌 확인')

  // 휴대폰 너비에서 가로로 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto(`/ko/import?class=${one.id}&class=${two.id}`)
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})
