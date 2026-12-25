import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-212 — 재무 상세 화면 글 줄이기(03-decisions 13-247 ①, screens 7행 "화면 글"). R-182 ~ R-186 이 걷지 않은 재무 상세에서
 * 머리 설명 · 정의 상자 · 조작 안내 · 그래프 아래 주석이 없고, 정의는 그래프 · 열 제목의 `title` 로만 남는다.
 * - 팀별 1인당 · 갱신 예정 · 하드웨어 · 내년 예상 네 화면(갱신 예정은 13-247 "전체적용" 으로 함께).
 * - 내년 예상의 셈 한 줄(13-222 ⑦)은 남고, 하드웨어 처분 손실은 값 한 줄 "처분 손실 올해 ₩n · n대" 로 남는다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 팀 · 분류로 거른다. 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */

async function send<T>(page: Page, method: 'post' | 'put', url: string, data: unknown): Promise<T | null> {
  const res = await page.request[method](url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null }

/** 화면에 없어야 할 글 — 머리 설명 · 정의 상자 · 조작 안내 · 주석(13-247 ①) */
const GONE: Record<string, string[]> = {
  team: ['팀에 할당된 소프트웨어 월간 비용 합을', '소속 변경 기록이 없어', '팀을 누르면', '팀 인원 × 1인당 비용입니다'],
  renewals: ['언제 · 어떤 소프트웨어에', '선은 그달까지', '외화 계약은 갱신일 환율을', '줄을 누르면'],
  hardware: ['교체 시점', '빠지는 자산', '관리용 추정치입니다', '분류를 누르면', '분류에 내용연수를, 자산에'],
  forecast: ['예상 인상률을 정하는 순서', '관리자 값이 있으면', '줄을 누르면', '막대 끝 금액이'],
}

async function noneOf(page: Page, texts: string[]) {
  for (const t of texts) await expect(page.locator('main').getByText(t, { exact: false }), t).toHaveCount(0)
}

test('재무 상세 네 화면 — 설명 · 안내 문장이 없고 정의는 제목 title 로만 (R-212)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  await page.setViewportSize({ width: 1280, height: 1000 })

  // 팀 · 단가 플랜(상한 5 · 2명) · 연간 계약(50일 뒤 갱신)
  const team = (await send<{ id: string }>(page, 'post', '/api/directory/orgs', { parentId: null, name: `예시 재무팀 ${tag}` }))!
  const sw = (await send<{ id: string }>(page, 'post', '/api/account/software', { name: `Pixelwave 재무 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  const plan = (await send<{ id: string }>(page, 'post', '/api/account/plans', {
    softwareId: sw.id, name: '팀', seatTotal: 5, unitPrice: '12000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  for (let i = 0; i < 2; i++) {
    const who = (await send<{ id: string }>(page, 'post', '/api/directory/people', {
      email: `e2e-r212-${tag}-${i}@example.com`, name: `예시 재무 ${tag} ${i}`, orgId: team.id, jobRoleId: null,
    }))!
    await send(page, 'post', '/api/account/accounts', {
      softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
      loginId: `r212-${tag}-${i}`,
    })
  }
  await send(page, 'post', '/api/cost/contracts', {
    name: `예시 연간 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1440000', currency: 'KRW',
    startDate: kstDay({ days: -315 }), endDate: kstDay({ days: 50 }), renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })

  // ── 팀별 1인당 ──
  await page.goto(`/ko/finance/team-cost?team=${team.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('팀별 1인당 소프트웨어 월간 비용')
  await expect(page.locator('.page-head__text > p')).toHaveCount(0)
  await expect(page.locator('#fin-team-chart')).toHaveAttribute('title', /나눈 값입니다\. 소속 변경 기록이 없어 지난달도 지금 소속으로 계산합니다/)
  await expect(page.locator('#fin-team-bars')).toHaveAttribute('title', /팀 인원 × 1인당 비용입니다/)
  await noneOf(page, GONE.team!)
  // 팀 이름은 그대로 링크 — 안내 문장 없이 링크 모양으로 알린다
  await expect(page.locator('.fin-page__table').getByRole('link', { name: `예시 재무팀 ${tag}` })).toBeVisible()
  await shot(page, 'r212-team-cost-light-1280')

  // ── 갱신 예정 ──
  await page.goto('/ko/finance/renewals')
  await expect(page.locator('.page-head__text > p')).toHaveCount(0)
  await expect(page.locator('#fin-renew-chart')).toHaveAttribute('title', /선은 그달까지 나갈 갱신 금액의 누계입니다/)
  await noneOf(page, GONE.renewals!)
  await expect(page.locator('.fin-page__table tbody tr').filter({ hasText: `Pixelwave 재무 ${tag}` })).toHaveCount(1)
  await shot(page, 'r212-renewals-light-1280')

  // ── 내년 예상 — 셈 한 줄(13-222 ⑦)은 남는다 ──
  await page.goto('/ko/finance/forecast')
  await expect(page.getByText('올해 금액(월간 비용 × 12, 지금 시트 수)에 예상 인상률을 곱했습니다.', { exact: false })).toBeVisible()
  await noneOf(page, GONE.forecast!)
  await expect(page.locator('.fin-page__table thead th', { hasText: '인상률 근거' })).toHaveAttribute('title', /관리자 값이 있으면 그 값을 씁니다/)
  const fcRow = page.locator('.fin-page__table tbody tr').filter({ hasText: `Pixelwave 재무 ${tag}` })
  await expect(fcRow).toHaveCount(1)
  if (await page.locator('#fin-forecast-bars').count()) await expect(page.locator('#fin-forecast-bars')).toHaveAttribute('title', /막대 끝 금액이 내년 예상 금액입니다/)
  await shot(page, 'r212-forecast-light-1280')

  // ── 하드웨어 — 자기 대분류(내용연수 4년) · 자산 하나(구매가 · 취득일) ──
  const top = (await send<{ id: string; version: number }>(page, 'post', '/api/classification/classes', { parentId: null, name: `예시 장비 ${tag}`, code: await unusedClassCode(page, 'Q') }))!
  const life = await page.request.patch(`/api/classification/classes/${top.id}`, { data: { version: top.version, usefulLifeYears: 4 } })
  expect(life.status(), await life.text()).toBeLessThan(300)
  const asset = (await send<{ id: string }>(page, 'post', '/api/lifecycle/assets', { ...blank, name: `예시 노트북 ${tag}`, classId: top.id, eolUntil: null }))!
  const a = await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json() as { version: number }
  await send(page, 'put', `/api/cost/assets/${asset.id}/purchase`, { version: a.version, purchasePrice: '2400000', purchasedAt: kstDay({ months: -6 }) })
  await page.goto(`/ko/finance/hardware?category=${top.id}`)
  await expect(page.locator('#fin-residual')).toHaveAttribute('title', /정액법.*관리용 추정치/)
  await expect(page.locator('#fin-repl')).toHaveAttribute('title', /구매가 합입니다/)
  await noneOf(page, GONE.hardware!)
  const loss = page.locator('.fin-page__loss')
  await expect(loss).toHaveText(/^처분 손실 (올해 ₩[\d,]+|\d{4}년) · \d+대$/)
  await expect(loss.locator('span')).toHaveAttribute('title', /파손 · 분실로 폐기한 자산에 남아 있던 잔존가입니다/)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r212-hardware-light-1280')

  // 390px — 문서 폭 = 화면 폭
  await page.setViewportSize({ width: 390, height: 844 })
  for (const url of [`/ko/finance/team-cost?team=${team.id}`, '/ko/finance/forecast', `/ko/finance/hardware?category=${top.id}`]) {
    await page.goto(url)
    expect(await overflowsX(page), url).toBe(false)
  }
  await shot(page, 'r212-hardware-light-390')
  expect(errors).toEqual([])
})
