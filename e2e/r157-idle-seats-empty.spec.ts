import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-157 · 리뷰 209 — 미사용 시트 비용 화면의 값이 적을 때. **빈 테스트 DB(마이그레이션 · 시드만)에서만 돈다** — `E2E_EMPTY_DB=1` 일 때.
 * 이 화면은 기간이 "최근 n개월" 뿐이라 공용 테스트 DB 에서는 다른 테스트의 플랜이 늘 있어 이 상태를 만들 수 없다.
 * ① 단가 플랜이 하나도 없으면 — 위 카드 · 플랜 구획 · 그래프 없이 안내 줄 하나.
 * ② 지난달까지 미사용이 있었고 지금은 다 쓰는 플랜 하나 — 누계 카드는 그 금액(플랜 하나라 막대 없음), 이번 달 카드 ₩0 과 지난달 금액,
 *    플랜 구획은 "미사용 시트가 없습니다." 한 줄(README 화면별 판단), 이번 달 목록 줄 없음.
 * 밝은 · 어두운 × 1280 · 390px 캡처는 `SHOT_DIR` 이 있을 때만. 이름은 지어낸 값, 메일은 example.com.
 */
test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

async function eachView(page: Page, name: string, check: () => Promise<void>) {
  for (const [theme, width] of [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/ko/finance/idle-seats')
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    await check()
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r157-idle-${name}-${theme}-${width}.png`, fullPage: true })
  }
}

test('값이 적을 때 — 단가 플랜이 없으면 안내 줄, 지금 미사용이 0 이면 플랜 구획 한 줄 · 이번 달 ₩0 (R-157 · 리뷰 209)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)

  // ① 단가 플랜 없음
  await eachView(page, 'empty', async () => {
    await expect(page.locator('.fin-page__empty')).toHaveText('선택한 기간에 미사용 시트가 있었던 단가 플랜이 없습니다.')
    await expect(page.locator('.idle-figs')).toHaveCount(0)
    await expect(page.locator('.idle-plans')).toHaveCount(0)
    await expect(page.locator('.fin-stack')).toHaveCount(0)
    await expect(page.locator('.fin-page__table')).toHaveCount(0)
  })

  // ② 지난 두 달은 상한 3 · 사용 1(빈 2시트 × ₩10,000), 지금은 3명 모두 씀
  const tag = uniqueTag(5)
  const team = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 화상팀 ${tag}` })
  const sw = await post(page, '/api/account/software', { name: `예시 화상 회의 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const plan = await post(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: 3, unitPrice: '10000', unitPriceMonths: 1, currency: 'KRW', order: 1 })
  for (let i = 0; i < 3; i++) {
    const who = await post(page, '/api/directory/people', { email: `e2e-r157e-${tag}-${i}@example.com`, name: `예시 화상 사용자 ${tag} ${i}`, orgId: team.id, jobRoleId: null })
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r157e-${tag}-${i}`,
    })
  }
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const now = new Date(Date.now() + 9 * 3600_000)
    for (let k = 1; k <= 2; k++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
      const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      await db.planSeatMonth.create({ data: { planId: plan.id, softwareId: sw.id, period, seatCap: 3, seatsUsed: 1, unitPrice: '10000' as never, unitPriceMonths: 1, currency: 'KRW' } })
    }
  } finally {
    await db.$disconnect()
  }

  await eachView(page, 'sparse', async () => {
    await expect(card(page, '미사용 비용 누계').locator('.info-card__big')).toHaveText('₩40,000')
    // 플랜 하나라 막대는 큰 숫자와 같은 말 — 그리지 않는다
    await expect(card(page, '미사용 비용 누계').getByRole('img')).toHaveCount(0)
    await expect(card(page, '이번 달 미사용 비용').locator('.info-card__big')).toHaveText('₩0')
    await expect(card(page, '이번 달 미사용 비용').locator('.sw-figures__sub')).toHaveText(/^\d{4}\/\d{2} · 지난달 ₩20,000$/)
    await expect(page.locator('.idle-plans')).toHaveCount(0)
    await expect(page.getByRole('region', { name: '플랜별 시트 사용 현황' }).locator('.info-card__empty')).toHaveText('미사용 시트가 없습니다.')
    await expect(page.getByRole('list', { name: '이번 달 플랜별 미사용 비용' })).toHaveCount(0)
  })
  expect(errors).toEqual([])
})
