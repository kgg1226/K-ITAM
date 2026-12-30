import { expect, test, type Page } from '@playwright/test'
import { settleAudit, watchErrors } from './helpers'

/**
 * 리뷰 R-317 — 정기 점검 자동 완료(03-flows 26 "자동 완료", 03-decisions 13-385, screens 정기 점검 · 실사, 기준 그림 periodic-auto-1229).
 * ① 미확인이 있는 회차의 [회차 마감] 확인 창 — 마지막 줄 "미확인 n대 · 정기 점검은 직접 기록"(취소해 회차는 그대로).
 * ② 미확인 0대로 마감 → 정기 점검 연 1회 "자산 실사" 올해 줄 "완료 · 날짜 · 점검자" 뒤 회색 "자동" 태그, title "실사 회차 마감으로 기록 · 날짜".
 * ③ 구성도 새 버전 저장 → "구성도 현행화" 올해 줄에 같은 태그, title "구성도 새 버전 저장으로 기록 · 날짜".
 * 지난해 줄이 먼저 보이므로(03-flows 26 "기한 지남") 지난해 기록을 먼저 직접 남긴다 — 이미 있으면 409 그대로.
 * 올해 기록은 앞선 테스트(r80 · r95 · r191)의 마감 · 저장이 먼저 남겼을 수 있다 — 그 기록도 출처가 같아 태그가 붙는다.
 * 자산 · 그림은 지어낸 것이다(03-decisions 13-150). 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date())
const lastYear = String(Number(year) - 1)
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const DAY = /\d{4}\/\d{2}\/\d{2}/
const row = (page: Page, task: string) => page.locator(`tr.checks__row[data-task="${task}"]`)

async function lastYearDone(page: Page, task: string) {
  const res = await page.request.post('/api/settings/checks', { data: { task, period: lastYear, result: 'OK', memo: '' } })
  expect([201, 409], `${task} ${lastYear} ${res.status()}`).toContain(res.status())
}

test('정기 점검 자동 완료 — 회차 마감 · 구성도 저장 뒤 "자동" 태그, 미확인이 있는 마감의 확인 창 (R-317)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await lastYearDone(page, 'ASSET_AUDIT')
  await lastYearDone(page, 'NETWORK_MAP_REVIEW')

  // 열린 회차가 있으면 미확인 없이 닫는다(r95 와 같은 길)
  await settleAudit(page)
  await page.goto('/ko/audit')
  if (await page.locator('.audit__controls').count()) {
    await page.click('.audit__controls button')
    await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  }

  // ① 미확인이 있는 회차 — 확인 창 마지막 줄. 취소하면 회차는 열린 채.
  // 확인 창은 미확인이 있어야 뜬다 — 앞선 테스트가 자산을 만들었는지에 기대지 않고 자산 한 대를 둔다(CI 묶음 순서가 바뀌면 자산 0대일 수 있다)
  const made = await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E R-317 실사 자산 ${Date.now()}`, classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(made.status()).toBe(201)
  await page.fill('.audit__open input', `E2E R-317 실사 ${Date.now()}`)
  await page.click('.audit__open button[type=submit]')
  await expect(page.locator('.audit__controls')).toBeVisible({ timeout: 15_000 })
  const asked = new Promise<string>((done) => page.once('dialog', async (d) => { done(d.message()); await d.dismiss() }))
  await page.click('.audit__controls button')
  const lines = (await asked).split('\n')
  expect(lines).toHaveLength(2)
  expect(lines[1]).toMatch(/^미확인 \d+대 · 정기 점검은 직접 기록$/)
  expect(lines[1]!.match(/\d+/)![0]).toBe(lines[0]!.match(/(\d+)대/)![1])
  await expect(page.locator('.audit__controls')).toBeVisible()

  // ② 모두 확인한 뒤 마감 — 확인 창 없이 닫힌다
  await settleAudit(page)
  await page.reload()
  await page.click('.audit__controls button')
  await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })

  // ③ 구성도 새 버전
  const up = await page.request.post('/api/network-map', {
    multipart: { file: { name: 'e2e-r317.png', mimeType: 'image/png', buffer: PNG }, note: 'E2E R-317 현행화' },
  })
  expect(up.status()).toBe(201)

  await page.goto('/ko/settings/checks')
  // 완료한 줄은 구획마다 "완료 n건" 으로 접혀 있다(13-326 · 리뷰 R-278) — 펼쳐서 본다
  for (const s of await page.locator('.checks__fold--done summary').all()) await s.click()
  for (const [task, title] of [['ASSET_AUDIT', '실사 회차 마감으로 기록'], ['NETWORK_MAP_REVIEW', '구성도 새 버전 저장으로 기록']] as const) {
    const r = row(page, task)
    await expect(r.locator('.checks__period')).toHaveText(year)
    const state = r.locator('.checks__state')
    await expect(state).toContainText(/^완료 · /)
    const t = state.locator('.tag.tag--quiet', { hasText: '자동' })
    await expect(t).toBeVisible()
    expect(await t.getAttribute('title')).toMatch(new RegExp(`^${title} · ${DAY.source}$`))
  }
  // 직접 기록한 지난해 줄과 다른 업무에는 태그가 없다
  await expect(row(page, 'PERMISSION_REVIEW').locator('.checks__state .tag')).toHaveCount(0)
  await shot(page, 'r317-checks-light-1280')
  await page.setViewportSize({ width: 390, height: 900 })
  await shot(page, 'r317-checks-light-390')
  expect(errors).toEqual([])
})
