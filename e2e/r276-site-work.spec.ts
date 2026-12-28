import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { kstDay, pickPerson, shownDay, unusedClassCode, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-276 — 서버 · 네트워크 작업 기록 · 분기 보호구역 작업 기록 검토(03-flows 45 · 26, 03-decisions 13-324, ISMS-P 2.4.5).
 * - 자산 상세 ⋯ "작업 기록" 창(작업일 · 작업 종류 · 작업자 세그먼트 · 승인자 · 내용) → 이력 줄 "작업 기록 · 부품 교체 · 외부 업체 · 승인 이름"
 * - 승인자 칸은 작업자로 고른 임직원을 잠근다. 서버 · 네트워크가 아닌 자산에는 ⋯ 항목이 없다
 * - 자산 목록 일괄 작업 줄 "작업 기록" — 고른 자산이 모두 대상일 때만 활성, 창 머리 "작업 기록 · 대상 n대"
 * - 정기 점검 분기 줄 완료 창: 자동 줄 "분기 작업 n건 · 외부 업체 m건" · 작업 종류별 표 · "보기 →" → 변경 이력 결과 문장과 "조건 해제"
 * 권한 · 일괄 트랜잭션 · 건수는 DB 테스트 `tests/app/site-work.db.test.ts` 가 본다.
 * 기능 "작업 기록" 은 저장 api 로 켜고 끝에서 끈다. 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r276/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'site-work', on, reason: '테스트 — 작업 기록' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  if (t === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('자산 상세 작업 기록 · 이력 줄 · 목록 일괄 · 분기 검토 완료 창 · 변경 이력 조건 (R-276)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  // 서버 · 네트워크 분류(랙 위치 속성) 하나 · 속성 없는 분류 하나 — 이 테스트가 만든 분류만 쓴다
  const srvCode = await unusedClassCode(page, 'W')
  const pcCode = await unusedClassCode(page, 'P')
  const c = db()
  let srvId: string, pcId: string
  try {
    await c.periodicCheck.deleteMany({ where: { task: 'SITE_WORK_REVIEW' } })
    const srv = await c.classification.create({ data: { level: 1, name: `E2E 서버 ${tag}`, code: srvCode } })
    await c.attrDef.create({ data: { classId: srv.id, key: 'rack', label: '랙 위치', type: 'text' } })
    const pc = await c.classification.create({ data: { level: 1, name: `E2E 노트북 ${tag}`, code: pcCode } })
    srvId = srv.id; pcId = pc.id
  } finally {
    await c.$disconnect()
  }
  const boss = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r276-boss-${tag}@example.com`, name: `한서윤 ${tag}`, orgId: null, jobRoleId: null })
  const worker = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r276-worker-${tag}@example.com`, name: `오지훈 ${tag}`, orgId: null, jobRoleId: null })
  const web = await post(page, '/api/lifecycle/assets', { ...blank, classId: srvId, name: `E2E 웹 서버 ${tag}` })
  await post(page, '/api/lifecycle/assets', { ...blank, classId: srvId, name: `E2E 스위치 ${tag}` })
  const laptop = await post(page, '/api/lifecycle/assets', { ...blank, classId: pcId, name: `E2E 노트북 ${tag}` })

  // 기능이 꺼져 있으면 ⋯ 항목이 없다
  await page.goto(`/ko/assets/${web.id}`)
  await page.locator('.page-head .more__btn').click()
  await expect(page.getByRole('link', { name: '작업 기록' })).toHaveCount(0)
  await feature(page, true)

  // 서버가 아닌 자산에는 ⋯ 항목이 없다
  await page.goto(`/ko/assets/${laptop.id}`)
  const more = page.locator('.page-head .more__btn')
  if (await more.count()) {
    await more.click()
    await expect(page.getByRole('link', { name: '작업 기록' })).toHaveCount(0)
  }

  // ① 자산 상세 ⋯ "작업 기록" — 외부 업체 작업
  // 작업일은 오늘 — 정기 점검 화면이 지금 분기 줄을 연다
  const day = kstDay()
  await page.goto(`/ko/assets/${web.id}`)
  await theme(page, 'light', 1280)
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('link', { name: '작업 기록' }).click()
  await expect(page).toHaveURL(/do=site-work/)
  const dlg = page.getByRole('dialog', { name: '작업 기록' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByLabel('작업일')).toHaveValue(shownDay(day))
  await dlg.getByLabel('작업 종류').selectOption('PART')
  const seg = dlg.getByRole('group', { name: '작업자' })
  await expect(seg.getByRole('button', { name: '임직원' })).toHaveAttribute('aria-pressed', 'true')
  // 임직원 작업자를 고르면 승인자 칸 후보에서 그 사람이 빠진다(13-362 — 검색형 칸은 잠근 줄 대신 후보에서 뺀다)
  await pickPerson(dlg, dlg.locator('button[id$="-worker"]'), worker.name)
  await dlg.locator('button[id$="-approver"]').click()
  await dlg.getByRole('combobox').last().fill(worker.name)
  await expect(dlg.getByRole('status').filter({ hasText: '결과 없음' })).toBeVisible()
  await dlg.getByRole('combobox').last().press('Escape')
  await seg.getByRole('button', { name: '외부 업체' }).click()
  await expect(seg.getByRole('button', { name: '외부 업체' })).toHaveAttribute('aria-pressed', 'true')
  await dlg.getByLabel('외부 업체 이름').fill(`가람 서버 정비 ${tag}`)
  await pickPerson(dlg, dlg.locator('button[id$="-approver"]'), boss.name)
  await dlg.getByLabel('내용').fill('전원 장치 교체')
  await shot(page, 'dialog-light')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-dark')
  await dlg.getByRole('button', { name: '기록', exact: true }).click()
  await expect(dlg).toBeHidden()
  await expect(page).not.toHaveURL(/do=site-work/)

  // 이력 줄 — "작업 기록 · 부품 교체 · 외부 업체 · 승인 이름", 업체 이름 · 내용은 title
  await page.goto(`/ko/assets/${web.id}`)
  await theme(page, 'light', 1280)
  const line = page.locator('.asset-history li', { hasText: '부품 교체' })
  await expect(line).toContainText('외부 업체')
  await expect(line).toContainText(`승인 한서윤 ${tag}`)
  await expect(line.locator('[title]').filter({ hasText: '부품 교체' })).toHaveAttribute('title', new RegExp(`가람 서버 정비 ${tag}`))
  await shot(page, 'detail-history-light')

  // ② 자산 목록 일괄 — 노트북이 섞이면 비활성 + 사유, 서버 둘만이면 "작업 기록 · 대상 2대"
  await page.goto(`/ko/assets?q=${encodeURIComponent(tag)}`)
  const row = (name: string) => page.locator('.assets__table tbody tr', { hasText: name })
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(3)
  for (const n of [`E2E 웹 서버 ${tag}`, `E2E 스위치 ${tag}`, `E2E 노트북 ${tag}`]) await row(n).getByRole('checkbox').check()
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  const bulk = bar.getByRole('button', { name: '작업 기록' })
  await expect(bulk).toBeDisabled()
  await expect(bulk).toHaveAttribute('title', '서버 · 네트워크 자산만 기록할 수 있습니다')
  await row(`E2E 노트북 ${tag}`).getByRole('checkbox').uncheck()
  await expect(bulk).toBeEnabled()
  await shot(page, 'bulk-bar-light')
  await bulk.click()
  const many = page.getByRole('dialog', { name: '작업 기록 · 대상 2대' })
  await expect(many).toBeVisible()
  await many.getByLabel('작업일').fill(shownDay(day))
  await many.getByLabel('작업일').blur()
  await many.getByLabel('작업 종류').selectOption('INSPECT')
  await pickPerson(many, many.locator('button[id$="-worker"]'), worker.name)
  await pickPerson(many, many.locator('button[id$="-approver"]'), boss.name)
  await many.getByRole('button', { name: '기록', exact: true }).click()
  await expect(many).toBeHidden()
  await expect(bar).toHaveCount(0)

  // ③ 정기 점검 분기 줄 — 완료 창 자동 줄 · 작업 종류별 표 · "보기 →"
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/settings/checks')
    await theme(page, t, 1280)
    const check = page.locator('tr.checks__row[data-task="SITE_WORK_REVIEW"]')
    await expect(check).toBeVisible()
    await check.getByRole('button', { name: '완료 기록' }).click()
    const box = page.getByRole('dialog', { name: /보호구역 작업 기록 검토/ })
    // 이 테스트가 남긴 작업 — 부품 교체(외부 업체) 1 · 점검(임직원) 2. 캡처 DB 가 아니면 다른 실행의 작업이 더해질 수 있어 하한만 본다
    await expect(box.locator('.log-review__auto-val').first()).toHaveText(/^분기 작업 \d+건 · 외부 업체 \d+건$/)
    const nums = (await box.locator('.log-review__auto-val').first().innerText()).match(/\d+/g)!.map(Number)
    expect(nums[0]).toBeGreaterThanOrEqual(3)
    expect(nums[1]).toBeGreaterThanOrEqual(1)
    const table = box.locator('table', { hasText: '작업 종류별 건수(자동)' })
    await expect(table.locator('tbody tr')).toHaveCount(6)
    const part = table.locator('tbody tr', { hasText: /^부품 교체/ })
    await expect(part.getByRole('link', { name: '보기 →' })).toHaveAttribute('href', /\/ko\/settings\/changes\?entity=site_work&quarter=\d{4}-Q[1-4]&siteKind=PART/)
    await expect(box.getByRole('radio', { name: '일치', exact: true })).toHaveCount(1)
    await expect(box.getByRole('radio', { name: '불일치 있음', exact: true })).toHaveCount(1)
    await shot(page, `checks-dialog-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }

  // ④ 변경 이력 — 작업 기록 조건 결과 문장과 "조건 해제"
  const href = await page.locator('tr.checks__row[data-task="SITE_WORK_REVIEW"]').count()
  expect(href).toBe(1)
  const q = (() => { const [y, m] = day.split('-'); return `${y}-Q${Math.floor((Number(m) - 1) / 3) + 1}` })()
  await page.goto(`/ko/settings/changes?entity=site_work&quarter=${q}&siteKind=PART`)
  await theme(page, 'light', 1280)
  await expect(page.locator('.work-condition')).toContainText('작업 종류: 부품 교체')
  await expect(page.locator('.work-condition')).toContainText(/작업일 \d{4} [1-4]분기 · \d+건/)
  await shot(page, 'changes-condition-light')
  await page.getByRole('link', { name: '조건 해제' }).click()
  await expect(page).toHaveURL(/\/ko\/settings\/changes\?entity=site_work$/)
  expect(errors).toEqual([])
})
