import { expect, test } from '@playwright/test'
import { overflowsX, softwareNamed, uniqueTag } from './helpers'

/**
 * 대시보드 월간 비용 · 갱신 일정 카드 · 이번 달에 셀 비용 표 · 남은 날(03-decisions 13-102 ~ 13-105, 리뷰 R-49)을 **화면으로** 본다.
 * 예전 카드 줄 넷(`.figure-card`)은 인포그래픽 카드로 바뀌었다(13-226) — 카드 다섯의 이름 · 그림은 `r126-dashboard-info.spec.ts` 가 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 계약 줄과, 화면의 수가 서로 맞는지만 본다.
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

test('비교 탭 산출 근거 표의 내 계약 줄 · 월간 비용 카드의 소프트웨어 금액, 갱신 일정 카드의 "90일 안 n건 · 지난 갱신 n건"', async ({ page }) => {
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

  // 산출 근거 표 — 머리 다섯, 내 계약 줄(13-105). 리뷰 R-337 에서 대시보드의 "이번 달에 셀 비용" 을 비교 탭의 접힌 줄로 옮겼다(13-393 ①)
  await page.goto('/ko/costs?tab=compare')
  const basis = page.locator('details.month-basis')
  await basis.locator('summary').click()
  const table = basis.locator('.month-share')
  await expect(table.locator('thead th')).toHaveText(['소프트웨어', '계약 기간', '계약 금액', '개월 수', '이달 분'])
  const mine = table.locator('tbody tr').filter({ hasText: swName })
  await expect(mine).toHaveCount(1)
  await expect(mine.locator('td')).toHaveText([/~/, '₩120,000,000', '12', '₩10,000,000'])
  expect(await table.locator('tbody tr').count()).toBeLessThanOrEqual(10)
  // 표 아래 식 한 줄은 없다(03-decisions 13-247, R-182) — 합은 대시보드 월간 비용 카드가 말한다
  await expect(table.locator('.month-share__sum')).toHaveCount(0)
  await expect(page.getByText(/이번 달에 걸친 계약의/)).toHaveCount(0)

  await page.goto('/ko')
  // 대시보드에는 이 표가 없다(R-337)
  await expect(page.locator('main .month-share')).toHaveCount(0)
  // 월간 비용 카드의 범례 — 첫 칸(월 결제)과 둘째 칸(연 결제 월분)의 합이 이 계약의 이달 분 이상
  const legend = page.getByRole('region', { name: '월간 비용', exact: true }).locator('.info-month__legend b')
  const month = won(await legend.nth(0).innerText()) + won(await legend.nth(1).innerText())
  expect(month).toBeGreaterThanOrEqual(10_000_000)

  // 갱신 일정 카드 머리(13-193 ④ · 13-226) — "n건 · 금액 · 90일 안 n건 · 지난 갱신 n건". 지난 갱신이 0 이면 그 말을 뺀다
  const note = page.getByRole('region', { name: '앞으로 12개월 갱신 일정' }).locator('.info-card__head .info-card__note')
  await expect(note).toHaveText(/^\d+건 · ₩[\d,]+ · 90일 안 \d+건( · 지난 갱신 [1-9]\d*건)?$/)
  await expect(note.getByRole('link', { name: /^90일 안 \d+건$/ })).toHaveAttribute('href', '/ko/contracts?state=renew')
  // 지난 갱신은 위험색 — 있을 때만
  if ((await note.innerText()).includes('지난 갱신')) await expect(note.locator('.info-renew__past')).toHaveText(/^지난 갱신 \d+건$/)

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

test('390px — 카드 줄이 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko')
  await expect(page.locator('.dash__figures .info-card').first()).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})
