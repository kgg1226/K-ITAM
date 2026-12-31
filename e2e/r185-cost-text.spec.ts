import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-185 — 비용 · 계약과 소프트웨어 미사용 시트 비용 글 줄이기(03-decisions 13-247, design-system v3.9 "화면 글",
 * `docs/design/mockup/text-min-1217/README.md` "비용 · 계약" · "소프트웨어 미사용 시트 비용").
 * - 비용 · 계약: 머리 설명이 없고, 숫자 카드 정의 셋은 카드 제목의 `title` 로만. "관리용 월간 비용의 n%" 는 남는다.
 * - 미사용 시트 비용: 머리 설명 · "색 칸은 ~" · 추이 아래 이번 달 목록 · 표 아래 기록 방식 주석이 없고, "정리 권고" 태그는 표의 그 플랜 줄
 *   이름 바로 뒤에 있다. 추이는 막대 위 합계와 머리 범례 한 번, "기록 시작 후 n개월분" 태그는 그대로.
 * 지난달 기록은 r157 과 같이 서버와 같은 `.env` 의 DATABASE_URL 로 이 테스트가 만든 플랜에만 넣는다. 이름은 지어낸 값, 메일은 example.com.
 * 값이 적을 때는 **빈 테스트 DB 에서만** — `E2E_EMPTY_DB=1`. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r185/).
 */

const COST_GONE = ['결제한 금액의 합이고', '회계 전표와 맞추는', '그 달에 실제로 나간 돈', '계약 금액을 기간으로 나눈 관리용 숫자', '환산액 중 한 번만 나가는 비용']
const IDLE_GONE = ['사놓고 할당하지 않은 시트가', '색 칸은 사용', '매달 말 플랜별 시트 수를', '줄을 누르면 그 플랜의 계정 목록으로']
const HELPS: [string, string][] = [
  ['실제 지출', '그 달에 실제로 나간 돈. 환불은 음수로 빠집니다.'],
  ['관리용 월간 비용', '계약 금액을 기간으로 나눈 관리용 숫자.'],
  ['일회성 비용', '환산액 중 한 번만 나가는 비용.'],
]

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

/** 단가 플랜 하나 — 상한 cap 에 used 명 */
async function plan(page: Page, tag: string, name: string, cap: number, used: number, unit: string) {
  const sw = await post(page, '/api/account/software', { name: `예시 ${name} ${tag}`, vendor: null, type: 'SAAS', note: null })
  const p = await post(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: cap, unitPrice: unit, unitPriceMonths: 1, currency: 'KRW', order: 1 })
  for (let i = 0; i < used; i++) {
    const who = await post(page, '/api/directory/people', { email: `e2e-r185-${tag}-${name.length}${i}@example.com`, name: `예시 ${name} 사용자 ${tag} ${i}`, orgId: null, jobRoleId: null })
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId: p.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r185-${tag}-${name.length}${i}`,
    })
  }
  return { sw: sw.id, plan: p.id, label: `예시 ${name} ${tag} · 기본` }
}

/** 지난 n달 기록 — 테스트가 만든 플랜에만(r157 과 같은 길) */
async function history(sw: string, planId: string, months: number, cap: number, used: number, unit: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const now = new Date(Date.now() + 9 * 3600_000)
    for (let k = 1; k <= months; k++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
      const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      await db.planSeatMonth.create({ data: { planId, softwareId: sw, period, seatCap: cap, seatsUsed: used, unitPrice: unit as never, unitPriceMonths: 1, currency: 'KRW' } })
    }
  } finally {
    await db.$disconnect()
  }
}

async function checkCost(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: '월별 비용', exact: true })).toBeVisible()
  for (const text of COST_GONE) await expect(page.locator('main').getByText(text, { exact: false }), text).toHaveCount(0)
  await expect(page.locator('main .page-head p')).toHaveCount(0)
  for (const [name, help] of HELPS) {
    await expect(page.locator('.cost-figs h2', { hasText: name }).first()).toHaveAttribute('title', help)
  }
}

for (const width of [1280, 390]) {
  test(`비용 · 계약 · 미사용 시트 비용 — 뺀 글이 없고 값 · 태그는 그대로 — ${width}px (R-185)`, async ({ page }) => {
    test.setTimeout(150_000)
    const errors = watchErrors(page)
    const tag = uniqueTag(5)
    const a = await plan(page, tag, '화상 도구', 4, 1, '12000')
    await history(a.sw, a.plan, 3, 4, 1, '12000')
    await page.setViewportSize({ width, height: 1000 })

    await page.goto('/ko/costs')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await checkCost(page)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r185-costs-light-${width}`)

    await page.goto('/ko/finance/idle-seats')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    const main = page.locator('main')
    for (const text of IDLE_GONE) await expect(main.getByText(text, { exact: false }), text).toHaveCount(0)
    await expect(page.locator('main .page-head p')).toHaveCount(0)
    await expect(page.getByRole('list', { name: '이번 달 플랜별 미사용 비용' })).toHaveCount(0)
    // 이번 달 금액은 위 카드에, 정리 권고는 표의 그 플랜 줄 이름 바로 뒤에(금액 칸이 아님)
    await expect(page.getByRole('region', { name: '이번 달 미사용 비용', exact: true }).locator('.info-card__big')).toHaveText(/^₩[1-9][\d,]*$/)
    const row = page.locator('.fin-page__table tbody tr').filter({ hasText: a.label })
    await expect(row.locator('th .tag--warn')).toHaveText('정리 권고')
    await expect(row.locator('td .tag')).toHaveCount(0)
    // 추이 — 범례는 머리 한 번, 칸마다 이름 · 금액 없음
    await expect(page.locator('.fin-stack__legend li')).toHaveText(['월 결제', '연 결제 월분'])
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r185-idle-light-${width}`)
    expect(errors).toEqual([])
  })
}

test('값이 적을 때 — 빈 DB 에서도 뺀 글이 없다 (R-185, 빈 DB)', async ({ page }) => {
  test.skip(!process.env.E2E_EMPTY_DB, '빈 테스트 DB(E2E_EMPTY_DB=1)에서만')
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/costs')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await checkCost(page)
  await shot(page, 'r185-costs-empty-light-1280')
  await page.goto('/ko/finance/idle-seats')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  for (const text of IDLE_GONE) await expect(page.locator('main').getByText(text, { exact: false }), text).toHaveCount(0)
  await shot(page, 'r185-idle-empty-light-1280')
  expect(errors).toEqual([])
})
