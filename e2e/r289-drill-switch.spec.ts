import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-289 두 번째 PR — 판정 대기 행 ⋯ 의 훈련 ↔ 실제 변경(03-flows 8 "훈련 ↔ 실제 변경의 처리", 03-decisions 13-368 ⑤).
 * - 자산 없는 훈련 행: ⋯ "실제 사고로 변경" 흐림 + title
 * - 자산 있는 훈련 행: ⋯ "실제 사고로 변경" → 사유(선택) 창 → 실제 행(분실 의심) · 변경 이력 "실제 사고로 변경"
 * - 그 실제 행: ⋯ "훈련으로 변경" → 사유 필수 창 → 다시 훈련 행 · 자산 상태 복원 · 변경 이력 "훈련으로 변경"
 * 거절 조건 · 알림 · 올해 건수는 DB 테스트 `tests/app/incident-drill.db.test.ts` 가 본다. 기능은 저장 api 로 켜고 끝에서 끈다.
 * 이 테스트가 만든 훈련 기록은 끝에서 지운다(테스트 DB 전용). 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r289/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

/** 창은 화면 가운데에 뜨므로 보이는 영역만 찍는다. 닫히는 ⋯ 메뉴가 사라진 뒤에 */
async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await expect(page.locator('.pop--more:not(.pop--closed)')).toHaveCount(0)
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'incident-drill', on, reason: '테스트 — 사고 대응 모의훈련' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark') {
  await page.setViewportSize({ width: 1280, height: 900 })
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

test('판정 대기 행 ⋯ — 훈련 → 실제 · 실제 → 훈련 (R-289)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const assetNo = `DS-${tag}`
  const c = db()
  let assetId = ''
  try {
    await c.incidentDrill.deleteMany({})
    assetId = (await c.asset.create({ data: { assetNo, name: `E2E 변경용 노트북 ${tag}`, opStatus: 'IN_USE' } })).id
  } finally {
    await c.$disconnect()
  }
  await page.goto('/ko/assets')
  await feature(page, true)
  // 자산 없는 훈련 · 자산 있는 훈련 — 훈련 신고 api 로
  for (const data of [{ reason: `E2E 자산 없는 훈련 ${tag}` }, { assetId, kind: 'LEAK', reason: `E2E 유출 훈련 ${tag}` }]) {
    const r = await page.request.post('/api/loss/drills', { data })
    expect(r.status()).toBe(204)
  }

  await page.goto('/ko/incidents')
  await theme(page, 'light')
  // ① 자산 없는 훈련 행 — 흐림 + title
  const bare = page.locator('tr[data-drill]', { hasText: `E2E 자산 없는 훈련 ${tag}` })
  await bare.getByRole('button', { name: '더 보기' }).click()
  const bareItem = bare.getByRole('button', { name: '실제 사고로 변경' })
  await expect(bareItem).toBeDisabled()
  await expect(bareItem).toHaveAttribute('title', '자산을 선택한 신고만 실제 사고로 변경할 수 있습니다')
  await page.keyboard.press('Escape')

  // ② 자산 있는 훈련 행 → 실제 사고(사유 선택)
  const drillRow = page.locator('tr[data-drill]', { hasText: assetNo })
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/incidents')
    await theme(page, t)
    await drillRow.getByRole('button', { name: '더 보기' }).click()
    await drillRow.getByRole('button', { name: '실제 사고로 변경' }).click()
    const box = page.getByRole('dialog', { name: '실제 사고로 변경' })
    await expect(box).toBeVisible()
    await expect(box.getByLabel('사유(선택)')).not.toHaveAttribute('required', '')
    await expect(box.getByRole('button', { name: '변경' })).toBeEnabled()
    await shot(page, `switch-to-real-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }
  await page.goto('/ko/incidents')
  await drillRow.getByRole('button', { name: '더 보기' }).click()
  await drillRow.getByRole('button', { name: '실제 사고로 변경' }).click()
  const toReal = page.getByRole('dialog', { name: '실제 사고로 변경' })
  await toReal.getByLabel('사유(선택)').fill('실제 메일 발송 확인')
  await toReal.getByRole('button', { name: '변경' }).click()
  await expect(drillRow).toHaveCount(0)
  const realRow = page.locator('table.incidents__table tbody tr:not([data-drill])', { hasText: assetNo })
  await expect(realRow).toHaveCount(1)
  await expect(realRow.locator('td').first()).toHaveText('유출 의심')
  await expect(realRow).toContainText(`E2E 유출 훈련 ${tag}`)

  // ③ 그 실제 행 → 훈련(사유 필수)
  for (const t of ['light', 'dark'] as const) {
    await page.goto('/ko/incidents')
    await theme(page, t)
    await realRow.getByRole('button', { name: '더 보기' }).click()
    await expect(realRow.getByRole('button', { name: '훈련으로 변경' })).toBeVisible()
    if (process.env.SHOT_DIR) {
      await page.waitForTimeout(250)
      await page.screenshot({ path: `${process.env.SHOT_DIR}/switch-menu-${t}.png` })
    }
    await realRow.getByRole('button', { name: '훈련으로 변경' }).click()
    const box = page.getByRole('dialog', { name: '훈련으로 변경' })
    await expect(box.getByLabel('사유', { exact: true })).toHaveAttribute('required', '')
    await expect(box.getByRole('button', { name: '변경' })).toBeDisabled()
    await shot(page, `switch-to-drill-${t}`)
    await box.getByRole('button', { name: '취소' }).click()
  }
  await page.goto('/ko/incidents')
  await realRow.getByRole('button', { name: '더 보기' }).click()
  await realRow.getByRole('button', { name: '훈련으로 변경' }).click()
  const toDrill = page.getByRole('dialog', { name: '훈련으로 변경' })
  await toDrill.getByLabel('사유', { exact: true }).fill('보안 담당이 보낸 모의 메일')
  await toDrill.getByRole('button', { name: '변경' }).click()
  await expect(realRow).toHaveCount(0)
  await expect(page.locator('tr[data-drill]', { hasText: assetNo })).toHaveCount(1)
  await page.goto(`/ko/assets/${assetId}`)
  await expect(page.locator('main')).not.toContainText('분실 의심')

  // ④ 변경 이력 두 줄
  await page.goto('/ko/settings/changes')
  await expect(page.locator('main')).toContainText('실제 사고로 변경')
  await expect(page.locator('main')).toContainText(`유출 의심 · ${assetNo} · 자산 상태 복원`)

  const e = db()
  try {
    await e.incidentDrill.deleteMany({})
  } finally {
    await e.$disconnect()
  }
  expect(errors).toEqual([])
})
