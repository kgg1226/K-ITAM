import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 계약 기간(03-flows 12 "계약 기간과 종료일", 03-decisions 13-56 · 13-67 · 13-96, 리뷰 R-39)을 **화면으로** 본다.
 * 시작일과 기간을 고르면 종료일 · 계약 개월 수가 채워지고 "자동" 꼬리표가 붙는다. 종료일을 고치면 "직접" 이다.
 * 갱신(새 계약 추가)은 같은 대상의 지난 계약의 기간이 골라진 채 열린다. 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */

test('기간 — 1년이 기본(13-217 — 예전 "연간"), 기타 3년이면 종료일 2029/11/30 · 36, 종료일을 고치면 직접, 라디오는 화살표로 옮긴다', async ({ page }) => {
  await page.goto('/ko/contracts/new')
  const term = page.getByRole('group', { name: '기간' })
  await expect(term.getByRole('radio', { name: '1년' })).toBeChecked()

  await page.getByLabel('시작일', { exact: true }).fill('2026/12/01')
  const end = page.getByLabel('종료일', { exact: true })
  const months = page.getByLabel('계약 개월 수', { exact: true })
  await expect(end).toHaveValue('2027/11/30')
  await expect(months).toHaveValue('12')
  // "자동" 은 칸 이름이 아니라 설명이다
  await expect(end).toHaveAccessibleDescription('자동')

  // 라디오 묶음 — 1년에서 → 를 누르면 기타
  await term.getByRole('radio', { name: '1년' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(term.getByRole('radio', { name: '기타' })).toBeChecked()
  await expect(end).toHaveValue('2027/02/28')
  await expect(months).toHaveValue('3')

  await term.getByLabel('기타 기간').selectOption({ label: '3년' })
  await expect(end).toHaveValue('2029/11/30')
  await expect(months).toHaveValue('36')
  await expect(term.getByRole('status')).toHaveText('종료일 2029/11/30 · 계약 개월 수 36 — 기간으로 채웠습니다.')

  // 1개월 — 말일 시작은 말일을 지킨다(13-96)
  await term.getByRole('radio', { name: '1개월' }).check()
  await page.getByLabel('시작일', { exact: true }).fill('2026/01/31')
  await expect(end).toHaveValue('2026/02/28')
  await expect(months).toHaveValue('1')

  // 종료일을 고치면 직접 — "자동" 이 빠지고 계약 개월 수는 날짜로 계산한 값
  await term.getByRole('radio', { name: '1년' }).check()
  await expect(end).toHaveValue('2027/01/30')
  await end.fill('2027/02/15')
  await expect(term.getByRole('radio', { name: '직접' })).toBeChecked()
  await expect(page.locator('#end-auto')).toHaveCount(0)
  await expect(months).toHaveValue('12')
})

test('갱신 — 플랜 ⋯ "이 플랜의 계약 추가" 는 그 플랜의 지난 계약 기간(3년)이 골라진 채 열리고, 저장한 계약은 되짚어 3년이다', async ({ page }) => {
  const tag = uniqueTag(6)
  const swName = `E2E 도메인 ${tag}`
  const sw = await page.request.post('/api/account/software', { data: { name: swName, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const swId = (await sw.json()).id as string
  const plan = await page.request.post('/api/account/plans', { data: { softwareId: swId, name: '기본', seatTotal: null, unitPrice: null, currency: null } })
  expect(plan.status()).toBe(201)
  const planId = (await plan.json()).id as string
  const made = await page.request.post('/api/cost/contracts', {
    data: {
      name: `E2E 도메인 3년 ${tag}`, vendor: null, cycle: 'ONETIME', amount: '90000', currency: 'KRW',
      startDate: '2023-12-01', endDate: '2026-11-30', months: 36, renewDate: null, autoRenew: false,
      softwareIds: [swId], planBySoftware: { [swId]: planId },
    },
  })
  expect(made.status()).toBe(201)

  await page.goto(`/ko/software/${swId}`)
  const row = page.locator('.plan-summary tbody tr').filter({ hasText: '기본' })
  await row.getByRole('button', { name: '기본 플랜 더 보기' }).click()
  await row.getByRole('link', { name: '이 플랜의 계약 추가' }).click()
  await page.waitForURL(/\/ko\/contracts\/new\?software=.+&plan=.+$/)
  const term = page.getByRole('group', { name: '기간' })
  await expect(term.getByRole('radio', { name: '기타' })).toBeChecked()
  await expect(term.getByLabel('기타 기간')).toHaveValue('36')

  await page.fill('#name', `E2E 도메인 갱신 ${tag}`)
  await page.fill('#amount', '90000')
  await page.getByLabel('시작일', { exact: true }).fill('2026/12/01')
  await expect(page.getByLabel('종료일', { exact: true })).toHaveValue('2029/11/30')
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  // 고치기 화면 — 저장하지 않은 기간을 날짜 · 개월 수로 되짚는다
  await page.goto(`${page.url()}/edit`)
  await expect(page.getByRole('group', { name: '기간' }).getByRole('radio', { name: '기타' })).toBeChecked()
  await expect(page.getByRole('group', { name: '기간' }).getByLabel('기타 기간')).toHaveValue('36')
})
