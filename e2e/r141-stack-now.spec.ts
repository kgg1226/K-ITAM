import { expect, test, type Page } from '@playwright/test'
import { kstDay, uniqueTag } from './helpers'

/**
 * 달별 쌓인 막대의 이번 달 칸(01-structure R-141, QA 순회 2026-12-12 #1). 사이드바를 편 1280px 에서 대시보드 재무 개요 · 미사용 시트 비용의
 * 막대가 가로로 넘치지 않아 마지막 칸(이번 달)이 차트 영역 안에 있고, 390px 처럼 좁아 가로로 밀어야 하면 처음부터 이번 달 칸이 보인다.
 * 빈 DB 를 전제하지 않는다 — 막대가 그려지도록 월 결제 계약 · 빈 시트를 하나 만든다. 이름 · 메일은 지어낸 값이다.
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
  // 합계 글자 폭을 일곱 자리로 맞춘다 — 앞선 테스트가 남긴 비용에 따라 합계가 길어지면 칸 수가 아니라 금액 글자 때문에 넘친다. 여덟 자리(천만 원)
  // 이상에서 1280px 이 넘치는 것은 열린 지적 R-312 가 다룬다
  await page.locator('.fin-stack__total').evaluateAll((els) => { for (const el of els) if (el.textContent?.trim()) el.textContent = '₩1,234,567' })
  return page.locator('.fin-stack').evaluateAll((els) => els.map((el) => {
    const box = el.getBoundingClientRect()
    const now = el.querySelector('.fin-stack__col--now')!.getBoundingClientRect()
    return { overflows: el.scrollWidth > el.clientWidth + 1, inside: now.left >= box.left - 1 && now.right <= box.right + 1 }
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
  await page.close()
})

for (const path of ['/ko', '/ko/finance/idle-seats']) {
  test(`1280px — 막대가 넘치지 않고 이번 달 칸이 차트 안에 있다 (${path})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(path)
    for (const c of await nowCols(page)) expect(c).toEqual({ overflows: false, inside: true })
    if (process.env.SHOT_DIR) await page.locator('.fin-stack').first().screenshot({ path: `${process.env.SHOT_DIR}/r141-${path === '/ko' ? 'dash' : 'idle'}-1280.png` })
  })

  test(`390px — 가로로 밀어야 하면 처음부터 이번 달 칸이 보인다 (${path})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    for (const c of await nowCols(page)) expect(c).toEqual({ overflows: true, inside: true })
    if (process.env.SHOT_DIR) await page.locator('.fin-stack').first().screenshot({ path: `${process.env.SHOT_DIR}/r141-${path === '/ko' ? 'dash' : 'idle'}-390.png` })
  })
}
