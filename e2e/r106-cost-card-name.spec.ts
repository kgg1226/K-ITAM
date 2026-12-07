import { expect, test } from '@playwright/test'
import { overflowsX, softwareNamed } from './helpers'

/**
 * 끊을 곳 없는 긴 소프트웨어 이름(리뷰 R-106) — 띄어쓰기 없는 120자(이름 상한) 이름이 "소프트웨어 비용" 카드(비용·계약 비교 탭, R-98) 줄을
 * 옆으로 밀지 않는다. 카드는 금액 큰 순 여섯 줄이라 이름이 다 보여야 한다 — 말줄임이 아니라 줄바꿈이다.
 * 빈 DB 를 전제하지 않는다(03-decisions 13-190 ①) — 소프트웨어는 이름으로 찾아 다시 쓰고(숫자로 시작, R-104), 앞선 실행이 그
 * 소프트웨어에 건 계약은 지운 뒤 카드 여섯 줄 안에 드는 큰 금액 계약을 새로 건다(`dashboard-cards` 첫째와 같은 길). 카드에 그 줄이
 * 보이는지부터 확인해, 쌓인 DB 에서 줄이 밀려 아무것도 재지 않는 꼴이 되지 않게 한다.
 */

const SW = `0E2ER106${'C'.repeat(112)}`
const WIDTHS = [390, 1280] as const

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

test('가 · 나 — "소프트웨어 비용" 카드 줄의 120자 이름이 줄을 바꿔 다 보이고, 390 · 1280px 문서 폭 = 화면 폭 (R-106)', async ({ page }) => {
  expect(SW).toHaveLength(120)
  const tag = String(Date.now()).slice(-6)
  const { id: softwareId } = await softwareNamed(page, SW)
  const left = (await (await page.request.get(`/api/cost/contracts?targetId=${softwareId}&includeArchived=1`)).json()) as { id: string }[]
  for (const c of left) expect((await page.request.delete(`/api/cost/contracts/${c.id}`)).status(), '앞선 실행의 계약 지우기').toBe(204)
  // 이번 달에 걸친 큰 연간 계약 — 월 ₩50,000,000 이라 금액 큰 순 여섯 줄 안에 든다
  const { start, end } = thisYear()
  const made = await page.request.post('/api/cost/contracts', {
    data: {
      name: `0E2E R-106 긴 이름 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '600000000', currency: 'KRW',
      startDate: start, endDate: end, renewDate: null, autoRenew: false, softwareIds: [softwareId],
    },
  })
  expect(made.status()).toBe(201)

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    // 소프트웨어 비용 카드는 비용·계약 화면의 비교 탭에 있다(2026-12-04, 03-decisions 13-186 · 리뷰 R-98)
    await page.goto('/ko/costs?tab=compare')
    const card = page.getByRole('region', { name: '소프트웨어 비용' })
    // 먼저 카드에 그 줄이 있는지 — 없으면 아무것도 재지 않는다
    const line = card.locator('.cost-lines li').filter({ has: page.getByRole('link', { name: SW }) })
    await expect(line).toHaveCount(1)
    const name = line.locator('.cost-lines__name b')
    await expect(name).toHaveText(SW)
    await expect(name.getByRole('link')).toHaveAttribute('href', `/ko/software/${softwareId}`)
    expect(await overflowsX(page), `${width}px 문서 폭 = 화면 폭`).toBe(false)
    // 이름은 줄을 바꾼다(말줄임 아님) — 여러 줄 높이이고, 오른쪽 끝이 줄(li) 안 · 금액 칸은 이름 칸에 밀리지 않고 줄 안에 보인다
    const li = (await line.boundingBox())!
    const b = (await name.boundingBox())!
    const amount = (await line.locator('.cost-lines__amount').boundingBox())!
    expect(b.x + b.width, '이름 오른쪽 끝 ≤ 줄').toBeLessThanOrEqual(li.x + li.width + 0.5)
    expect(amount.x + amount.width, '금액 오른쪽 끝 ≤ 줄').toBeLessThanOrEqual(li.x + li.width + 0.5)
    expect(b.x + b.width, '이름은 금액 칸 앞에서 끝남').toBeLessThanOrEqual(amount.x + 0.5)
    const lh = await name.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2)
    expect(b.height, '여러 줄로 바뀜').toBeGreaterThan(lh * 1.5)
    expect(await name.evaluate((el) => getComputedStyle(el).textOverflow)).not.toBe('ellipsis')
    if (width === 390) await line.screenshot({ path: test.info().outputPath('a-cost-line-390.png') })
  }
})
