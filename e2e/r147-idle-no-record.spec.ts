import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag } from './helpers'

/**
 * 미사용 시트 월간 비용 막대의 기록 전 달 · 칸마다 색 견본(01-structure R-147, 03-decisions 13-233 ① ②). 칸 수는 고른 기간 그대로이고,
 * 기록 시작 전 달은 막대 · 금액 없이 "기록 없음" 만(머리 "기록 시작 후 n개월분" 과 같은 기준), 그 달 글은 "YYYY/MM 기록 없음" 으로 읽힌다.
 * 세 쌓인 막대(대시보드 월간 비용 카드 추이 · 미사용 시트 · 팀별 1인당 팀 막대)에 칸마다 색 견본이 없고 범례는 머리 한 곳이다. 이름 · 메일은 지어낸 값이다.
 * 캡처는 `SHOT_DIR` 이 있을 때만 — 지금 DB 의 기록으로 한 장, 테스트가 만든 플랜에 지난 11달 기록을 넣은 뒤(기록 12개월) 한 장.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

/** 고른 기간의 칸이 머리 꼬리표와 같은 기준으로 "기록 없음" 인지 — 칸 수 · 기록 없는 칸의 글 · 막대 · 금액 */
async function checkColumns(page: Page, months: number) {
  const cols = page.locator('.fin-stack__col')
  await expect(cols).toHaveCount(months)
  await expect(cols.first()).toBeVisible()
  const tagLoc = page.locator('.fin-page__note .tag')
  const tag = (await tagLoc.count()) > 0 ? await tagLoc.textContent() : null
  const n = tag ? Number(/(\d+)개월분/.exec(tag)![1]) : months
  const none = page.locator('.fin-stack__col--none')
  await expect(none).toHaveCount(months - n)
  for (const c of await none.all()) {
    const month = (await c.locator('.fin__month').textContent())!
    await expect(c.locator('.fin-stack__none')).toHaveText('기록 없음')
    await expect(c).toHaveAttribute('title', `${month} 기록 없음`)
    await expect(c.locator('.fin-stack__bar')).toHaveCount(0)
    await expect(c).not.toContainText('₩')
  }
  // 기록이 있는 칸은 0 이어도 막대 위 합계(₩0)를 적는다. 칸마다 이름 · 금액은 없다(13-247 ③, R-182)
  for (const c of await page.locator('.fin-stack__col:not(.fin-stack__col--none)').all()) await expect(c.locator('.fin-stack__total')).toHaveText(/^₩(0|[\d,]+\.\d만)$/)
  return n
}

test('미사용 시트 막대 — 기록 전 달은 기록 없음, 칸마다 색 견본 없음, 세 쌓인 막대 모두 (R-147)', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(7)
  const team = (await post<{ id: string }>(page, '/api/directory/orgs', { parentId: null, name: `E2E 기록팀 ${tag}` }))!
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 기록 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  const plan = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '팀', seatTotal: 4, unitPrice: '12000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  const who = (await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-rec-${tag}@example.com`, name: `기록 ${tag}`, orgId: team.id, jobRoleId: null }))!
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `rec-${tag}`,
  })

  await page.setViewportSize({ width: 1280, height: 1000 })
  const trend = () => page.locator('.fin-page__card').filter({ has: page.locator('.fin-stack') })
  await page.goto('/ko/finance/idle-seats')
  const before = await checkColumns(page, 12)
  // 칸마다 색 견본 없음 — 범례는 머리 한 곳
  await expect(page.locator('.fin-stack__col .fin__swatch')).toHaveCount(0)
  await expect(page.locator('.fin-stack__legend li')).toHaveText(['월 결제', '연 결제 월분'])
  if (process.env.SHOT_DIR) await trend().screenshot({ path: `${process.env.SHOT_DIR}/r147-idle-recorded-${before}.png` })
  await page.getByRole('combobox', { name: '기간' }).selectOption('3')
  await expect(page).toHaveURL(/months=3/)
  await checkColumns(page, 3)
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/ko/finance/idle-seats')
  await checkColumns(page, 12)
  if (process.env.SHOT_DIR) await trend().screenshot({ path: `${process.env.SHOT_DIR}/r147-idle-390.png` })
  await page.setViewportSize({ width: 1280, height: 1000 })

  // 대시보드 월간 비용 카드 추이(리뷰 R-337 전에는 재무 개요) · 팀별 1인당 팀 막대 — 칸마다 색 견본 없음, 범례는 카드 머리 한 줄
  await page.goto('/ko')
  const fin = page.getByRole('region', { name: '월간 비용', exact: true })
  await expect(fin.locator('.fin-stack__col .fin__swatch')).toHaveCount(0)
  await expect(fin.locator('.fin-stack__legend')).toHaveCount(0)
  await expect(fin.locator('.info-month__legend li').first()).toHaveText(/^월 결제 ₩[\d,]+$/)
  await expect(fin.locator('.fin-stack__col--none')).toHaveCount(0)
  if (process.env.SHOT_DIR) await fin.screenshot({ path: `${process.env.SHOT_DIR}/r147-dash-trend.png` })
  await page.goto(`/ko/finance/team-cost?team=${team.id}`)
  const bars = page.locator('.fin-page__card').filter({ has: page.locator('.fin-page__bars') })
  await expect(bars.locator('.fin-page__pay .fin__swatch')).toHaveCount(0)
  await expect(bars.locator('.fin-page__bars-legend li')).toHaveText(['월 결제', '연 결제 월분'])
  await expect(bars.locator('.fin-page__pay').first()).toContainText(/월 결제 ₩[\d,]+\s*연 결제 월분 ₩[\d,]+/)
  if (process.env.SHOT_DIR) await bars.screenshot({ path: `${process.env.SHOT_DIR}/r147-team-bars.png` })

  // 기록 12개월 — 테스트가 만든 플랜 하나에만 지난 11달 기록(빈 3석)을 넣는다. 서버와 같은 `.env` 의 DATABASE_URL
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const now = new Date(Date.now() + 9 * 3600_000)
    for (let k = 1; k <= 11; k++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
      const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      await db.planSeatMonth.create({ data: { planId: plan.id, softwareId: sw.id, period, seatCap: 4, seatsUsed: 1, unitPrice: '12000' as never, unitPriceMonths: 1, currency: 'KRW' } })
    }
  } finally {
    await db.$disconnect()
  }
  await page.goto('/ko/finance/idle-seats')
  expect(await checkColumns(page, 12)).toBe(12)
  await expect(page.locator('.fin-page__note .tag')).toHaveCount(0)
  if (process.env.SHOT_DIR) await trend().screenshot({ path: `${process.env.SHOT_DIR}/r147-idle-recorded-12.png` })
})
