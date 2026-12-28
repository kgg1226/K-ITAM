import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag } from './helpers'

/**
 * 대시보드 재무 개요(01-structure R-98 · 03-decisions 13-185 · 13-186 · 13-182, screens "대시보드" 재무 개요). 전체 월 비용 추이(12개월),
 * 줄 둘(갱신 예정 · 미사용 좌석). 두 비용 카드는 비용·계약 화면의 "비교" 탭. 빈 DB 를 전제하지 않는다 — 자기가 만든 줄만 본다.
 * 사람 이름 · 메일은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r98/).
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

test('재무 개요 — 추이 12개월 · 갱신 예정 · 미사용 시트 결제 주기 나눔, 390px 에서 줄이 카드로 쌓이고 문서 폭 = 화면 폭 (R-98)', async ({ page }) => {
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

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko')
  const fin = page.getByRole('region', { name: '재무 개요' })
  // 쌓인 막대 12달(13-211) — 막대 위 합계 · 아래 전월 대비만, 범례는 머리 한 번(13-247 ③, R-182). 첫 달은 "기준"
  const cols = fin.locator('.fin-stack__col')
  await expect(cols).toHaveCount(12)
  await expect(cols.first()).toContainText('기준')
  await expect(fin.locator('.fin-stack__legend li')).toHaveText(['월 결제', '연 결제 월분', '하드웨어 감가상각'])
  await expect(cols.last().locator('.fin-stack__total')).toHaveText(/^₩(0|[\d,]+\.\d만)$/)
  await expect(cols.last()).not.toContainText('월 결제')
  await expect(fin.locator('.fin__head')).toContainText('전월 대비')
  // 머리 줄의 비교는 전월 대비 하나뿐(03-decisions 13-200, 리뷰 R-113)
  expect(((await fin.locator('.fin__head').innerText()).match(/대비/g) ?? []).length).toBe(1)
  const renewRow = fin.locator('tbody tr').filter({ hasText: '소프트웨어 라이선스 갱신 예정 금액' })
  await expect(renewRow.locator('.fin__itemsub')).toHaveText(/^앞으로 12개월 · \d+건$/)
  await expect(renewRow.locator('td.num')).toHaveText(/^₩[\d,]+$/)
  // 막대의 작은 칸은 이름이 잘린다 — 칸마다 이름 · 금액을 범례 글로 적는다(색만으로 가르지 않는다, 리뷰 143)
  const segs = renewRow.locator('.fin__bar .fin__seg')
  const legend = renewRow.getByRole('list', { name: '소프트웨어 라이선스 갱신 예정 금액' }).getByRole('listitem')
  await expect(legend).toHaveCount(await segs.count())
  for (const text of await legend.allInnerTexts()) expect(text).toMatch(/\S[\s\S]*\s₩[\d,]+$/)
  const idleRow = fin.locator('tbody tr').filter({ hasText: '소프트웨어 미사용 시트 비용' })
  // 사용 · 미사용 두 칸은 글이 잘리지 않는다(리뷰 143)
  for (const seg of await idleRow.locator('.fin__seg').all()) {
    expect(await seg.evaluate((el) => el.scrollWidth <= el.clientWidth), await seg.innerText()).toBe(true)
  }
  await expect(idleRow.locator('.fin__itemsub')).toHaveText(/^누계 · 플랜 \d+개$/)
  // 결제 주기 나눔(13-182) — 계약 없는 단가 플랜은 월 결제 줄에 "이름 n석 · 매월 ₩x"
  await expect(idleRow.locator('.fin__cut--monthly')).toHaveText('축소 권고(월 결제)')
  await expect(idleRow).toContainText(`E2E 재무 ${tag} · 팀 3시트 · 매월 ₩45,000`)
  // 줄 넷 모두 이름이 상세로 가는 링크다 — 갱신 예정 · 미사용 시트(R-100) · 하드웨어(R-99) · 내년 예상(R-101)
  await expect(fin.getByRole('link')).toHaveCount(4)
  await expect(fin.locator('tbody tr')).toHaveCount(4)
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await fin.screenshot({ path: `${process.env.SHOT_DIR}/r98-overview-light.png` })

  // 어두운 화면 — 테마는 사람의 설정(쿠키 → <html data-theme>)이라 이 쪽만 그 값으로 바꿔 찍는다(설정을 건드리지 않는다)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  if (process.env.SHOT_DIR) await fin.screenshot({ path: `${process.env.SHOT_DIR}/r98-overview-dark.png` })

  // 좁은 폭 — 줄마다 카드로 쌓인다(머리 줄이 숨고 금액 칸 앞에 칸 이름)
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/ko')
  const narrow = page.getByRole('region', { name: '재무 개요' })
  await expect(narrow.locator('thead')).toBeHidden()
  expect(await overflowsX(page), '390px 문서 폭 = 화면 폭').toBe(false)
  if (process.env.SHOT_DIR) await narrow.screenshot({ path: `${process.env.SHOT_DIR}/r98-overview-390.png` })

  // 비교 탭 — 예전 대시보드의 두 카드(13-186)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/costs?tab=compare')
  await expect(page.getByRole('navigation', { name: '비용 보기' }).getByRole('link', { name: '비교' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: '소프트웨어 비용' })).toBeVisible()
  await expect(page.getByRole('region', { name: '하드웨어 비용' })).toBeVisible()
  await expect(page.locator('.month-share')).toHaveCount(0) // 이번 달에 셀 비용 표는 대시보드에 남는다
  if (process.env.SHOT_DIR) await page.locator('.costs').screenshot({ path: `${process.env.SHOT_DIR}/r98-compare-light.png` })
})
