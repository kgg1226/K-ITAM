import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 재무 상세 — 갱신 예정 · 미사용 좌석 · 팀별 1인당(01-structure R-100 · 03-decisions 13-185 · 13-182, screens "재무 상세"). 재무 개요 두 줄과
 * 비교 탭 팀별의 "1인당 월간 비용 추이 →" 에서 들어간다. 거르기 값은 주소에 남고(새로 고침 · 뒤로 가기), 모르는 값이면 기본값. 빈 DB 를 전제하지
 * 않는다 — 자기가 만든 줄만 본다. 이름 · 메일은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r100/).
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

test('재무 상세 셋 — 개요 · 비교 탭에서 들어가고, 거르기는 주소에 남으며, 390px 문서 폭 = 화면 폭 (R-100)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const team = (await post<{ id: string }>(page, '/api/directory/orgs', { parentId: null, name: `E2E 재무팀 ${tag}` }))!
  // 단가 플랜 — 상한 5 · 2명(팀 사람) → 빈 3석
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 상세 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  const plan = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '팀', seatTotal: 5, unitPrice: '12000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  for (let i = 0; i < 2; i++) {
    const who = (await post<{ id: string }>(page, '/api/directory/people', {
      email: `e2e-finx-${tag}-${i}@example.com`, name: `상세 ${tag} ${i}`, orgId: team.id, jobRoleId: null,
    }))!
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
      loginId: `finx-${tag}-${i}`,
    })
  }
  // 같은 소프트웨어의 연간 계약 — 50일 뒤 갱신(앞으로 6개월 안)
  const renew = kstDay({ days: 50 })
  await post(page, '/api/cost/contracts', {
    name: `E2E 상세 연간 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1440000', currency: 'KRW',
    startDate: kstDay({ days: -315 }), endDate: renew, renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })

  // ── 갱신 예정 — 개요 줄 이름에서 들어간다 ──
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko')
  const fin = page.getByRole('region', { name: '재무 개요' })
  // 머리 안내 "항목을 누르면 …" 은 없다 — 줄 이름이 링크 모양(13-247, R-182)
  await expect(fin.getByText('항목을 누르면 상세 페이지로 이동합니다')).toHaveCount(0)
  await fin.getByRole('link', { name: '소프트웨어 라이선스 갱신 예정 금액' }).click()
  await expect(page).toHaveURL(/\/ko\/finance\/renewals$/)
  await expect(page.getByRole('heading', { level: 1, name: '소프트웨어 라이선스 갱신 예정 금액' })).toBeVisible()
  const row = page.locator('.fin-page__table tbody tr').filter({ hasText: `E2E 상세 ${tag}` })
  await expect(row).toHaveCount(1)
  await expect(row.locator('td').first()).toHaveText(renew.replaceAll('-', '/'))
  await expect(row).toContainText(`E2E 재무팀 ${tag} · 2시트`)
  await expect(row).toContainText('₩1,440,000')
  // 누계 꺾은선 — 이번 달부터 12개월 뒤 전날이 든 달까지(12 · 13 달)
  expect([12, 13]).toContain(await page.locator('.fin__months li').count())
  await expect(page.locator('.fin-page__head')).toContainText('합계')
  // 기간 6개월 — 주소에 남고, 새로 고침 · 뒤로 가기에 남는다
  await page.getByRole('combobox', { name: '기간' }).selectOption('6m')
  await expect(page).toHaveURL(/range=6m/)
  await page.reload()
  await expect(page.getByRole('combobox', { name: '기간' })).toHaveValue('6m')
  await expect(row).toHaveCount(1)
  await page.getByRole('combobox', { name: '구분' }).selectOption('fx')
  await expect(page).toHaveURL(/currency=fx/)
  await expect(row).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '구분' })).toHaveValue('all')
  // 모르는 값은 기본값
  await page.goto('/ko/finance/renewals?range=99&currency=zz')
  await expect(page.getByRole('combobox', { name: '기간' })).toHaveValue('12m')
  await expect(page.getByRole('combobox', { name: '구분' })).toHaveValue('all')
  if (process.env.SHOT_DIR) {
    // 점 위 이름(13-212)이 이웃 점의 이름과 겹치지 않는지 — 1280px · 390px 캡처로 본다
    await page.locator('main').screenshot({ path: `${process.env.SHOT_DIR}/r100-renewals-light.png` })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('main').screenshot({ path: `${process.env.SHOT_DIR}/r100-renewals-390.png` })
    // 390px 에서 그래프는 칸 안에서 가로로 민다 — 오른쪽 끝(끝 점 누계와 바로 앞 달 이름, 리뷰 149)까지 밀어 한 번 더
    const chart = page.locator('.fin__chart').first()
    await chart.evaluate((el) => { el.scrollLeft = el.scrollWidth })
    await chart.screenshot({ path: `${process.env.SHOT_DIR}/r100-renewals-390-end.png` })
    await page.setViewportSize({ width: 1280, height: 720 })
  }
  // 줄을 누르면 소프트웨어 상세
  await row.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/ko/software/${sw.id}$`))

  // ── 미사용 좌석 — 개요 줄 이름에서 들어간다 ──
  await page.goto('/ko')
  await page.getByRole('region', { name: '재무 개요' }).getByRole('link', { name: '소프트웨어 미사용 시트 비용' }).click()
  await expect(page).toHaveURL(/\/ko\/finance\/idle-seats$/)
  // 플랜 카드(R-157 인포그래픽형) — 시트 격자는 같은 값을 글로도 준다, 색만으로 가르지 않는다
  const bar = page.locator('.idle-plan').filter({ hasText: `E2E 상세 ${tag} · 팀` })
  await expect(bar.getByRole('img')).toHaveAttribute('aria-label', '시트 5개 가운데 2개 사용')
  await expect(bar.locator('.idle-plan__line')).toHaveText('사용 2 · 미사용 3 · 상한 5')
  await expect(bar.locator('.idle-plan__sub')).toContainText(`E2E 재무팀 ${tag} · `)
  const idleRow = page.locator('.fin-page__table tbody tr').filter({ hasText: `E2E 상세 ${tag} · 팀` })
  await expect(idleRow.locator('td').first()).toHaveText('3시트')
  await expect(idleRow).toContainText('₩12,000')
  // 상단 요약은 누계 금액만 — 시트 수 없음(13-208). R-157 부터는 위 "미사용 비용 누계" 카드가 그 요약이다
  await expect(page.getByRole('region', { name: '미사용 비용 누계', exact: true }).locator('.info-card__big')).toHaveText(/^₩[\d,]+$/)
  await expect(page.locator('main')).not.toContainText(/지금 \d+석/)
  // 그래프 아래 목록(13-207) — 이번 달 미사용 비용과 플랜별 "n석 ₩n", 이어진 달 1개월이면 정리 권고 태그 없음
  await expect(page.locator('.fin-page__now-head')).toContainText('이번 달 미사용 비용 ₩')
  const nowItem = page.getByRole('list', { name: '이번 달 플랜별 미사용 비용' }).getByRole('listitem').filter({ hasText: `E2E 상세 ${tag} · 팀` })
  // 빈 3석 × 좌석 단가 ₩12,000 = ₩36,000 — 아래 표와 같은 셈
  await expect(nowItem).toContainText('3시트 ₩36,000')
  await expect(nowItem.getByText('정리 권고')).toHaveCount(0)
  // 월간 비용 쌓인 막대(13-211) — 12달. 칸마다 이름 · 금액은 없고 범례는 머리 한 번(13-247 ③, R-182)
  const idleCols = page.locator('.fin-stack__col')
  await expect(idleCols).toHaveCount(12)
  await expect(page.locator('.fin-stack__legend li')).toHaveText(['월 결제', '연 결제 월분'])
  await page.getByRole('combobox', { name: '기간' }).selectOption('3')
  await expect(page).toHaveURL(/months=3/)
  await page.reload()
  await expect(page.getByRole('combobox', { name: '기간' })).toHaveValue('3')
  if (process.env.SHOT_DIR) await page.locator('main').screenshot({ path: `${process.env.SHOT_DIR}/r100-idle-light.png` })
  // 줄을 누르면 소프트웨어 상세의 그 플랜 칩
  await idleRow.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/ko/software/${sw.id}\\?plan=${plan.id}$`))

  // ── 팀별 1인당 — 비교 탭 팀별 머리에서 들어간다 ──
  await page.goto('/ko/costs?tab=compare')
  const card = page.getByRole('region', { name: '소프트웨어 비용' })
  await card.getByRole('tab', { name: '팀별' }).click()
  await card.getByRole('link', { name: '1인당 월간 비용 추이' }).click()
  await expect(page).toHaveURL(/\/ko\/finance\/team-cost$/)
  await page.getByRole('combobox', { name: '팀' }).selectOption(team.id)
  await expect(page).toHaveURL(new RegExp(`team=${team.id}`))
  const teamRow = page.locator('.fin-page__table tbody tr')
  await expect(teamRow).toHaveCount(1)
  await expect(teamRow.locator('th')).toHaveText(`E2E 재무팀 ${tag}`)
  await expect(teamRow.locator('td').first()).toHaveText('2명')
  // 이번 달 팀 막대의 두 칸(13-211) — 칸 이름과 금액을 글로
  await expect(page.locator('.fin-page__pay').first()).toContainText(/월 결제 ₩[\d,]+/)
  await expect(page.locator('.fin-page__pay').first()).toContainText(/연 결제 월분 ₩[\d,]+/)
  // 기본 기간 3개월 — 달 칸 셋 + 전월 대비
  await expect(page.locator('.fin-page__table thead th')).toHaveCount(2 + 3 + 1)
  await expect(page.getByText('지금 소속', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '기간' }).selectOption('6')
  await expect(page).toHaveURL(/months=6/)
  await expect(page.locator('.fin-page__table thead th')).toHaveCount(2 + 6 + 1)
  await page.goto(`/ko/finance/team-cost?team=${team.id}&months=7`)
  await expect(page.getByRole('combobox', { name: '기간' })).toHaveValue('3')
  if (process.env.SHOT_DIR) await page.locator('main').screenshot({ path: `${process.env.SHOT_DIR}/r100-team-light.png` })
  // 팀을 누르면 비교 탭 — 소프트웨어 비용 카드의 "팀별" 이 1인당 큰 순으로 그 팀을 실은 채(13-204 ③, 리뷰 R-114)
  await page.locator('.fin-page__table tbody th').getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/ko/costs\\?tab=compare&card=team&sort=perHead&team=${team.id}$`))
  await expect(page.getByRole('region', { name: '소프트웨어 비용' }).getByRole('tab', { name: '팀별' })).toHaveAttribute('aria-selected', 'true')

  // ── 좁은 폭 — 표가 줄마다 카드로 쌓이고 문서 폭 = 화면 폭 ──
  await page.setViewportSize({ width: 390, height: 900 })
  for (const url of ['/ko/finance/renewals', '/ko/finance/idle-seats', `/ko/finance/team-cost?team=${team.id}`]) {
    await page.goto(url)
    await expect(page.locator('.fin-page__table thead')).toBeHidden()
    expect(await overflowsX(page), `${url} 390px 문서 폭 = 화면 폭`).toBe(false)
  }
  expect(errors).toEqual([])
})
