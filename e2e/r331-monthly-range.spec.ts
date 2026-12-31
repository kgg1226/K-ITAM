import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-331(13-390 ②) — 월별 묶음의 기간 다운로드(연 단위 · 월 단위)와 구획 순서 · 최근 기록 5행 · 변경 이력 링크.
 * 묶음은 수동 생성 api 로 지난 두 달을 만들어 둔다(이미 있으면 그대로). 캡처는 `SHOT_DIR` 이 있을 때만.
 */

/** 한국 달 'YYYY-MM' 에서 n달 앞 */
function kstMonth(back: number): string {
  const d = new Date(Date.now() + 9 * 3_600_000)
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}

/** zip 안 파일 이름 */
function zipNames(z: Buffer): string[] {
  const end = z.length - 22
  let p = z.readUInt32LE(end + 16)
  const out: string[] = []
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const nameLen = z.readUInt16LE(p + 28)
    out.push(z.subarray(p + 46, p + 46 + nameLen).toString('utf8'))
    p += 46 + nameLen
  }
  return out
}

async function ensureBundles(page: Page, periods: string[]) {
  for (const period of periods) {
    const r = await page.request.post('/api/exports', { data: { period } })
    expect([201, 200, 409]).toContain(r.status())
  }
}

const P1 = kstMonth(1)
const P2 = kstMonth(2)

test('연 단위 · 월 단위로 기간의 묶음을 파일 하나로 받는다 (R-331)', async ({ page }) => {
  const errors = watchErrors(page)
  await ensureBundles(page, [P1, P2])
  await page.goto('/ko/exports')

  // 구획 순서 — 새 내보내기 → 월별 묶음 → 최근 내보낸 기록
  const order = await page.locator('.exports > section.card').evaluateAll((els) => els.map((e) => e.className))
  expect(order.map((c) => c.match(/exports__(new|monthly|recent)/)?.[1])).toEqual(['new', 'monthly', 'recent'])

  const monthly = page.locator('.exports__monthly')
  const seg = monthly.getByRole('group', { name: '기간 단위' })
  await expect(seg.getByRole('button', { name: '연 단위' })).toHaveAttribute('aria-pressed', 'true')
  const year = monthly.getByRole('combobox', { name: '연도' })
  await expect(year.locator('option').first()).toHaveText(/^\d{4}년 · \d+개월$/)

  // 연 단위 — 기본은 가장 최근 해. 저장된 묶음이 그 해의 일부면 버튼 title 에 빠진 달 수
  const go = monthly.getByRole('button', { name: '다운로드', exact: true })
  const latestYear = P1.slice(0, 4)
  await expect(year).toHaveValue(latestYear)
  const [y] = await Promise.all([page.waitForEvent('download'), go.click()])
  expect(y.suggestedFilename()).toMatch(new RegExp(`^K-ITAM_월별 묶음_${latestYear}\\d{2}-${latestYear}\\d{2}\\.zip$`))
  const yNames = zipNames(await readFile((await y.path())!))
  expect(yNames).toContain(`월간 내보내기 ${P1}.zip`)
  for (const n of yNames) expect(n).toMatch(new RegExp(`^월간 내보내기 ${latestYear}-\\d{2}\\.zip$`))
  const title = await go.getAttribute('title')
  if (title !== null) expect(title).toMatch(/^묶음 없음 \d+개월 제외$/)

  // 월 단위 — 두 칸의 기본은 가장 최근 묶음의 달. 한 달만 받는다
  await seg.getByRole('button', { name: '월 단위' }).click()
  const from = monthly.getByRole('textbox', { name: '시작 월' })
  const to = monthly.getByRole('textbox', { name: '종료 월' })
  await expect(to).toHaveValue(P1.replace('-', '/'))
  await expect(go).not.toHaveAttribute('title')
  const [m] = await Promise.all([page.waitForEvent('download'), go.click()])
  expect(m.suggestedFilename()).toBe(`K-ITAM_월별 묶음_${P1.replace('-', '')}-${P1.replace('-', '')}.zip`)

  // 두 달 — 연도를 넘을 수도 있다
  await from.fill(P2.replace('-', '/'))
  await from.press('Tab')
  const [two] = await Promise.all([page.waitForEvent('download'), go.click()])
  expect(zipNames(await readFile((await two.path())!))).toEqual([`월간 내보내기 ${P2}.zip`, `월간 내보내기 ${P1}.zip`])

  // 순서가 반대면 요청하지 않는다 — 같은 꼴의 오류 한 줄
  let calls = 0
  page.on('request', (r) => { if (r.url().includes('/api/exports/range')) calls += 1 })
  await from.fill(P1.replace('-', '/'))
  await to.fill(P2.replace('-', '/'))
  await to.press('Tab')
  await go.click()
  await expect(monthly.getByRole('alert')).toHaveText('종료 월이 시작 월보다 앞섭니다.')
  expect(calls).toBe(0)

  // 묶음이 없는 기간은 버튼 비활성
  await from.fill('2023/01')
  await to.fill('2023/02')
  await to.press('Tab')
  await expect(go).toBeDisabled()

  // 최근 내보낸 기록 — 5행 이하, 변경 이력 링크는 즉시 · 월간 내보내기로 필터링
  const recent = page.locator('.exports__recent')
  expect(await recent.locator('tbody tr').count()).toBeLessThanOrEqual(5)
  const all = recent.getByRole('link', { name: '변경 이력에서 전체 보기 →' })
  await expect(all).toHaveAttribute('href', '/ko/settings/changes?entity=instant_export&entity=export_snapshot')
  await all.click()
  await expect(page).toHaveURL(/\/ko\/settings\/changes\?entity=instant_export&entity=export_snapshot$/)
  expect(errors).toEqual([])
})

test('390px — 세그먼트 · 기간 · 버튼이 차례로 다음 줄, 월 두 칸과 "~" 는 한 줄 (R-331)', async ({ page }) => {
  await ensureBundles(page, [P1])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/exports')
  const monthly = page.locator('.exports__monthly')
  await monthly.getByRole('group', { name: '기간 단위' }).getByRole('button', { name: '월 단위' }).click()
  const [a, b] = await monthly.locator('.exports__range-months .date-field').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
  expect(a).toBe(b)
  expect(await overflowsX(page)).toBe(false)
  if (process.env.SHOT_DIR) await monthly.screenshot({ path: `${process.env.SHOT_DIR}/r331-monthly-month-390.png` })
})
