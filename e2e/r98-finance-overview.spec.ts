import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag } from './helpers'

/**
 * 대시보드 월간 비용 카드 · 미사용 시트 축소 권고 · 비교 탭 산출 근거(01-structure R-98 → R-337 · 03-decisions 13-393 ①, screens "대시보드" 카드 배치).
 * 재무 개요와 이번 달에 셀 비용은 대시보드에서 삭제했다 — 추이는 월간 비용 카드의 누적 막대, 축소 권고는 미사용 시트 화면, 계약별 표는 비교 탭의 접은 줄.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 줄만 본다. 사람 이름 · 메일은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r337/).
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

test('월간 비용 카드 누적 막대 · 범례 합 · 카드 배치, 미사용 시트 축소 권고, 비교 탭 산출 근거 (R-98 · R-337)', async ({ page }) => {
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 재무 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  // 월 결제(계약 없음) 단가 플랜 — 상한 4 · 1명 → 빈 3석
  const plan = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '팀', seatTotal: 4, unitPrice: '15000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  const who = (await post<{ id: string }>(page, '/api/directory/people', {
    email: `e2e-fin-${tag}@example.com`, name: `재무 ${tag}`, orgId: null, jobRoleId: null,
  }))!
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
    loginId: `fin-${tag}`,
  })
  // 다른 소프트웨어의 연간 계약 — 40일 뒤 갱신
  const other = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 재무 갱신 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  const renew = kstDay({ days: 40 })
  await post(page, '/api/cost/contracts', {
    name: `E2E 재무 연간 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '2400000', currency: 'KRW',
    startDate: kstDay({ days: -300 }), endDate: renew, renewDate: null, autoRenew: false, softwareIds: [other.id],
  })

  // 하드웨어 자산 카드의 도넛 — 5대 미만이면 숫자만 그린다. 재고 넷 · 사용 중 하나
  const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  for (const i of [1, 2, 3, 4]) await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 재무 재고 ${i} ${tag}`, classId: null })
  const used = (await post<{ id: string }>(page, '/api/lifecycle/assets', { ...blank, name: `E2E 재무 노트북 ${tag}`, classId: null }))!
  await post(page, `/api/lifecycle/assets/${used.id}/action`, { action: 'ASSIGN', holderId: who.id })

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko')
  await expect(page.getByRole('region', { name: '재무 개요' })).toHaveCount(0)
  await expect(page.locator('.month-share')).toHaveCount(0)
  const card = page.getByRole('region', { name: '월간 비용' })
  // 쌓인 막대 12달(13-211) — 막대 위 합계는 "₩n.n만"(13-380), 칸마다 색 견본 · 이름은 없다. 머리 범례는 카드 범례 한 줄이 대신한다
  const cols = card.locator('.fin-stack__col')
  await expect(cols).toHaveCount(12)
  await expect(card.locator('.fin-stack__legend')).toHaveCount(0)
  await expect(cols.last().locator('.fin-stack__total')).toHaveText(/^₩(0|[\d,]+\.\d만)$/)
  expect(await cols.last().locator('.fin-stack__total').evaluate((el) => getComputedStyle(el).fontWeight)).toBe('700')
  expect(await cols.first().locator('.fin-stack__total').evaluate((el) => getComputedStyle(el).fontWeight)).not.toBe('700')
  // 구간별 금액 · 전월 대비는 칸의 title(첫 달은 전월 대비가 없다)
  await expect(cols.last()).toHaveAttribute('title', /^\d{4}\/\d{2} ₩[\d,]+ · 월 결제 ₩[\d,]+ · 연 결제 월분 ₩[\d,]+ · 하드웨어 감가상각 ₩[\d,]+ · 지난달 대비 /)
  await expect(cols.first()).not.toHaveAttribute('title', /지난달 대비/)
  // 범례 한 줄 — 세 구분의 이번 달 금액, 합 = 큰 금액(원 단위)
  const legend = card.locator('.info-month__legend li')
  await expect(legend).toHaveCount(3)
  const texts = await legend.allInnerTexts()
  expect(texts.map((x) => x.replace(/ ₩[\d,]+$/, ''))).toEqual(['월 결제', '연 결제 월분', '하드웨어 감가상각'])
  const krw = (x: string) => Number(x.replace(/[^\d-]/g, ''))
  expect(texts.reduce((s, x) => s + krw(x.slice(x.indexOf('₩'))), 0)).toBe(krw(await card.locator('.info-card__big').innerText()))
  // 구성 비율 막대는 없다
  await expect(card.locator('.info-bar')).toHaveCount(0)
  // 카드 배치 — 월간 비용(전체 너비) → 하드웨어 자산 · 시트 사용(절반씩, 같은 줄) → 내년 예상(전체 너비)
  const box = async (name: string) => (await page.getByRole('region', { name, exact: true }).boundingBox())!
  const [m, hw, seat, fc] = [await box('월간 비용'), await box('하드웨어 자산'), await box('시트 사용'), await box('내년 소프트웨어 예상 비용')]
  expect(hw.y).toBeGreaterThan(m.y + m.height)
  expect(Math.abs(hw.y - seat.y)).toBeLessThan(1)
  expect(Math.abs(hw.width - seat.width)).toBeLessThan(2)
  expect(Math.abs(m.width - fc.width)).toBeLessThan(1)
  expect(m.width).toBeGreaterThan(hw.width * 2)
  expect(fc.y).toBeGreaterThan(hw.y + hw.height)
  // 내년 예상 카드의 두 막대가 색으로 그려진다(막대 색 스타일 .info-bar__seg--n 을 지우지 않았는지)
  for (const bar of await page.getByRole('region', { name: '내년 소프트웨어 예상 비용', exact: true }).locator('.info-forecast__bar').all()) {
    expect(await bar.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  }
  // 하드웨어 범례는 1280px 에서 도넛 옆
  const ring = (await page.locator('.hw-donut__ring').boundingBox())!
  const hwLegend = (await page.locator('.hw-donut__legend').boundingBox())!
  expect(hwLegend.x).toBeGreaterThan(ring.x + ring.width)
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/r337-month-light.png` })

  // 1024px · 390px — 하드웨어 범례는 도넛 아래, 문서 폭 = 화면 폭
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko')
    const r = (await page.locator('.hw-donut__ring').boundingBox())!
    const l = (await page.locator('.hw-donut__legend').boundingBox())!
    expect(l.y, `${width}px 범례가 도넛 아래`).toBeGreaterThan(r.y + r.height)
    expect(await overflowsX(page), `${width}px 문서 폭 = 화면 폭`).toBe(false)
  }

  // 미사용 시트 화면 — "이번 달 미사용 비용" 카드의 축소 권고(13-182 · 13-393 ①). 계약 없는 단가 플랜은 월 결제 줄에 "이름 n시트 · 매월 ₩x"
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/finance/idle-seats')
  const now = page.getByRole('region', { name: '이번 달 미사용 비용' })
  await expect(now.locator('.idle-cuts__head--monthly')).toHaveText('축소 권고(월 결제)')
  // 같은 DB 에 앞선 실행의 플랜이 남아 있을 수 있다 — 금액 큰 순 셋과 "그 외 n개" 꼴만 본다
  await expect(now.locator('.idle-cuts p').first()).toHaveText(/^축소 권고\(월 결제\) .+ \d+시트 · 매월 ₩[\d,]+( · .+ \d+시트 · 매월 ₩[\d,]+){0,2}( · 그 외 \d+개)?$/)
  expect(await now.locator('.idle-cuts p').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('13px')
  expect(await now.locator('.idle-cuts p').count()).toBeLessThanOrEqual(2)

  // 비교 탭 — 예전 대시보드의 두 카드(13-186)와 접은 "이번 달 비용의 산출 근거 n건"
  await page.goto('/ko/costs?tab=compare')
  await expect(page.locator('nav.tabs').getByRole('link', { name: '비교' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: '소프트웨어 비용' })).toBeVisible()
  await expect(page.getByRole('region', { name: '하드웨어 비용' })).toBeVisible()
  const basis = page.locator('details.month-basis')
  await expect(basis.locator('summary')).toHaveText(/^이번 달 비용의 산출 근거 \d+건$/)
  await expect(basis).not.toHaveAttribute('open', '')
  await expect(basis.locator('.month-share__table')).toBeHidden()
  if (process.env.SHOT_DIR) await page.locator('.costs').screenshot({ path: `${process.env.SHOT_DIR}/r337-compare-closed.png` })
  await basis.locator('summary').click()
  await expect(basis.locator('.month-share__table')).toBeVisible()
  await expect(basis.getByRole('region', { name: /^이번 달 비용의 산출 근거/ })).toBeVisible()
  if (process.env.SHOT_DIR) await page.locator('.costs').screenshot({ path: `${process.env.SHOT_DIR}/r337-compare-open.png` })
})
