import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-198 — 자산 CSV 가져오기에서 보조저장매체 표시 분류의 자산에 사용자를 적은 행은 오류(03-decisions 13-260 · 03-flows 14).
 * 미리보기에서 매체 행(기존 · 신규)은 "보조저장매체는 자산 상세에서 할당합니다." 오류, 표시 없는 분류는 그대로 배정 행.
 * 적용해도 매체 자산은 그대로다. 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T = { id: string; version: number }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201], `${url} ${res.status()}`).toContain(res.status())
  return (await res.json()) as T
}

const code = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(26))).join('')
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('가져오기 — 보조저장매체 행은 오류, 다른 분류는 배정 (R-198)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  page.on('dialog', (d) => d.accept())
  const tag = uniqueTag(5)
  const top = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 저장매체 ${tag}`, code: code() })
  const usbCode = code()
  const usb = await post(page, '/api/classification/classes', { parentId: top.id, name: `E2E USB 메모리 ${tag}`, code: usbCode })
  const nbCode = code()
  await post(page, '/api/classification/classes', { parentId: null, name: `E2E 노트북 ${tag}`, code: nbCode })
  const flag = await page.request.patch(`/api/classification/classes/${top.id}`, { data: { version: top.version, removableMedia: true } })
  expect(flag.ok()).toBe(true)
  await post(page, '/api/directory/people', { email: `e2e-r198-${tag}@example.com`, name: `한지우 ${tag}`, orgId: null, jobRoleId: null })
  const media = await post(page, '/api/lifecycle/assets', { ...blank, classId: usb.id, serial: `R198-U-${tag}`, name: `E2E 보안 USB 32GB ${tag}` })
  const mediaNo = ((await (await page.request.get(`/api/lifecycle/assets/${media.id}`)).json()) as { assetNo: string }).assetNo

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/import')
  const csv = [
    '자산번호,시리얼,이름,분류,운영 상태,사용자',
    `${mediaNo},,,,사용 중,e2e-r198-${tag}@example.com`,
    `,R198-N-${tag},E2E 새 USB ${tag},${usbCode},,e2e-r198-${tag}@example.com`,
    `,R198-L-${tag},E2E 새 노트북 ${tag},${nbCode},,e2e-r198-${tag}@example.com`,
  ]
  await page.setInputFiles('main input[type=file]', { name: `r198-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(`﻿${csv.join('\n')}`) })
  await page.locator('main form.import__form button[type=submit]').click()
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)

  await expect(page.locator('main p.import__counts')).toHaveText('신규 1 · 변경 0 · 그대로 0 · 충돌 0 · 오류 2')
  const why = page.locator('main .import__why--error', { hasText: '보조저장매체는 자산 상세에서 할당합니다.' })
  await expect(why).toHaveCount(2)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r198-preview-light-1280.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r198-preview-light-390.png`, fullPage: true })
  await page.setViewportSize({ width: 1280, height: 900 })

  // 적용 — 매체 자산은 그대로(재고 · 사용자 없음), 노트북만 새로 등록 · 배정
  await page.locator('main .import__apply button.btn--primary').click()
  await expect(page.locator('main h1 .tag')).toHaveText('적용함')
  const after = (await (await page.request.get(`/api/lifecycle/assets/${media.id}`)).json()) as { opStatus: string }
  expect(after.opStatus).toBe('IN_STOCK')

  expect(errors).toEqual([])
})
