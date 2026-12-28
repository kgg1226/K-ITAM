import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { pickPerson, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-289 — 사고 대응 모의훈련(03-flows 8 "훈련 신고의 자리와 규칙" · 26 "사고 대응 모의훈련 줄", 03-decisions 13-343).
 * - 정기 점검 연 1회 줄 완료 창: 0건이면 주황 한 줄 "올해 훈련 기록 없음" · 결과 이상 있음 잠김 · 메모 칸 "개선 사항"
 * - 자산에서 연 신고 화면의 첫 칸 "훈련" 체크 → 보안 사고 탭, 자산 상태는 그대로
 * - 판정 대기 표의 훈련 행: 무채색 "훈련" 태그 · 확인 항목 체크박스 "확인 항목 n / m"(0 이면 회색) · 판정
 * - 보안 사고 머리 "훈련 신고" → 훈련 고정 · 자산 검색형 칸
 * - 완료 창 표: 종류 · 신고 시각 · 판정 시각 · 걸린 시간 · 확인 항목(덜 끝난 줄만 주황)
 * 권한 · 건수 · 서버의 0건 잠금은 DB 테스트 `tests/app/incident-drill.db.test.ts` 가 본다. 기능은 저장 api 로 켜고 끝에서 끈다.
 * 이 테스트가 만든 훈련 기록은 끝에서 지운다(테스트 DB 전용). 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r289/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'incident-drill', on, reason: '테스트 — 사고 대응 모의훈련' } })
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

test('훈련 체크 · 훈련 행 판정 · 훈련 신고 · 연 1회 완료 창 (R-289)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const c = db()
  let assetId = ''
  const assetNo = `DR-${tag}`
  try {
    // 앞 실행이 남긴 훈련 기록이 있으면 0건 장면이 안 나온다 — 이 표는 테스트 DB 에서 이 테스트만 쓴다
    await c.incidentDrill.deleteMany({})
    assetId = (await c.asset.create({ data: { assetNo, name: `E2E 훈련용 노트북 ${tag}`, opStatus: 'IN_USE' } })).id
  } finally {
    await c.$disconnect()
  }

  await page.goto('/ko/assets')
  await feature(page, true)

  // ① 정기 점검 연 1회 줄 — 0건: 주황 한 줄 · 결과 잠김 · "개선 사항"
  const openDrillCheck = async () => {
    await page.goto('/ko/settings/checks')
    const check = page.locator('tr.checks__row[data-task="INCIDENT_DRILL_REVIEW"]')
    await expect(check).toBeVisible()
    await expect(check.getByRole('link', { name: '보안 사고 →' })).toHaveAttribute('href', '/ko/incidents')
    await check.getByRole('button', { name: '완료 기록' }).click()
    return page.getByRole('dialog', { name: /사고 대응 모의훈련/ })
  }
  for (const t of ['light', 'dark'] as const) {
    const box = await openDrillCheck()
    await theme(page, t, 1280)
    await expect(box.locator('.log-review__auto-val.is-warn')).toHaveText('올해 훈련 기록 없음')
    await expect(box.getByRole('radio', { name: '이상 없음' })).toBeDisabled()
    await expect(box.locator('fieldset.log-review__seg-box')).toHaveAttribute('title', '훈련 기록이 없어 이상 있음으로 남깁니다')
    await expect(box.getByRole('radio', { name: '이상 있음' })).toBeChecked()
    await expect(box.getByLabel('개선 사항')).toHaveAttribute('required', '')
    await shot(page, `checks-none-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }

  // ② 자산에서 연 신고 화면 — 첫 칸 "훈련"(기본 꺼짐)
  await page.goto(`/ko/incidents/report?asset=${assetId}`)
  await theme(page, 'light', 1280)
  const drillBox = page.getByRole('checkbox', { name: '훈련' })
  await expect(drillBox).not.toBeChecked()
  await expect(page.locator('label.incidents__drill')).toHaveAttribute('title', '실제 사고가 아닌 모의훈련입니다')
  await drillBox.check()
  await page.getByLabel('언제, 어디서, 무슨 일이 있었는지').fill(`E2E 분실 대응 훈련 ${tag}`)
  await shot(page, 'report-asset-light')
  await page.getByRole('button', { name: '신고', exact: true }).click()
  await expect(page).toHaveURL(/\/ko\/incidents$/)

  // ③ 판정 대기 표의 훈련 행 — 태그 · 확인 항목 n / m · 판정. 자산 상태는 그대로
  const drillRow = page.locator('table.incidents__table tr[data-drill]', { hasText: assetNo })
  await expect(drillRow).toHaveCount(1)
  await expect(drillRow.locator('td').first()).toHaveText('분실 훈련')
  await expect(drillRow.locator('details.incidents__checks--none summary')).toHaveText('확인 항목 0 / 5')
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/incidents')
    await theme(page, t, 1280)
    await shot(page, `list-${t}`)
  }
  await page.goto('/ko/incidents')
  await theme(page, 'light', 1280)
  await drillRow.locator('details summary').click()
  const boxes = drillRow.locator('.incidents__drill-checks input[type="checkbox"]')
  await expect(boxes).toHaveCount(5)
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  await expect(drillRow.locator('details summary')).toHaveText('확인 항목 2 / 5')
  await expect(drillRow.locator('details')).not.toHaveClass(/incidents__checks--none/)
  await drillRow.getByPlaceholder('사유').fill('원격 잠금 절차 확인')
  await shot(page, 'drill-checks-light')
  await drillRow.getByRole('button', { name: '분실 확정' }).click()
  await expect(drillRow).toHaveCount(0)
  await page.goto(`/ko/assets/${assetId}`)
  await expect(page.locator('main')).not.toContainText('분실 의심')

  // ④ 보안 사고 머리 "훈련 신고" — 훈련 고정 · 자산 검색형 칸
  await page.goto('/ko/incidents')
  await page.getByRole('link', { name: '훈련 신고' }).click()
  await expect(page).toHaveURL(/\/ko\/incidents\/report\?drill=1$/)
  const fixed = page.getByRole('checkbox', { name: '훈련' })
  await expect(fixed).toBeChecked()
  await expect(fixed).toBeDisabled()
  await expect(page.locator('label.incidents__drill')).toHaveAttribute('title', '자산 없이 시작한 신고는 훈련만 가능')
  await page.getByLabel('종류').selectOption('MALWARE')
  for (const t of ['light', 'dark'] as const) {
    await page.reload()
    await theme(page, t, 1280)
    await page.locator('.pick__value').click()
    await page.locator('input.pick__search').fill(tag)
    const opt = page.getByRole('option').filter({ hasText: assetNo })
    await expect(opt.locator('.mono')).toHaveText(assetNo)
    await shot(page, `report-drill-pick-${t}`)
    await page.keyboard.press('Escape')
  }
  await page.reload()
  await page.getByLabel('종류').selectOption('MALWARE')
  await pickPerson(page, page.locator('.pick__value'), tag)
  await expect(page.locator('.pick__value .mono')).toHaveText(assetNo)
  await page.getByLabel('언제, 어디서, 무슨 일이 있었는지').fill(`E2E 악성코드 대응 훈련 ${tag}`)
  await page.getByRole('button', { name: '신고', exact: true }).click()
  await expect(page).toHaveURL(/\/ko\/incidents$/)
  await expect(page.locator('table.incidents__table tr[data-drill]', { hasText: `E2E 악성코드 대응 훈련 ${tag}` })).toContainText(assetNo)

  // ⑤ 완료 창 표 — 이 테스트의 두 훈련을 줄의 해로 옮겨 본다(판정한 것 · 판정 전)
  const box0 = await openDrillCheck()
  const year = (await page.locator('tr.checks__row[data-task="INCIDENT_DRILL_REVIEW"] .checks__period').innerText()).match(/\d{4}/)![0]
  await box0.getByRole('button', { name: '취소' }).click()
  const d = db()
  try {
    const rows = await d.incidentDrill.findMany({ orderBy: { reportedAt: 'asc' } })
    const at = (md: string) => new Date(`${year}-${md}+09:00`)
    await d.incidentDrill.update({ where: { id: rows[0]!.id }, data: { reportedAt: at('03-02T09:00:00'), judgedAt: at('03-02T12:20:00') } })
    await d.incidentDrill.update({ where: { id: rows[1]!.id }, data: { reportedAt: at('10-14T14:05:00') } })
  } finally {
    await d.$disconnect()
  }
  for (const t of ['light', 'dark'] as const) {
    const box = await openDrillCheck()
    await theme(page, t, 1280)
    const table = box.locator('table', { hasText: '올해 훈련 기록(자동)' })
    await expect(table.locator('thead th')).toHaveText(['종류', '신고 시각', '판정 시각', '걸린 시간', '확인 항목'])
    const body = table.locator('tbody tr')
    await expect(body).toHaveCount(2)
    await expect(body.nth(0).locator('td').nth(3)).toHaveText('3시간 20분')
    await expect(body.nth(0).locator('td').nth(4).locator('.is-warn')).toHaveText('2 / 5')
    await expect(body.nth(1).locator('td').nth(2)).toHaveText('—')
    await expect(box.getByRole('radio', { name: '이상 없음' })).toBeEnabled()
    await shot(page, `checks-table-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }

  const e = db()
  try {
    await e.incidentDrill.deleteMany({})
  } finally {
    await e.$disconnect()
  }
  expect(errors).toEqual([])
})
