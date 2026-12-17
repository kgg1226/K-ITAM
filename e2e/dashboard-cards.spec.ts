import { expect, test } from '@playwright/test'
import { overflowsX, softwareNamed, uniqueTag } from './helpers'

/**
 * 대시보드 카드 줄 · 이번 달에 셀 비용 표 · 남은 날(03-decisions 13-102 ~ 13-105, 리뷰 R-49)을 **화면으로** 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 계약 줄과, 화면의 두 수(카드 · 합 문장)가 같은지만 본다.
 */

const won = (s: string) => Number(s.replace(/[^\d]/g, ''))

/** 한국 날짜 기준 이번 달 1일 · 그다음 해 같은 달 말일(12개월 계약) */
function thisYear(): { start: string; end: string } {
  const k = new Date(Date.now() + 9 * 3600_000)
  const y = k.getUTCFullYear()
  const m = k.getUTCMonth()
  const pad = (n: number) => String(n).padStart(2, '0')
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate()
  const endM = new Date(Date.UTC(y + 1, m - 1, 1))
  return { start: `${y}-${pad(m + 1)}-01`, end: `${endM.getUTCFullYear()}-${pad(endM.getUTCMonth() + 1)}-${pad(last)}` }
}

test('카드 줄 넷 — 월 환산 카드 = "이번 달에 셀 비용" 합 문장, 내 계약 줄의 이달 분, 계약 갱신 카드의 "90일 안 n건 · 지난 갱신 n건"', async ({ page }) => {
  const tag = uniqueTag(6)
  // 소프트웨어는 이름으로 다시 쓴다(리뷰 R-104). 표는 이달 분 큰 순 열 줄이고 같은 금액이면 계약 이름 순이라, 돌릴 때마다 같은 금액의
  // 계약을 더하면 앞선 실행의 계약에 밀려 이 실행의 줄이 열 줄 밖으로 간다. 그 소프트웨어에 걸린 앞선 실행의 계약은 지우고(결제 · 첨부가
  // 없어 지울 수 있다 — 소프트웨어 줄이 하나), 계약 이름도 숫자로 시작해 같은 금액 가운데 맨 앞에 둔다
  const swName = '0E2E 이달 분'
  const { id: softwareId } = await softwareNamed(page, swName)
  const left = (await (await page.request.get(`/api/cost/contracts?targetId=${softwareId}&includeArchived=1`)).json()) as { id: string }[]
  for (const c of left) expect((await page.request.delete(`/api/cost/contracts/${c.id}`)).status(), '앞선 실행의 계약 지우기').toBe(204)
  // 이번 달에 걸친 큰 연간 계약 — 이달 분 큰 순 열 줄 안에 든다(₩120,000,000 ÷ 12 = ₩10,000,000)
  const { start, end } = thisYear()
  const made = await page.request.post('/api/cost/contracts', {
    data: {
      name: `0E2E 이달 분 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '120000000', currency: 'KRW',
      startDate: start, endDate: end, renewDate: null, autoRenew: false, softwareIds: [softwareId],
    },
  })
  expect(made.status()).toBe(201)

  await page.goto('/ko')
  const cards = page.locator('.dash__figures')
  await expect(cards.locator('.figure-card__label')).toHaveText(['하드웨어 자산', '소프트웨어 월간 비용', '소프트웨어 연 비용', '계약 갱신'])
  await expect(page.getByRole('region', { name: '하드웨어 자산' }).locator('.figure-card__num')).toHaveText(/^\d+대$/)

  // 이번 달에 셀 비용 표 — 머리 다섯, 내 계약 줄, 합 문장의 수 = 월 환산 카드의 수(13-105)
  // 두 비용 카드를 비교 탭으로 옮긴 뒤에도 이 표는 대시보드에 남는다(03-flows 13 "대시보드의 비용", 리뷰 R-98)
  const table = page.getByRole('region', { name: '이번 달에 셀 비용' }).locator('.month-share')
  await expect(table.getByRole('heading', { name: '이번 달에 셀 비용' })).toBeVisible()
  await expect(table.locator('thead th')).toHaveText(['소프트웨어', '계약 기간', '계약 금액', '개월 수', '이달 분'])
  const mine = table.locator('tbody tr').filter({ hasText: swName })
  await expect(mine).toHaveCount(1)
  await expect(mine.locator('td')).toHaveText([/~/, '₩120,000,000', '12', '₩10,000,000'])
  expect(await table.locator('tbody tr').count()).toBeLessThanOrEqual(10)
  const month = await page.getByRole('region', { name: '소프트웨어 월간 비용' }).locator('.figure-card__num').innerText()
  // 표 아래 식 한 줄은 없다(03-decisions 13-247, R-182) — 합은 위 카드의 월간 비용이 말한다
  await expect(table.locator('.month-share__sum')).toHaveCount(0)
  await expect(page.getByText(/이번 달에 걸친 계약의/)).toHaveCount(0)
  expect(won(month)).toBeGreaterThanOrEqual(10_000_000)

  // 계약 갱신(13-193 ④) — 값은 90일 안 + 지난 갱신의 합, 아래 한 줄 "90일 안 n건 · 지난 갱신 n건". 지난 갱신이 0 이면 그 말을 뺀다
  const renew = page.getByRole('region', { name: '계약 갱신' })
  await expect(renew.locator('.figure-card__num')).toHaveText(/^\d+건$/)
  const lines = renew.locator('.figure-card__line')
  await expect(lines).toHaveCount(1)
  const line = await lines.innerText()
  expect(line).toMatch(/^90일 안 \d+건( · 지난 갱신 [1-9]\d*건)?$/)
  const total = Number((await renew.locator('.figure-card__num').innerText()).replace('건', ''))
  const parts = [...line.matchAll(/(\d+)건/g)].map((m) => Number(m[1]))
  expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
  // 지난 갱신은 위험색 — 있을 때만
  if (parts.length === 2) await expect(lines.locator('.figure-card__danger')).toHaveText(/^지난 갱신 \d+건$/)
  await expect(renew.locator('.figure-card__num').getByRole('link')).toHaveAttribute('href', '/ko/contracts?state=renew')

  // 화면 어디에도 "D-31" · "D+3" 이 없다
  expect(await page.locator('main').innerText()).not.toMatch(/\bD[-+]\d/)
})

test('계약 목록 — "90일 안 갱신" 버튼(75일은 들고 120일은 빠짐), 계약 상세의 남은 날은 "갱신 75일 전" 이고 "D-n" 이 없다', async ({ page }) => {
  const tag = uniqueTag(6)
  // 이름으로 찾아 다시 쓴다 — 돌릴 때마다 새로 만들면 쌓인다(리뷰 R-104)
  const softwareId = (await softwareNamed(page, 'E2E 90일 고정')).id
  const day = (n: number) => new Date(Date.now() + 9 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10)
  for (const [name, endDate] of [['75일', day(75)], ['120일', day(120)]] as const) {
    const r = await page.request.post('/api/cost/contracts', {
      data: {
        name: `E2E 90일 ${tag} ${name}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
        startDate: day(-200), endDate, renewDate: null, autoRenew: false, softwareIds: [softwareId],
      },
    })
    expect(r.status()).toBe(201)
  }
  await page.goto(`/ko/contracts?q=${encodeURIComponent(`E2E 90일 ${tag}`)}`)
  const rows = page.locator('.contracts__table tbody tr')
  await expect(rows).toHaveCount(2)
  await page.getByRole('navigation', { name: '계약' }).getByRole('link', { name: /^90일 안 갱신/ }).click()
  await expect(page).toHaveURL(/state=renew/)
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('75일')
  // 위 "갱신이 다가온 계약" 상자와 계약 상세의 남은 날 — "갱신 75일 전"
  expect(await page.locator('main').innerText()).not.toMatch(/\bD[-+]\d/)
  await rows.first().getByRole('link').first().click()
  await expect(page.locator('main .dday').first()).toHaveText('갱신 75일 전')
  expect(await page.locator('main').innerText()).not.toMatch(/\bD[-+]\d/)
})

test('390px — 카드 줄과 이번 달에 셀 비용 표가 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko')
  await expect(page.locator('.dash__figures .figure-card').first()).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})
