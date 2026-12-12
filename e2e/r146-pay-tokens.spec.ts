import { expect, test, type Page } from '@playwright/test'
import { kstDay, uniqueTag } from './helpers'

/**
 * 월간 비용 쌓인 막대의 결제 주기 색(01-structure R-146, QA 순회 2026-12-12 #5, design-system "차트"). 월 결제는 `--paid`, 연 결제 월분은
 * `--accrued` 로 칠한다 — 막대 · 범례 견본 · 칸 아래 견본 모두. 세 화면(대시보드 재무 개요 · 미사용 시트 비용 · 팀별 1인당)이 같은 색이고,
 * 팀 선 그래프는 범주색 그대로다. 밝은 · 어두운 둘 다 본다. 이름 · 메일은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

/** 화면의 결제 주기 칸 · 견본이 모두 그 토큰 색인지, 범주색 1 · 2 칸이 쌓인 막대에 남지 않았는지 */
async function payColors(page: Page) {
  return page.evaluate(() => {
    const probe = (v: string) => {
      const el = document.createElement('i')
      el.style.background = `var(${v})`
      document.body.append(el)
      const c = getComputedStyle(el).backgroundColor
      el.remove()
      return c
    }
    const want = { paid: probe('--paid'), accrued: probe('--accrued') }
    const bad: string[] = []
    let count = 0
    for (const k of ['paid', 'accrued'] as const) {
      for (const el of document.querySelectorAll(`.fin-line__fill--${k}, .fin__swatch.fin-line__tone--${k}`)) {
        count++
        const c = getComputedStyle(el).backgroundColor
        if (c !== want[k]) bad.push(`${k} ${el.className} ${c}`)
      }
    }
    const left = document.querySelectorAll('.fin-stack__seg.fin-line__fill--1, .fin-stack__seg.fin-line__fill--2, .fin-page__part.fin-line__fill--1, .fin-page__part.fin-line__fill--2').length
    return { count, bad, left, differ: want.paid !== want.accrued }
  })
}

test('월간 비용 쌓인 막대의 월 결제 · 연 결제 월분이 세 화면에서 --paid · --accrued 다 (R-146)', async ({ page }) => {
  const tag = uniqueTag(7)
  const team = (await post<{ id: string }>(page, '/api/directory/orgs', { parentId: null, name: `E2E 결제색팀 ${tag}` }))!
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 결제색 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  const plan = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '팀', seatTotal: 4, unitPrice: '12000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  const who = (await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-pay-${tag}@example.com`, name: `결제색 ${tag}`, orgId: team.id, jobRoleId: null }))!
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `pay-${tag}`,
  })
  for (const cycle of ['MONTHLY', 'ANNUAL'] as const) {
    await post(page, '/api/cost/contracts', {
      name: `E2E 결제색 ${cycle} ${tag}`, vendor: null, cycle, amount: cycle === 'MONTHLY' ? '120000' : '1440000', currency: 'KRW',
      startDate: kstDay({ months: -2 }), endDate: kstDay({ months: 10 }), renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })
  }

  await page.setViewportSize({ width: 1280, height: 1000 })
  const screens = [
    { url: '/ko', shot: 'dash', box: () => page.getByRole('region', { name: '재무 개요' }) },
    { url: '/ko/finance/idle-seats', shot: 'idle', box: () => page.locator('main') },
    { url: `/ko/finance/team-cost?team=${team.id}`, shot: 'team', box: () => page.locator('main') },
  ]
  for (const s of screens) {
    for (const theme of ['light', 'dark'] as const) {
      await page.goto(s.url)
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      const r = await payColors(page)
      expect(r.count, `${s.shot} ${theme} 결제 주기 칸 · 견본`).toBeGreaterThan(0)
      expect(r.bad, `${s.shot} ${theme}`).toEqual([])
      expect(r.left, `${s.shot} ${theme} 범주색 결제 칸`).toBe(0)
      expect(r.differ).toBe(true)
      if (s.shot === 'team') {
        // 팀 선 그래프는 범주색 그대로(범주를 나타낸다)
        await expect(page.locator('.fin-line__tone--1').first()).toBeAttached()
      }
      if (process.env.SHOT_DIR) await s.box().screenshot({ path: `${process.env.SHOT_DIR}/r146-${s.shot}-${theme}.png` })
    }
  }
})
