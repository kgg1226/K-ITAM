import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 계약을 **만들고 고치는** 왕복. 고치는 길이 막혀 있던 것을 4-D 리뷰가 잡았다 —
 * 대상 id 자리에 조인 행 id 를 보내 모든 계약이 수정 불가였다.
 * 등록만 눌러 본 검사는 그것을 증명하지 못했다.
 */
test('계약을 등록하고, 대상을 그대로 둔 채 이름만 고칠 수 있다', async ({ page }) => {
  const errs = watchErrors(page)

  // 대상으로 쓸 소프트웨어를 만든다.
  await page.goto('/ko/software')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  const swName = `E2E SW ${Date.now()}`
  await page.fill('#sw-name', swName)
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator(`text=${swName}`)).toBeVisible()

  await page.goto('/ko/contracts/new')
  const name = `E2E 계약 ${Date.now()}`
  await page.fill('#name', name)
  await page.fill('#amount', '1200000')
  await page.fill('#startDate', '2026/01/01')
  await page.fill('#endDate', '2026/12/31')
  await page.locator(`.contract-form__software label:has-text("${swName}") input`).check()
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  const url = page.url()
  await expect(page.locator('.accruals__cell')).toHaveCount(12)

  // 수정 화면이 대상을 **켜진 채로** 열어야 한다.
  await page.goto(`${url}/edit`)
  await expect(
    page.locator(`.contract-form__software label:has-text("${swName}") input`),
  ).toBeChecked()

  await page.fill('#name', `${name} 수정`)
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(url)
  await expect(page.locator('h1')).toContainText('수정')
  // 대상이 떨어지지 않아야 한다.
  await expect(page.locator('.contract__facts')).toContainText(swName)

  expect(errs).toEqual([])
})

test('월 환산 합계가 계약 금액과 같다', async ({ page }) => {
  await page.goto('/ko/contracts')
  const first = page.locator('.contracts__table tbody tr a').first()
  // 앞 테스트가 계약을 하나 남긴다. 비었다면 그 등록이 깨진 것이다.
  expect(await first.count(), '볼 계약이 없다').toBeGreaterThan(0)
  await first.click()
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  const cells = await page.locator('.accruals__amount').allTextContents()
  const sum = cells.reduce((a, t) => a + BigInt(t.replace(/[^\d-]/g, '') || '0'), 0n)
  // 합계는 요약 띠 한 줄 — 둘째 항목이 관리용 월 환산(13-63, 리뷰 R-47 ② — 예전 숫자 상자의 둘째 숫자)
  const accrued = await page.locator('.contract__sums .summary-band__num').nth(1).textContent()
  expect(sum.toString()).toBe((accrued ?? '').replace(/[^\d-]/g, ''))
})

/**
 * 계약 개월 수(03-decisions 13-1, 리뷰 R-34) — 날짜를 넣으면 자동값이 채워지고, 고치면 "날짜로 센 값 ~ 다름" 을 보이며,
 * 날짜를 다시 바꾸면 자동값으로 돌아간다. 같은 날까지 적은 1년 계약이 12개월로 나뉘는지 화면 길로 본다.
 */
test('계약 개월 수 — 같은 날까지 적은 1년 계약은 12, 고치면 다름을 알리고 날짜를 바꾸면 다시 채운다', async ({ page }) => {
  const errs = watchErrors(page)

  await page.goto('/ko/software')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  const swName = `E2E 개월 ${Date.now()}`
  await page.fill('#sw-name', swName)
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator(`text=${swName}`)).toBeVisible()

  await page.goto('/ko/contracts/new')
  await page.fill('#name', `E2E Adobe ${Date.now()}`)
  await page.fill('#amount', '10868000')
  await page.fill('#startDate', '2026/12/01')
  await page.fill('#endDate', '2027/12/01')
  // 날짜로 센 값 — 13 이 아니다
  await expect(page.locator('#months')).toHaveValue('12')
  await expect(page.locator('#months-help')).not.toContainText('다름')

  // 고치면 다름을 알린다 — 막지는 않는다
  await page.fill('#months', '13')
  await expect(page.locator('#months-help')).toContainText('날짜로 센 값 12 와 다름')
  // 날짜를 바꾸면 자동값으로 다시 채운다
  await page.fill('#endDate', '2027/12/15')
  await expect(page.locator('#months')).toHaveValue('12')
  await expect(page.locator('#months-help')).not.toContainText('다름')

  await page.locator(`.contract-form__software label:has-text("${swName}") input`).check()
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(/\/ko\/contracts\/[0-9a-f-]{36}$/)

  await expect(page.locator('.contract__facts')).toContainText('계약 개월 수')
  await expect(page.locator('.contract__facts dd.num').filter({ hasText: /^12$/ })).toHaveCount(1)
  await expect(page.locator('.accruals__cell')).toHaveCount(12)

  expect(errs).toEqual([])
})

/**
 * 결제 기록의 "묶을 달"(03-decisions 13-48, design-system "날짜") — 날짜 입력 조각(달)이라 `2026/03` 꼴로 보이고 받는다.
 * 읽을 수 없는 달이면 칸이 틀림으로 남아 저장하지 않고, 서버가 막을 때의 문구에 든 달도 같은 꼴이다.
 */
test('결제 기록 — "묶을 달" 은 2026/03 꼴로 받고, 틀린 달은 저장하지 않으며, 기간 밖 달의 문구도 같은 꼴이다(13-48)', async ({ page }) => {
  const errs = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const asset = await page.request.post('/api/lifecycle/assets', {
    data: {
      name: `E2E 결제 대상 ${tag}`, classId: null, serial: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    },
  })
  expect(asset.status()).toBe(201)
  const created = await page.request.post('/api/cost/contracts', {
    data: {
      name: `E2E 결제 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
      assetIds: [(await asset.json()).id],
    },
  })
  expect(created.status()).toBe(201)
  const { id } = await created.json()

  await page.goto(`/ko/contracts/${id}`)
  const block = page.locator('section.contract__block').filter({ has: page.locator('h2', { hasText: '결제' }) })
  await block.locator('h2 button', { hasText: '추가' }).click()
  const period = block.locator('#period')
  await expect(period).toHaveAttribute('placeholder', '예: 2026/11')
  await block.locator('#amountKrw').fill('330000')

  // 읽을 수 없는 달 — 칸이 틀림이라 보내지 않는다(결제가 생기지 않음)
  await period.fill('2026/13')
  expect(await period.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false)
  await block.locator('button[type=submit]').click()
  await expect(block.locator('.empty')).toBeVisible()

  // 기간 밖 달 — 서버 문구의 달도 화면 꼴
  await period.fill('2027/02')
  await block.locator('button[type=submit]').click()
  await expect(block.locator('.field-error')).toHaveText('묶을 달(2027/02)은 이 계약의 기간이 아닙니다.')

  // 2026/03 — 저장되고, api 에는 ISO 달(2026-03)로 가서 그 달 월 환산 행에 결제가 매인다
  await period.fill('2026/03')
  await block.locator('button[type=submit]').click()
  await expect(block.locator('table.payments tbody tr')).toHaveCount(1)
  const accruals = (await (await page.request.get(`/api/cost/accruals?contractId=${id}`)).json()) as { period: string; paymentId: string | null }[]
  expect(accruals.filter((a) => a.paymentId !== null).map((a) => a.period)).toEqual(['2026-03'])

  // 기간 밖 달을 서버가 400 으로 막은 한 줄은 일부러 낸 것이다
  expect(errs.filter((e) => !/status of 400/.test(e))).toEqual([])
})

test('계약 목록 — 1280px 에서 기간 칸의 시작 · 끝일이 다 보이고, 일회성 계약의 갱신 칸은 "—"(리뷰 R-63 라 · 나)', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 기간 칸 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  const softwareId = ((await sw.json()) as { id: string }).id
  for (const [name, cycle] of [['연간', 'ANNUAL'], ['일회성', 'ONETIME']] as const) {
    const r = await page.request.post('/api/cost/contracts', {
      data: {
        name: `E2E 기간 칸 ${tag} ${name}`, vendor: '예시 벤더', cycle, amount: '1200000', currency: 'KRW',
        startDate: '2026-09-04', endDate: '2027-09-03', renewDate: null, autoRenew: false, softwareIds: [softwareId],
      },
    })
    expect(r.status()).toBe(201)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/contracts?q=${encodeURIComponent(`E2E 기간 칸 ${tag}`)}`)
  const rows = page.locator('.contracts__table tbody tr')
  await expect(rows).toHaveCount(2)
  for (const row of [rows.nth(0), rows.nth(1)]) {
    const period = row.locator('td').nth(4)
    await expect(period).toHaveText('2026/09/04 ~ 2027/09/03')
    expect(await period.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    // 말줄임하는 칸(계약 이름)은 title 로 전체 글
    await expect(row.locator('td').first()).toHaveAttribute('title', new RegExp(`^E2E 기간 칸 ${tag} `))
  }
  await expect(rows.filter({ hasText: '일회성' }).locator('td').nth(5)).toHaveText('—')
  await expect(rows.filter({ hasText: `${tag} 연간` }).locator('td').nth(5)).toHaveText('2027/09/03')
})
