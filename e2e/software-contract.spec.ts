import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 묶음 C(04-usage-feedback 12 · 13) — 소프트웨어 상세에서 계약을 더하고, 한 플랜만 덮는 계약이
 * 그 플랜의 갱신일이 되며, 나머지 플랜은 소프트웨어 계약을 따르는 것을 **화면으로** 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */
test('계약 추가 — 대상이 채워진 채 열리고, 플랜 계약이 그 플랜의 갱신일이 된다', async ({ page }) => {
  const tag = uniqueTag(6)
  const swName = `E2E 계약 SW ${tag}`
  const sw = await page.request.post('/api/account/software', { data: { name: swName, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const swId = (await sw.json()).id as string
  for (const name of ['풀', '뷰어']) {
    const p = await page.request.post('/api/account/plans', {
      data: { softwareId: swId, name, seatTotal: null, unitPrice: null, currency: null },
    })
    expect(p.status()).toBe(201)
  }

  // ── 계약이 없을 때 — 플랜별 갱신일은 계정 탭 플랜 요약 표의 계약 칸에 "계약 없음"(03-decisions 13-34 → 13-64) ──
  await page.goto(`/ko/software/${swId}`)
  const renew = page.locator('.plan-summary tbody tr')
  await expect(renew).toHaveCount(2)
  await expect(renew.filter({ hasText: '풀' })).toContainText('계약 없음')

  // ── 소프트웨어 전체의 계약 — 머리의 주 버튼 "계약 등록" 가 대상을 채운 채 연다(13-35) ──
  await page.locator('.page-head').getByRole('link', { name: '계약 등록', exact: true }).click()
  await page.waitForURL(new RegExp(`/ko/contracts/new\\?software=${swId}$`))
  await expect(page.locator(`.contract-form__software label:has-text("${swName}") input`)).toBeChecked()
  await page.fill('#name', `E2E 전체 ${tag}`)
  await page.fill('#amount', '1200000')
  await page.fill('#startDate', '2026/01/01')
  await page.fill('#endDate', '2026/12/31')
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  // ── 풀 플랜만 덮는 계약 — 요약 표 줄 끝 ⋯ 의 "이 플랜의 계약 등록" 는 플랜까지 채운다 ──
  await page.goto(`/ko/software/${swId}`)
  await renew.filter({ hasText: '풀' }).getByRole('button', { name: '풀 플랜 더 보기' }).click()
  await renew.filter({ hasText: '풀' }).getByRole('link', { name: '이 플랜의 계약 등록' }).click()
  await page.waitForURL(/\/ko\/contracts\/new\?software=.+&plan=.+$/)
  await expect(page.getByLabel(`${swName} 플랜`)).toHaveValue(/[0-9a-f-]{36}/)
  await page.fill('#name', `E2E 풀만 ${tag}`)
  await page.fill('#amount', '600000')
  await page.fill('#startDate', '2026/01/01')
  await page.fill('#endDate', '2026/06/30')
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)
  // 대상은 "소프트웨어 · 플랜"
  await expect(page.locator('.contract')).toContainText(`${swName} · 풀`)

  // ── 플랜별 갱신일 — 풀은 플랜 계약(6/30), 뷰어는 소프트웨어 계약(12/31) ──
  // 날짜가 위 "가장 이른 갱신" 과 같은 줄은 꼬리표만, 다른 줄만 날짜 한 줄. 출처는 적지 않는다(13-247, R-184)
  await page.goto(`/ko/software/${swId}`)
  const earliest = (await page.locator('.software-detail__summary > div').filter({ has: page.locator('dt', { hasText: '가장 이른 갱신' }) }).locator('dd').first().innerText()).trim()
  for (const [plan, day] of [['풀', '2026/06/30'], ['뷰어', '2026/12/31']] as const) {
    const row = renew.filter({ hasText: plan })
    await expect(row.locator('.tag', { hasText: '계약 있음' })).toHaveCount(1)
    if (day === earliest) await expect(row.locator('.plan-summary__renew')).toHaveCount(0)
    else await expect(row.locator('.plan-summary__renew')).toContainText(day)
  }
  await expect(page.locator('.plan-summary')).not.toContainText('소프트웨어 계약을 따름')

  // ── 계약 탭 — 계약 목록 · 일회성(13-34). 월 환산은 탭 위 요약 줄에만 — 같은 숫자를 두 번 보이지 않는다(리뷰 65) ──
  await page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계약/ }).click()
  await page.waitForURL(/\?tab=contracts$/)
  await expect(page.locator('.costs__rank li')).toHaveCount(2)
  await expect(page.locator('.software-detail__summary')).toContainText('월간 비용')
  await expect(page.locator('.costs__block')).not.toContainText('월간 비용')
})
