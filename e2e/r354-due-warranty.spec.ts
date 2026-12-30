import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * **오늘 할 일 "30일 안에 만료" 를 클릭하면 같은 건수의 목록**(리뷰 R-354, 03-decisions 13-401 ③).
 * 항목의 무상 수리 건수 = 열린 자산 목록의 결과 문장 건수. "조건 해제" 는 이 조건만 풀어 전체 목록을 연다.
 * 예전에는 "이번 달에 무상 수리 만료" 목록을 열어 항목 6건 · 목록 0건처럼 달랐다.
 */
const blank = { classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, eolUntil: null }
const day = (n: number) => { const d = new Date(Date.now() + 9 * 3600e3); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

test('30일 안에 만료 — 항목의 무상 수리 건수 = 열린 목록의 건수, 조건 해제로 전체 목록(R-354)', async ({ page }) => {
  const tag = uniqueTag(6)
  // 지남 · 10일 뒤는 들고 40일 뒤는 빠진다
  for (const [name, n] of [['지남', -2], ['10일 뒤', 10], ['40일 뒤', 40]] as const) {
    const r = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 만료 ${tag} ${name}`, warrantyUntil: day(n), ...blank } })
    expect(r.status()).toBe(201)
  }
  await page.goto('/ko')
  const card = page.locator('a.today-card', { has: page.locator('.today-card__label', { hasText: '30일 안에 만료' }) })
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('href', '/ko/assets?due=warranty')
  const warranty = Number((await card.locator('.today-card__sub').innerText()).match(/무상 수리 ([\d,]+)/)![1]!.replace(/,/g, ''))
  expect(warranty).toBeGreaterThanOrEqual(2)

  await card.click()
  await expect(page).toHaveURL(/\/ko\/assets\?due=warranty$/)
  const sentence = page.locator('.work-condition')
  await expect(sentence).toContainText(`무상 수리 만료가 30일 안 · 지난 것 포함 → ${warranty.toLocaleString('ko-KR')}건`)
  // 필터 칸에는 값이 없다 — 무상 수리 만료 선택 칸은 비어 있다
  await expect(page.locator('select#warranty')).toHaveValue('')
  // 내 자산 둘만 — 다른 조건과 함께 걸린다(검색)
  await page.goto(`/ko/assets?due=warranty&q=${encodeURIComponent(`E2E 만료 ${tag}`)}`)
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(2)
  await expect(page.locator('.work-condition')).toContainText('→ 2건')
  // 내보내기도 같은 조건을 들고 간다
  await expect(page.locator('a.assets__export')).toHaveAttribute('href', /due=warranty/)

  // 조건 해제 — 이 조건만 풀고 검색은 그대로
  await page.locator('.work-condition__clear').click()
  await expect(page).not.toHaveURL(/due=/)
  await expect(page).toHaveURL(/q=/)
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(3)
})
