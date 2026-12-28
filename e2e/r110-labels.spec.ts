import { expect, test, type Page } from '@playwright/test'
import { clearDueSoon, kstDay, overflowsX, setPlanSeats, softwareNamed, uniqueTag } from './helpers'

/**
 * 애매한 표기 다듬기(01-structure R-110 · 03-decisions 13-193, screens "표기 다듬기", 기준 그림 `mockup/display-1206/Q16-Ambiguous.png`).
 * ① 플랜 요약 표의 시트 — "사용 n시트" 와 막대, 넘을 때만 "n시트 초과", 남을 때만 "미사용 n시트", 상한 숫자는 적지 않는다.
 * ② 보안 지원 종료 요약 칸 넷. ③ 곧 만료 · ④ 계약 갱신 카드는 dashboard · dashboard-cards 테스트가 본다. ⑤ 계정 표 시트 꼬리표 · 사용자 칸 두 줄.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 이름 · 메일은 지어낸 값(example.com)이다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('플랜 요약 표의 시트 — 초과 · 미사용 · 같음(꼬리표 없음) · 상한 없음, 상한 숫자는 어디에도 없다', async ({ page }) => {
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 시트 표기 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  // 넘침(상한 1 · 3명) · 남음(상한 7 · 2명) · 같음(상한 2 · 2명) · 상한 없음(1명). 상한 숫자는 7 처럼 쓰는 수와 겹치지 않게 고른다
  const plans = [['넘침', 1, 3], ['남음', 7, 2], ['같음', 2, 2], ['상한 없음', null, 1]] as const
  let n = 0
  for (const [name, seatTotal, count] of plans) {
    // 넘는 할당은 막히므로(13-223) 상한 없이 만들어 할당한 뒤 상한을 정한다 — "넘침" 은 상한을 넘겨 쓰는 기존 데이터
    const plan = (await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name, seatTotal: null, unitPrice: null, currency: null, order: ++n }))!
    for (let i = 0; i < count; i++) {
      const who = (await post<{ id: string }>(page, '/api/directory/people', {
        email: `e2e-r110-${tag}-${n}-${i}@example.com`, name: `시트표기 ${tag}-${n}-${i}`, orgId: null, jobRoleId: null,
      }))!
      await post(page, '/api/account/accounts', {
        softwareId: sw.id, planId: plan.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
        loginId: `r110-${tag}-${n}-${i}`,
      })
    }
    if (seatTotal !== null) await setPlanSeats(page, sw.id, plan.id, seatTotal)
  }

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/software/${sw.id}`)
    const summary = page.locator('.plan-summary')
    const row = (name: string) => summary.locator('tbody tr').filter({ has: page.getByRole('link', { name, exact: true }) })
    const seat = (name: string) => row(name).locator('.seat-use')

    // 칸 머리는 "시트"(분수 머리 "사용 / 상한" 이 없다)
    if (width === 1280) await expect(summary.locator('thead th').nth(1)).toHaveText('시트')

    // 넘침 — 사용 3시트, 막대 위험색, "2시트 초과". 미사용 말은 없다
    await expect(seat('넘침').locator('.seat-use__used')).toHaveText('사용 3시트')
    await expect(seat('넘침').locator('.seat-use__over')).toHaveText('2시트 초과')
    await expect(seat('넘침').locator('.seat-use__over')).toHaveClass(/tag--warn/)
    await expect(seat('넘침').locator('.seat__bar > span')).toHaveClass(/u4/)
    await expect(seat('넘침').locator('.seat-use__idle')).toHaveCount(0)
    // 남음 — 사용 2시트, "미사용 5시트", 초과 꼬리표 없음
    await expect(seat('남음').locator('.seat-use__used')).toHaveText('사용 2시트')
    await expect(seat('남음').locator('.seat-use__idle')).toHaveText('미사용 5시트')
    await expect(seat('남음').locator('.seat-use__over')).toHaveCount(0)
    // 같음 — 사용 2시트와 막대뿐, 꼬리표 없음(13-65)
    await expect(seat('같음')).toHaveText('사용 2시트')
    await expect(seat('같음').locator('.seat__bar')).toHaveCount(1)
    await expect(seat('같음').locator('.tag')).toHaveCount(0)
    // 상한 없음 — 막대 없이 "사용 1시트", "무제한" · 분수 없음
    await expect(seat('상한 없음')).toHaveText('사용 1시트')
    await expect(seat('상한 없음').locator('.seat__bar')).toHaveCount(0)

    // 상한 숫자는 시트 칸 어디에도 없다 — 분수 꼴 · "무제한" · 상한 7
    for (const name of ['넘침', '남음', '같음', '상한 없음']) {
      const text = await seat(name).innerText()
      expect(text, name).not.toMatch(/\d+\s*\/\s*\d+|무제한/)
    }
    expect(await seat('남음').innerText()).not.toContain('7')
    // 플랜 이름 옆에는 꼬리표를 두지 않는다 — 초과는 시트 칸이 말한다
    await expect(row('넘침').locator('th .tag')).toHaveCount(0)
    expect(await overflowsX(page)).toBe(false)
    if (width === 1280) await summary.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/r110-plan-summary-light-1280.png` : undefined })
  }

  // ⑤ 계정 표 — 시트 칸은 꼬리표(체크 칸 없음), 사용자 칸 둘째 줄에 메일. 바꾸기는 ⋯ 안
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/software/${sw.id}`)
  const accounts = page.locator('table.accounts')
  await expect(accounts.locator('input[aria-label="시트"]')).toHaveCount(0)
  const first = accounts.locator('tbody tr').filter({ hasText: `시트표기 ${tag}-2-0` })
  await expect(first.locator('.tag--seat')).toHaveText('시트 사용')
  await expect(first.locator('.accounts__sub')).toContainText(`e2e-r110-${tag}-2-0@example.com`)
  await first.getByRole('button', { name: /계정 더 보기$/ }).click()
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/api/account/accounts/')),
    accounts.locator('tr.accounts__more-row').getByRole('button', { name: '시트 미사용으로' }).click(),
  ])
  await expect(first.locator('.tag--quiet', { hasText: '시트 미사용' })).toHaveCount(1)
  await page.reload()
  await expect(first.locator('.tag--quiet', { hasText: '시트 미사용' })).toHaveCount(1)
  // 남음 플랜의 쓰는 시트가 하나 줄었다
  await expect(page.locator('.plan-summary tbody tr').filter({ has: page.getByRole('link', { name: '남음', exact: true }) }).locator('.seat-use__used')).toHaveText('사용 1시트')
  await first.getByRole('button', { name: /계정 더 보기$/ }).click()
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/api/account/accounts/')),
    accounts.locator('tr.accounts__more-row').getByRole('button', { name: '시트 사용으로' }).click(),
  ])
  await expect(first.locator('.tag--seat')).toHaveText('시트 사용')
  await accounts.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/r110-accounts-light-1280.png` : undefined })
  await shot(page, 'r110-software-light-1280')
})

test('보안 지원 종료 — 요약은 칸 넷(이름 위 · 값 아래), 숫자를 한 줄에 섞지 않는다', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/eol')
    const stats = page.getByRole('region', { name: '보안 지원 종료 요약' })
    await expect(stats.locator('dt')).toHaveText(['기기 교체', 'OS 업그레이드 필요', '판정 보류', '마지막 수집'])
    const dd = stats.locator('dd')
    for (let i = 0; i < 3; i++) await expect(dd.nth(i)).toHaveText(/^\d+대$/)
    await expect(dd.nth(3)).toHaveText(/^(\d{4}\/\d{2}\/\d{2}|아직 안 함)$/)
    // 판정 보류가 있으면 그 칸만 노란 바탕
    const hold = Number((await dd.nth(2).innerText()).replace('대', ''))
    await expect(stats.locator('.eol-stats__cell--hold')).toHaveCount(hold > 0 ? 1 : 0)
    // 이름이 값 위에 있다
    const dt = (await stats.locator('dt').first().boundingBox())!
    const v = (await dd.first().boundingBox())!
    expect(dt.y).toBeLessThan(v.y)
    expect(await overflowsX(page)).toBe(false)
    if (width === 1280) await shot(page, 'r110-eol-light-1280')
  }
})

test('대시보드 — 곧 만료 칸 넷(종류 태그 · "n일 남음" · 7일 안 경고색) · 갱신 일정 카드', async ({ page }) => {
  await clearDueSoon(page)
  const tag = uniqueTag(6)
  // 5일 뒤 끝나는 무상 수리(7일 안 — 경고색). 끝에 폐기해 다음 실행의 다섯 줄을 차지하지 않는다
  const res = await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E 표기 노트북 ${tag}`, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: kstDay({ days: 5 }), eolUntil: null },
  })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  // 갱신일이 사흘 지난 계약 — 곧 만료 맨 위 "3일 지남" · 갱신 카드의 "지난 갱신 n건"
  // 소프트웨어는 이름으로 다시 쓰고, 앞선 실행이 남긴 그 소프트웨어의 계약은 지운다 — 돌릴 때마다 곧 만료 줄이 쌓이지 않게(리뷰 R-104)
  const sw = await softwareNamed(page, 'E2E 표기 다듬기')
  const left = (await (await page.request.get(`/api/cost/contracts?targetId=${sw.id}&includeArchived=1`)).json()) as { id: string }[]
  for (const c of left) expect((await page.request.delete(`/api/cost/contracts/${c.id}`)).status(), '앞선 실행의 계약 지우기').toBe(204)
  await post(page, '/api/cost/contracts', {
    name: `E2E 표기 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: kstDay({ days: -360 }), endDate: kstDay({ days: 5 }), renewDate: kstDay({ days: -3 }), autoRenew: false, softwareIds: [sw.id],
  })
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko')
    const soon = page.getByRole('region', { name: '곧 만료' })
    await expect(soon.locator('thead th')).toHaveText(['종류', '대상', '날짜', '잔여일'])
    for (const row of await soon.locator('tbody tr').all()) {
      // 종류 일곱 — 반납(R-193) · 반입(R-194) · 도메인 · 인증서(R-237) · 외부 인력(R-254)이 뒤에 더해졌다
      await expect(row.locator('td').first()).toHaveText(/^(계약 갱신|무상 수리|반납|반입|도메인|인증서|외부 인력)$/)
      await expect(row.locator('td').last()).toHaveText(/^(\d+일 남음|오늘|\d+일 지남)$/)
    }
    const asset = soon.locator('tbody tr').filter({ hasText: tag }).filter({ hasText: '노트북' })
    await expect(asset.locator('td').first()).toHaveText('무상 수리')
    await expect(asset.locator('td').last()).toHaveText('5일 남음')
    await expect(asset.locator('td').last()).toHaveClass(/is-near/)
    const contract = soon.locator('tbody tr').filter({ hasText: `E2E 표기 계약 ${tag}` })
    await expect(contract.locator('td').first()).toHaveText('계약 갱신')
    await expect(contract.locator('td').last()).toHaveText('3일 지남')
    await expect(contract.locator('td').last()).toHaveClass(/is-past/)
    const card = page.getByRole('region', { name: '앞으로 12개월 갱신 일정' }).locator('.info-card__head .info-card__note')
    await expect(card).toHaveText(/ · 90일 안 \d+건 · 지난 갱신 [1-9]\d*건$/)
    await expect(card.locator('.info-renew__past')).toHaveText(/^지난 갱신 \d+건$/)
    await shot(page, 'r110-dashboard-light-1280')
  } finally {
    const d = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
      data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: null, reason: 'e2e 정리 — 표기 다듬기 테스트' },
    })
    expect.soft(d.status(), `${assetNo} 정리 — 폐기`).toBe(204)
  }
})
