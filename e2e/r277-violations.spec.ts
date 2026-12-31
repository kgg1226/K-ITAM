import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { kstDay, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-277 — 보안 위반 조치(03-flows 46 · 26, 03-decisions 13-325).
 * - 자산 묶음 탭 "조치 필요": 기준 일수를 넘긴 열린 위반 표 — 조치가 없으면 경과 칸 주황, [조치 기록] 창(조치 세그먼트 · 날짜 · 메모)
 * - "해당 없음" 은 메모가 없으면 창 안 오류 한 줄, 메모가 있으면 줄이 "최근 처리" 로
 * - 대시보드 오늘 할 일 "분실 조치 n건"(13-376 ③)
 * - 정기 점검 반기 줄 완료 창: 자동 줄 "반기 탐지 n건 · 미조치 m건" · 종류별 표 · "보기 →"
 * 수집 · 권한 · 건수는 DB 테스트 `tests/app/violation-action.db.test.ts` 가 본다. 위반 줄은 이 테스트가 자산 · 사람과 함께 직접 넣는다(수집 작업은 30분마다라 기다리지 않는다).
 * 기능 "위반 조치" 는 저장 api 로 켜고 끝에서 끈다. 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r277/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const day = (d: string) => new Date(`${d}T00:00:00.000Z`)
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'violation-action', on, reason: '테스트 — 위반 조치' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  if (t === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('조치 필요 탭 · 조치 기록 창 · 해당 없음 사유 · 오늘 할 일 · 반기 검토 완료 창 (R-277)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const today = kstDay()
  const y = Number(today.slice(0, 4))
  // 끝난 반기 — 정기 점검 줄의 대상 기간
  const halfStart = today.slice(5) >= '07-01' ? `${y}-07-01` : `${y}-01-01`
  const prevHalf = today.slice(5) >= '07-01' ? { from: `${y}-02-01`, mid: `${y}-05-01` } : { from: `${y - 1}-08-01`, mid: `${y - 1}-11-01` }
  const c = db()
  const ids: string[] = []
  let carryNo = '', loanNo = '', personName = ''
  try {
    const carry = await c.asset.create({ data: { assetNo: `VA-C-${tag}`, name: `E2E 수리 맡긴 서버 ${tag}`, carryInDueAt: day(shift(today, -21)) } })
    const loan = await c.asset.create({ data: { assetNo: `VA-L-${tag}`, name: `E2E USB 메모리 ${tag}`, carryInDueAt: null } })
    const media = await c.asset.create({ data: { assetNo: `VA-H-${tag}`, name: `E2E 외장 디스크 ${tag}` } })
    const person = await c.person.create({ data: { email: `va-${tag.toLowerCase()}@example.com`, name: `서약 없는 신입 ${tag}`, status: 'ACTIVE' } })
    carryNo = carry.assetNo; loanNo = loan.assetNo; personName = person.name
    const rows = [
      { kind: 'CARRY_OVERDUE' as const, assetId: carry.id, openKey: `CARRY_OVERDUE:${carry.id}`, detectedOn: day(shift(today, -20)) },
      { kind: 'LOAN_OVERDUE' as const, assetId: loan.id, openKey: `LOAN_OVERDUE:${loan.id}`, detectedOn: day(shift(today, -12)), action: 'NOTICE' as const, actionOn: day(shift(today, -3)), memo: '메일 안내' },
      { kind: 'PLEDGE_TRAINING' as const, personId: person.id, openKey: `PLEDGE_TRAINING:${person.id}`, detectedOn: day(shift(today, -9)) },
      // 끝난 반기 — 완료 창 표에만 보인다
      { kind: 'LOAN_OVERDUE' as const, assetId: loan.id, detectedOn: day(prevHalf.from), resolvedAt: day(shift(prevHalf.from, 20)), action: 'EXPLAINED' as const, actionOn: day(shift(prevHalf.from, 5)) },
      { kind: 'CARRY_OVERDUE' as const, assetId: carry.id, detectedOn: day(prevHalf.mid), resolvedAt: day(shift(prevHalf.mid, 30)) },
      // 이번 반기 첫날 — 위 줄의 20 · 12 · 9일 전은 반기가 막 바뀌면(1월 · 7월 초) 모두 지난 반기라 완료 창 건수에 들지 않는다.
      // 기준 일수(7일) 이상 열렸던 줄만 건수에 들므로 해소일은 탐지일 20일 뒤로 둔다
      { kind: 'LOAN_OVERDUE' as const, assetId: media.id, detectedOn: day(halfStart), resolvedAt: day(shift(halfStart, 20)), action: 'EXPLAINED' as const, actionOn: day(halfStart) },
      { kind: 'CARRY_OVERDUE' as const, assetId: media.id, detectedOn: day(halfStart), resolvedAt: day(shift(halfStart, 20)) },
    ]
    for (const r of rows) ids.push((await c.violationCase.create({ data: r })).id)
  } finally {
    await c.$disconnect()
  }

  await page.goto('/ko/assets')
  await feature(page, true)

  // ① 탭 — 기준(기본 7일)을 넘긴 열린 줄. 조치 없는 줄만 경과 칸 주황
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/violations')
    await theme(page, t, 1280)
    await expect(page.getByRole('heading', { level: 2, name: /^조치 필요/ })).toHaveAttribute('title', '탐지 뒤 7일 넘게 풀리지 않은 위반입니다.')
    const row = (s: string) => page.locator('table.violations__table').first().locator('tbody tr', { hasText: s })
    await expect(row(carryNo).locator('td.violations__late')).toHaveText('20일')
    await expect(row(loanNo).locator('td').nth(3)).toHaveText('12일')
    await expect(row(loanNo).locator('td.violations__late')).toHaveCount(0)
    await expect(row(loanNo)).toContainText('안내 ·')
    await expect(row(personName)).toContainText('서약 없음')
    await shot(page, `tab-${t}`)
  }

  // ② 조치 기록 창 — 해당 없음은 메모 필수
  await page.goto('/ko/violations')
  const row = (s: string) => page.locator('table.violations__table').first().locator('tbody tr', { hasText: s })
  await row(carryNo).getByRole('button', { name: '조치 기록' }).click()
  const dlg = page.getByRole('dialog', { name: `반입 예정일 지남 · ${carryNo}` })
  await expect(dlg).toBeVisible()
  const seg = dlg.getByRole('group', { name: '조치' })
  await seg.getByRole('button', { name: '해당 없음' }).click()
  await expect(seg.getByRole('button', { name: '해당 없음' })).toHaveAttribute('aria-pressed', 'true')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toContainText('해당 없음은 사유를 입력해야 합니다.')
  await shot(page, 'dialog-memo-error-light')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-memo-error-dark')
  await dlg.getByLabel('메모').fill('반입 연장 승인 확인')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
  await expect(row(carryNo)).toHaveCount(0)
  await page.locator('details.incidents__recent summary').click()
  // 최근 90일 목록이라 1월에는 끝난 반기(11월) 줄도 함께 보인다 — 탐지일로 방금 닫은 줄만 본다
  const recent = page.locator('details.incidents__recent tbody tr', { hasText: carryNo }).filter({ hasText: shift(today, -20).replaceAll('-', '/') })
  await expect(recent).toContainText('해당 없음 ·')
  // 사유는 처리 칸 title(13-360 ③) · 해당 없음 줄만 [조치 기록](13-360 ②)
  await expect(recent.locator('td').nth(3)).toHaveAttribute('title', '반입 연장 승인 확인')
  await shot(page, 'recent-dark')
  await recent.getByRole('button', { name: '조치 기록' }).click()
  const back = page.getByRole('dialog', { name: `반입 예정일 지남 · ${carryNo}` })
  await back.getByRole('group', { name: '조치' }).getByRole('button', { name: '인사 통보' }).click()
  await back.getByRole('button', { name: '저장' }).click()
  await expect(back).toBeHidden()
  await expect(row(carryNo)).toContainText('인사 통보 ·')

  // 390px — 표는 가로 스크롤 상자 안에서
  await page.goto('/ko/violations')
  await theme(page, 'light', 390)
  const scroll = page.locator('.table-scroll').first()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(scroll).toBeVisible()
  await shot(page, 'tab-390')

  // ③ 오늘 할 일 — 분실 조치 n건(이 테스트의 두 줄 이상)
  await page.goto('/ko')
  await theme(page, 'light', 1280)
  const card = page.locator('a.today-card[href="/ko/violations"]')
  await expect(card.locator('.today-card__label')).toHaveText('분실 조치')
  const n = Number(await card.locator('.today-card__num').innerText())
  expect(n).toBeGreaterThanOrEqual(2)
  await shot(page, 'dashboard-light')

  // ④ 정기 점검 반기 줄 완료 창 — 자동 줄 · 종류별 표 · "보기 →"
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/settings/checks')
    await theme(page, t, 1280)
    const check = page.locator('tr.checks__row[data-task="VIOLATION_REVIEW"]')
    await expect(check).toBeVisible()
    await check.getByRole('button', { name: '완료 기록' }).click()
    const box = page.getByRole('dialog', { name: /보안 위반 조치 검토/ })
    // 이 테스트가 넣은 이번 반기 줄 — 매체 반납 1(조치) · 반입 1(미조치). 캡처 DB 가 아니면 다른 줄이 더해질 수 있어 하한만 본다
    await expect(box.locator('.log-review__auto-val').first()).toHaveText(/^반기 탐지 \d+건 · 미조치 \d+건$/)
    const nums = (await box.locator('.log-review__auto-val').first().innerText()).match(/\d+/g)!.map(Number)
    expect(nums[0]).toBeGreaterThanOrEqual(2)
    expect(nums[1]).toBeGreaterThanOrEqual(1)
    const table = box.locator('table', { hasText: '종류별 위반 · 조치(자동)' })
    await expect(table.locator('tbody tr').first()).toBeVisible()
    const carryRow = table.locator('tbody tr', { hasText: /^반입 예정일 지남/ })
    await expect(carryRow.getByRole('link', { name: '보기 →' })).toHaveAttribute('href', /\/ko\/violations\?kind=CARRY_OVERDUE&from=\d{4}-(01|07)-01&to=\d{4}-(06-30|12-31)$/)
    await shot(page, `checks-dialog-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }

  // ⑤ 주소 조건(13-360 ④) — 결과 문장 · 회색 "조건 해제", 화면 필터 칸 없음
  // 반기는 매체 줄의 탐지일(12일 전)이 속한 반기로 준다 — 반기가 막 바뀌었으면 지난 반기다
  const loanDay = shift(today, -12)
  const ly = loanDay.slice(0, 4)
  const half = loanDay.slice(5) >= '07-01' ? { from: `${ly}-07-01`, to: `${ly}-12-31`, label: `${ly}년 하반기` } : { from: `${ly}-01-01`, to: `${ly}-06-30`, label: `${ly}년 상반기` }
  await page.goto(`/ko/violations?kind=LOAN_OVERDUE&from=${half.from}&to=${half.to}`)
  await theme(page, 'light', 1280)
  await expect(page.locator('select#kind')).toHaveCount(0)
  const sentence = page.locator('.work-condition')
  await expect(sentence).toContainText(new RegExp(`^매체 반납 지남만 · ${half.label} · \\d+건`))
  await expect(page.locator('table.violations__table').first().locator('tbody tr', { hasText: loanNo })).toHaveCount(1)
  await expect(page.locator('table.violations__table').first().locator('tbody tr', { hasText: carryNo })).toHaveCount(0)
  await shot(page, 'condition-light')
  await sentence.getByRole('link', { name: '필터 해제' }).click()
  await expect(page).toHaveURL(/\/ko\/violations$/)

  // 정리 — 이 테스트가 넣은 위반 줄을 닫는다(지우지 않음 — 다른 테스트 줄과 섞이지 않게 openKey 만 비운다)
  const d = db()
  try {
    await d.violationCase.updateMany({ where: { id: { in: ids }, resolvedAt: null }, data: { resolvedAt: new Date(), openKey: null } })
  } finally {
    await d.$disconnect()
  }
  expect(errors).toEqual([])
})
