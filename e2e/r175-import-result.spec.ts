import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-175(13-239) — 적용한 · 되돌린 가져오기 묶음에 결과 건수 줄을 보인다.
 * 미리보기 건수 줄과 같은 자리 · 항목 · 순서(신규 · 변경 · 그대로 · 충돌 · 오류), 충돌 · 오류는 1 이상일 때만 주의색,
 * 줄 끝 "· yyyy/mm/dd HH:MM 적용 · 적용자 이름". 되돌린 묶음은 아래 안내 한 줄, 버린 묶음은 건수 줄이 없다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r175/).
 */
async function asset(page: Page, name: string, serial: string) {
  const res = await page.request.post('/api/lifecycle/assets', {
    data: { name, classId: null, serial, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(res.status()).toBe(201)
  const { id } = await res.json()
  const got = await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()
  return got.assetNo as string
}

async function upload(page: Page, filename: string, lines: string[]) {
  await page.goto('/ko/import')
  await page.setInputFiles('main input[type=file]', { name: filename, mimeType: 'text/csv', buffer: Buffer.from(`﻿${lines.join('\n')}`) })
  await page.locator('main form.import__form button[type=submit]').click()
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)
  return page.url()
}

const counts = (page: Page) => page.locator('main p.import__counts')

test('적용한 묶음 — 결과 줄 다섯 항목 · 순서 · 적용 일시 · 적용자, 충돌 · 오류만 주의색 / 되돌린 묶음 안내 / 버린 묶음 없음(R-175)', async ({ page }) => {
  const errors = watchErrors(page)
  page.on('dialog', (d) => d.accept())
  const tag = randomBytes(3).toString('hex')
  const a = await asset(page, `예시 노트북 갑 ${tag}`, `R175-A-${tag}`)
  const b = await asset(page, `예시 노트북 을 ${tag}`, `R175-B-${tag}`)
  // 변경 1(갑 이름) · 충돌 1(을 번호에 다른 시리얼) · 신규 1 · 오류 1(이름 없는 새 자산)
  const url = await upload(page, `r175-${tag}.csv`, [
    '자산번호,시리얼,이름',
    `${a},,예시 노트북 갑 바뀜 ${tag}`,
    `${b},R175-X-${tag},`,
    `,R175-N-${tag},예시 노트북 병 ${tag}`,
    `,R175-E-${tag},`,
  ])
  await expect(counts(page)).toHaveText('신규 1 · 변경 1 · 그대로 0 · 충돌 1 · 오류 1')
  await page.locator('main .import__apply button.btn--primary').click()
  await expect(page.locator('main h1 .tag')).toHaveText('적용함')

  // 결과 줄 — 같은 자리(단계 바로 아래) · 같은 항목 · 같은 순서
  const line = counts(page)
  await expect(line).toHaveCount(1)
  await expect(line).toContainText(/^신규 1 · 변경 1 · 그대로 0 · 충돌 1 · 오류 1 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2} 적용 · .+$/)
  expect(await page.evaluate(() => document.querySelector('main .import__steps')?.nextElementSibling?.matches('p.import__counts'))).toBe(true)
  // 색 — 1 이상일 때 충돌은 주황, 오류는 붉은색(13-387 ③)
  await expect(line.locator('.is-warn')).toHaveText(['1'])
  await expect(line.locator('.is-error')).toHaveText(['1'])
  const warn = await line.locator('.is-warn').first().evaluate((e) => getComputedStyle(e).color)
  const red = await line.locator('.is-error').first().evaluate((e) => getComputedStyle(e).color)
  const plain = await line.evaluate((e) => getComputedStyle(e).color)
  expect(warn).not.toBe(plain)
  expect(red).not.toBe(plain)
  expect(red).not.toBe(warn)
  const when = line.locator('.import__when')
  expect(await when.evaluate((e) => [getComputedStyle(e).fontSize, getComputedStyle(e).color])).toEqual(['13px', expect.any(String)])
  await expect(page.locator('main .import__note')).toHaveCount(0)
  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r175-applied-${theme}-1280.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r175-applied-light-390.png`, fullPage: true })
  await page.setViewportSize({ width: 1280, height: 900 })

  // 되돌리기 — 변경 1건을 되돌리고 신규 1건은 그대로
  const id = url.split('/').at(-1)!
  const r = await page.request.post(`/api/import/${id}/revert`, { data: { version: 1 } })
  expect(r.status()).toBe(200)
  expect(await r.json()).toEqual({ reverted: 1, skipped: 0 })
  await page.goto(url)
  await expect(page.locator('main h1 .tag')).toHaveText('취소됨')
  await expect(counts(page)).toContainText(/^신규 1 · 변경 1 · 그대로 0 · 충돌 1 · 오류 1 · /)
  await expect(page.locator('main .import__note')).toHaveText('변경 1건을 취소했습니다. 신규 등록 1건은 그대로입니다.')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r175-reverted-light-1280.png`, fullPage: true })

  // 충돌 · 오류가 0 이면 주의색 없음, 버린 묶음은 건수 줄 없음
  const clean = await upload(page, `r175-clean-${tag}.csv`, ['자산번호,시리얼,이름', `,R175-C-${tag},예시 노트북 정 ${tag}`])
  await page.locator('main .import__apply button.btn--primary').click()
  await expect(page.locator('main h1 .tag')).toHaveText('적용함')
  await expect(counts(page)).toContainText(/^신규 1 · 변경 0 · 그대로 0 · 충돌 0 · 오류 0 · /)
  await expect(counts(page).locator('.is-warn, .is-error')).toHaveCount(0)
  expect(clean).toContain('/ko/import/')

  const drop = await upload(page, `r175-drop-${tag}.csv`, ['자산번호,시리얼,이름', `,R175-D-${tag},예시 노트북 무 ${tag}`])
  await page.locator('main .import__apply button.btn', { hasText: '버리기' }).click()
  await page.waitForURL(/\/ko\/import$/)
  await page.goto(drop)
  await expect(page.locator('main h1 .tag')).toHaveText('버림')
  await expect(counts(page)).toHaveCount(0)
  expect(errors).toEqual([])
})
