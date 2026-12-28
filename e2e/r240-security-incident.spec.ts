import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-240 — 분실 처리를 보안 사고로 넓힘(03-flows 8, 13-286, 디자인 합의 2026-12-20).
 * - 신고 화면 "종류" 선택(기본 분실) → 자산 머리 태그 "사고 · 악성코드".
 * - 보안 사고 탭: 값 줄(올해 종류별, 0 인 종류는 뺌) · "종류" 선택 칸 · 판정 대기 표의 종류 태그 · "판정 대기" 칩 · 확인 항목 n(접힘).
 * - 분실 외 종류의 판정 "조치 완료" · "종결 — 사고 아님" — 조치 완료는 사고 없음으로 돌아간다.
 * 이 테스트가 만든 자산만 본다(이름의 꼬리 글자로 찾는다). 이름은 지어낸 값이다.
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function asset(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name, classId: null } })
  expect(res.status()).toBeLessThan(300)
  return ((await res.json()) as { id: string }).id
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test('보안 사고 — 종류를 골라 신고하고, 탭에서 종류별로 보고 판정한다 (R-240)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const malware = await asset(page, `예시 노트북 ${tag} 가`)
  const leak = await asset(page, `예시 노트북 ${tag} 나`)
  const loss = await asset(page, `예시 노트북 ${tag} 다`)

  // 신고 화면 — "종류" 기본은 분실, 악성코드를 골라 신고하면 자산 머리 태그가 "사고 · 악성코드"
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/incidents/report?asset=${malware}`)
  const kind = page.locator('.incidents__report select')
  await expect(kind).toHaveValue('LOSS')
  await kind.selectOption({ label: '악성코드' })
  await page.locator('.incidents__report input').fill('메일 첨부 파일 실행 뒤 백신 경고')
  await page.click('.incidents__report button[type=submit]')
  await page.waitForURL(`**/assets/${malware}`)
  await expect(page.locator('.page-head .chip--suspect_lost')).toHaveText('사고 · 악성코드')

  // 나머지 둘은 api 로 — 유출 의심 · 종류 없이(= 분실)
  expect((await page.request.post('/api/loss/report', { data: { assetId: leak, kind: 'LEAK', reason: '외부 메일로 파일 보냄' } })).ok()).toBe(true)
  expect((await page.request.post('/api/loss/report', { data: { assetId: loss, reason: '지하철에 두고 내림' } })).ok()).toBe(true)
  // 목록에 없는 종류는 받지 않는다
  const bad = await asset(page, `예시 노트북 ${tag} 라`)
  expect((await page.request.post('/api/loss/report', { data: { assetId: bad, kind: 'FIRE', reason: 'x' } })).status()).toBe(400)

  await page.goto('/ko/incidents')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('보안 사고')
  // 값 줄 — 올해, 신고가 있는 종류만
  const year = page.locator('.incidents__year')
  await expect(year).toContainText('악성코드')
  await expect(year).toContainText('유출 의심')
  expect(await year.getAttribute('title')).toBeTruthy()
  if (process.env.E2E_EMPTY_DB) await expect(year).toHaveText(/^\d{4}년 · 분실 1 · 악성코드 1 · 유출 의심 1$/)

  const rows = page.locator('#awaiting + * .incidents__table tbody tr')
  const rowOf = (s: string) => rows.filter({ hasText: `${tag} ${s}` })
  await expect(rowOf('가').locator('.incidents__kind')).toHaveText('악성코드')
  await expect(rowOf('가').locator('.chip')).toHaveText('판정 대기')
  await expect(rowOf('다').locator('.incidents__kind')).toHaveText('분실')
  await expect(rowOf('다').locator('.chip')).toHaveText('분실 의심')
  // 확인 항목 — 기본 접힘, 종류마다 다르다
  const checks = rowOf('가').locator('details.incidents__checks')
  await expect(checks.locator('summary')).toHaveText('확인 항목 3')
  expect(await checks.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false)
  await expect(rowOf('다').locator('details.incidents__checks summary')).toHaveText('확인 항목 5')
  // 판정 버튼 — 분실 외 종류는 "조치 완료" · "종결 — 사고 아님", 분실은 그대로
  await expect(rowOf('가').getByRole('button', { name: '조치 완료' })).toBeVisible()
  await expect(rowOf('가').getByRole('button', { name: '종결 — 사고 아님' })).toBeVisible()
  await expect(rowOf('다').getByRole('button', { name: '분실 확정' })).toBeVisible()

  // "종류" 선택 칸 — 유출 의심만
  await page.goto('/ko/incidents?kind=LEAK')
  await expect(page.locator('#kind')).toHaveValue('LEAK')
  await expect(rowOf('나')).toHaveCount(1)
  await expect(rowOf('가')).toHaveCount(0)
  await expect(rowOf('다')).toHaveCount(0)

  // 캡처 — 판정 앞, 밝은 · 어두운 테마 390 · 1280
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 1280]) {
      await view(page, '/ko/incidents', theme, width)
      if (width === 390) expect(await overflowsX(page)).toBe(false)
      await shot(page, `r240-incidents-${theme}-${width}`)
    }
  }
  await view(page, `/ko/assets/${malware}`, 'light', 1280)
  await shot(page, 'r240-asset-head-light-1280')
  await view(page, `/ko/incidents/report?asset=${bad}`, 'light', 390)
  await shot(page, 'r240-report-light-390')

  // 악성코드 조치 완료 → 사고 없음으로 돌아가 표에서 빠지고, 분실 확정 표에도 오르지 않는다
  await view(page, '/ko/incidents', 'light', 1280)
  await rowOf('가').locator('.incidents__judge input').fill('백신 검사 · 재설치')
  await rowOf('가').getByRole('button', { name: '조치 완료' }).click()
  await expect(rowOf('가')).toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator('.incidents__table tr').filter({ hasText: `${tag} 가` })).toHaveCount(0)
  await page.goto(`/ko/assets/${malware}`)
  await expect(page.locator('.page-head .chip--suspect_lost, .page-head .chip--lost')).toHaveCount(0)

  // 되돌린다 — 남은 둘은 종결
  await page.goto('/ko/incidents')
  for (const s of ['나', '다']) {
    await rowOf(s).locator('.incidents__judge input').fill('테스트 정리')
    await rowOf(s).locator('button:has-text("종결")').click()
    await expect(rowOf(s)).toHaveCount(0, { timeout: 15_000 })
  }
  expect(errors).toEqual([])
})
