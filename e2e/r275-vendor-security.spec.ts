import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-275 — 외부 계약 보안 조항 기록 · 연 1회 외부자 보안 이행 점검(03-flows 44 · 26, 03-decisions 13-323, ISMS-P 2.3.2 · 2.3.3).
 * - 계약 상세: ⋯ "보안 조항 기록" 창(확인일 · 결과 세그먼트 · 사유 · 협약서) → 사실 구획 "보안 조항" 칸(없음 주황 · 협약서 다운로드)
 * - 갱신 계약은 앞 계약 기록을 이어받아 보인다(title "앞 계약에서 이어받음"). 일회 구매에는 ⋯ 항목 · 칸이 없다
 * - 계약 목록: "보안 조항 확인 필요" 버튼 · 이름 뒤 태그 · 주소 조건 `security=` 의 결과 문장과 "조건 해제"
 * - 정기 점검 연 1회 줄: 완료 창 자동 줄 "유효 계약 n건 · 일회 구매 m건 제외" · 결과별 표 · "보기 →"
 * 권한 · 형식 · 다운로드 사슬 · 건수는 DB 테스트 `tests/app/vendor-security.db.test.ts` 가 본다.
 * 기능 "외부 계약 보안 조항" 은 저장 api 로 켜고 끝에서 끈다. 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r275/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'vendor-security', on, reason: '테스트 — 외부 계약 보안 조항' } })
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

async function record(page: Page, contractId: string, result: string, opts: { memo?: string; file?: boolean; shotName?: string } = {}) {
  await page.goto(`/ko/contracts/${contractId}`)
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('link', { name: '보안 조항 기록' }).click()
  const dlg = page.getByRole('dialog', { name: '보안 조항 기록' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('group', { name: '결과' }).getByRole('radio')).toHaveCount(4)
  await dlg.getByRole('radio', { name: result, exact: true }).check()
  if (opts.memo) await dlg.getByLabel('사유').fill(opts.memo)
  if (opts.file) await dlg.getByLabel('협약서').setInputFiles({ name: '보안 협약서.pdf', mimeType: 'application/pdf', buffer: PDF })
  if (opts.shotName) await shot(page, opts.shotName)
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
}

test('계약 상세 기록 · 이어받기 · 목록 태그 · 필터 · 주소 조건 · 연 1회 점검 완료 창 (R-275)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const c = db()
  // 캡처는 이 테스트가 만든 계약만 보여야 한다 — 지난 회차의 계약(결제 없음) · 기록을 지우고 이 업무 기록을 치운다(이 테스트가 만든 것만)
  const old = { vendor: { startsWith: 'VS 예시' } }
  await c.contractSecurity.deleteMany({ where: { contract: old } })
  await c.contract.updateMany({ where: old, data: { previousId: null } })
  await c.contract.deleteMany({ where: old })
  await c.periodicCheck.deleteMany({ where: { task: 'VENDOR_SECURITY_REVIEW' } })
  const mk = (name: string, vendor: string, cycle: 'ANNUAL' | 'MONTHLY' | 'ONETIME', previousId: string | null = null, start = '2026-03-02') =>
    c.contract.create({ data: { name, vendor: `VS 예시 ${vendor}`, cycle, amount: 1200000, currency: 'KRW', startDate: new Date(start), endDate: new Date('2027-03-01'), months: 12, previousId } })
  let ids: Record<string, string>
  try {
    const messenger = await mk(`사내 메신저 구독 ${tag}`, '토크라인', 'MONTHLY')
    const printerOld = await mk(`복합기 임대 · 유지보수 2025 ${tag}`, '프린텍 서비스', 'ANNUAL', null, '2025-03-02')
    const printer = await mk(`복합기 임대 · 유지보수 2026 ${tag}`, '프린텍 서비스', 'ANNUAL', printerOld.id)
    const cloud = await mk(`클라우드 호스팅 ${tag}`, '클라우드온', 'MONTHLY')
    const laptop = await mk(`노트북 구매 ${tag}`, '하드웨어몰', 'ONETIME')
    ids = { messenger: messenger.id, printerOld: printerOld.id, printer: printer.id, cloud: cloud.id, laptop: laptop.id }
  } finally {
    await c.$disconnect()
  }

  // 기능이 꺼져 있으면 칸 · ⋯ 항목이 없다
  await page.goto(`/ko/contracts/${ids.messenger}`)
  await expect(page.locator('.contract__facts dt', { hasText: '보안 조항' })).toHaveCount(0)
  await feature(page, true)

  // 기록 없음 → 기록 창
  await page.goto(`/ko/contracts/${ids.messenger}`)
  await theme(page, 'light', 1280)
  await expect(page.locator('.contract__security')).toHaveText('기록 없음')
  await record(page, ids.messenger, '없음', { shotName: 'dialog-light' })
  const fact = page.locator('.contract__security')
  await expect(fact).toContainText('없음')
  await expect(fact.locator('.contract__security-val')).toHaveClass(/is-warn/)

  // 앞 계약에 포함 + 협약서 → 갱신 계약이 이어받는다
  await record(page, ids.printerOld, '포함', { file: true })
  await expect(page.locator('.contract__security')).toContainText('포함')
  const link = page.locator('.contract__security a', { hasText: '협약서' })
  const href = await link.getAttribute('href')
  const dl = await page.request.get(href!)
  expect(dl.status()).toBe(200)
  expect(dl.headers()['content-disposition']).toContain('attachment')
  await page.goto(`/ko/contracts/${ids.printer}`)
  await expect(page.locator('.contract__security')).toHaveAttribute('title', '이전 계약에서 물려받음')
  // 이어받은 협약서도 갱신 계약 주소로 내려받는다
  expect((await page.request.get(href!.replace(ids.printerOld, ids.printer))).status()).toBe(200)
  await shot(page, 'detail-inherited-light')

  // 해당 없음은 사유 필수
  await page.goto(`/ko/contracts/${ids.cloud}`)
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('link', { name: '보안 조항 기록' }).click()
  const dlg = page.getByRole('dialog', { name: '보안 조항 기록' })
  await dlg.getByRole('radio', { name: '해당 없음', exact: true }).check()
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg.getByRole('alert')).toHaveText('해당 없음이면 사유를 입력해야 합니다.')
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(dlg).toBeHidden()

  // 일회 구매는 ⋯ 항목 · 칸이 없다
  await page.goto(`/ko/contracts/${ids.laptop}`)
  await expect(page.locator('.contract__security')).toHaveCount(0)

  // 목록 — "보안 조항 확인 필요": 없음(주황) · 기록 없음(무채색). 포함 · 이어받은 포함은 빠진다
  await page.goto('/ko/contracts?state=security')
  const row = (name: string) => page.locator('.contracts__table tbody tr', { hasText: name })
  await expect(row(`사내 메신저 구독 ${tag}`).locator('.tag--late', { hasText: '없음' })).toBeVisible()
  await expect(row(`클라우드 호스팅 ${tag}`).locator('.tag--quiet', { hasText: '기록 없음' })).toBeVisible()
  await expect(row(`복합기 임대 · 유지보수 2026 ${tag}`)).toHaveCount(0)
  await expect(row(`노트북 구매 ${tag}`)).toHaveCount(0)
  await expect(page.getByRole('link', { name: /보안 조항 확인 필요/ })).toBeVisible()
  await shot(page, 'list-light')

  // 주소 조건 — 결과 문장 "보안 조항: 포함" 과 "조건 해제"
  await page.goto('/ko/contracts?security=INCLUDED')
  await expect(page.locator('.work-condition')).toContainText('보안 조항: 포함')
  await expect(row(`복합기 임대 · 유지보수 2026 ${tag}`)).toBeVisible()
  await expect(row(`복합기 임대 · 유지보수 2025 ${tag}`)).toHaveCount(0)
  await page.getByRole('link', { name: '필터 해제' }).click()
  await expect(page).toHaveURL(/\/ko\/contracts$/)

  // 정기 점검 연 1회 줄 — 완료 창 자동 줄 · 결과별 표 · "보기 →"(새 창)
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/settings/checks')
    await theme(page, t, 1280)
    const line = page.locator('tr.checks__row[data-task="VENDOR_SECURITY_REVIEW"]')
    await expect(line).toBeVisible()
    await expect(line.getByRole('link', { name: '계약 목록 →' })).toHaveAttribute('href', '/ko/contracts?state=security')
    await line.getByRole('button', { name: '완료 기록' }).click()
    const box = page.getByRole('dialog', { name: /외부자 보안 이행 점검/ })
    await expect(box.locator('.log-review__auto-val').first()).toHaveText(/^유효 계약 \d+건 · 일회 구매 \d+건 제외$/)
    await expect(box.locator('.log-review__auto-val').first()).toHaveAttribute('title', '일회 구매 · 해지 · 보관 · 갱신한 이전 계약은 세지 않습니다')
    const table = box.locator('table', { hasText: '보안 조항 확인 결과(자동)' })
    await expect(table.locator('tbody tr')).toHaveCount(6)
    const none = table.locator('tbody tr', { hasText: /^없음/ })
    await expect(none.getByRole('link', { name: '보기 →' })).toHaveAttribute('href', '/ko/contracts?security=NONE')
    await expect(none.getByRole('link', { name: '보기 →' })).toHaveAttribute('target', '_blank')
    await shot(page, `checks-dialog-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }
  expect(errors).toEqual([])
})
