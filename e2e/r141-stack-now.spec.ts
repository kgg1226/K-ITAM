import { expect, test, type Page } from '@playwright/test'
import { kstDay, uniqueTag } from './helpers'

/**
 * 달별 쌓인 막대의 이번 달 칸(01-structure R-141, QA 순회 2026-12-12 #1). 사이드바를 편 1280px 에서 대시보드 월간 비용 카드(리뷰 R-337 전에는 재무 개요) · 미사용 시트 비용의
 * 막대가 가로로 넘치지 않아 마지막 칸(이번 달)이 차트 영역 안에 있고, 390px 처럼 좁아 가로로 밀어야 하면 처음부터 이번 달 칸이 보인다.
 * 빈 DB 를 전제하지 않는다 — 막대가 그려지도록 월 결제 계약 · 빈 시트를 하나 만든다. 이름 · 메일은 지어낸 값이다.
 * 단가 플랜이 없는 소프트웨어에 아홉 자리(₩337,000,000) 월 결제 계약을 하나 더 만든다 — 합계가 1억 원을 넘어도 1280px 에서 넘치지 않고
 * 이웃 합계 글자가 2px 이상 떨어지는지 본다(리뷰 R-312 · R-313, 03-decisions 13-381). 단가 플랜에 덮인 달은 계약 금액이 아니라 시트 × 단가로
 * 세므로(03-flows 13) 단가 없는 소프트웨어에 둔다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

/** 각 막대의 마지막 칸이 차트 영역(가로로 미는 칸) 안에 보이는지 · 넘치는지 */
async function nowCols(page: Page) {
  await expect(page.locator('.fin-stack').first()).toBeVisible()
  // 합계는 만 원 단위 소수 첫째 자리(03-decisions 13-380, 리뷰 R-312)
  await expect(page.locator('.fin-stack__col--now .fin-stack__total').first()).toHaveText(/^₩(0|[\d,]+\.\d만)$/)
  return page.locator('.fin-stack').evaluateAll((els) => els.map((el) => {
    const box = el.getBoundingClientRect()
    const now = el.querySelector('.fin-stack__col--now')!.getBoundingClientRect()
    return { overflows: el.scrollWidth > el.clientWidth + 1, inside: now.left >= box.left - 1 && now.right <= box.right + 1 }
  }))
}

/** 합계 글자(글자 자체의 폭)가 차트 안에 있고 이웃끼리 떨어진 거리 — 13-381 ③ */
async function totalGaps(page: Page) {
  return page.locator('.fin-stack').evaluateAll((els) => els.map((el) => {
    const box = el.getBoundingClientRect()
    const rects = [...el.querySelectorAll('.fin-stack__col:not(.fin-stack__col--none) .fin-stack__total')].map((s) => {
      const r = document.createRange()
      r.selectNodeContents(s)
      return r.getBoundingClientRect()
    })
    return {
      exact: el.scrollWidth === el.clientWidth,
      minGap: Math.min(...rects.slice(1).map((r, i) => r.left - rects[i]!.right)),
      inside: rects.every((r) => r.left >= box.left && r.right <= box.right),
    }
  }))
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: 'e2e/.auth/state.json', baseURL: 'http://localhost:3000' })
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 이번 달 칸 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  // 월 결제 플랜 — 상한 3 · 1명 → 빈 2석
  const plan = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '월 결제', seatTotal: 3, unitPrice: '10000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  const who = (await post<{ id: string }>(page, '/api/directory/people', {
    email: `e2e-now-${tag}@example.com`, name: `이번달 ${tag}`, orgId: null, jobRoleId: null,
  }))!
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
    loginId: `now-${tag}`,
  })
  await post(page, '/api/cost/contracts', {
    name: `E2E 월간 ${tag}`, vendor: null, cycle: 'MONTHLY', amount: '30000', currency: 'KRW',
    startDate: kstDay({ months: -13 }), endDate: kstDay({ months: 11 }), renewDate: null, autoRenew: true,
    softwareIds: [sw.id], planBySoftware: { [sw.id]: plan.id },
  })
  const big = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 큰 금액 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  await post(page, '/api/cost/contracts', {
    name: `E2E 큰 금액 월간 ${tag}`, vendor: null, cycle: 'MONTHLY', amount: '337000000', currency: 'KRW',
    startDate: kstDay({ months: -13 }), endDate: kstDay({ months: 11 }), renewDate: null, autoRenew: true,
    softwareIds: [big.id], planBySoftware: {},
  })
  await page.close()
})

for (const path of ['/ko', '/ko/finance/idle-seats']) {
  test(`1280px — 막대가 넘치지 않고 이번 달 칸이 차트 안에 있다 (${path})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(path)
    // 대시보드는 beforeAll 의 아홉 자리 계약으로 이번 달 합계가 1억 원 이상이다 — 그래도 넘치지 않는다(리뷰 R-312 · R-313)
    if (path === '/ko') await expect(page.locator('.fin-stack__col--now .fin-stack__total').first()).toHaveText(/^₩\d{2},\d{3}\.\d만$/)
    for (const c of await nowCols(page)) expect(c).toEqual({ overflows: false, inside: true })
    for (const g of await totalGaps(page)) {
      expect(g.exact && g.inside, JSON.stringify(g)).toBe(true)
      if (Number.isFinite(g.minGap)) expect(g.minGap, JSON.stringify(g)).toBeGreaterThanOrEqual(2)
    }
    if (process.env.SHOT_DIR) await page.locator('.fin-stack').first().screenshot({ path: `${process.env.SHOT_DIR}/r141-${path === '/ko' ? 'dash' : 'idle'}-1280.png` })
  })

  test(`390px — 가로로 밀어야 하면 처음부터 이번 달 칸이 보인다 (${path})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    for (const c of await nowCols(page)) expect(c).toEqual({ overflows: true, inside: true })
    if (process.env.SHOT_DIR) await page.locator('.fin-stack').first().screenshot({ path: `${process.env.SHOT_DIR}/r141-${path === '/ko' ? 'dash' : 'idle'}-390.png` })
  })
}
