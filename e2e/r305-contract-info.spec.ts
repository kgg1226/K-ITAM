import { expect, test, type Page } from '@playwright/test'
import { overflowsX, softwareNamed, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-305 — 계약 등록 · 갱신 · 해지 화면 인포그래픽(03-decisions 13-374 ③, 기준 그림 mockup/infographic-1226/contract.png).
 *
 * - 해지 창: 안내 문단 대신 열두 달 막대 — 결제가 붙은 달 ✓ · 해지 달까지 달 숫자 · 다음 달부터 0. 막대 아래 "해지 6월".
 * - 보관 창: "✕ 갱신 목록 · ✕ 만료 알림 · ✓ 비용" 한 줄. 삭제 창은 "복원할 수 없습니다" 를 남긴다.
 * - 갱신 등록: 머리 설명 문단 대신 앞 계약 · 이 계약 두 막대, 갱신일 주황 핀 title, "앞 계약에서 채운 칸 7" 태그 title.
 * - 기간 안내 문장 없음(기간 칸 title), 종료일을 고치면 "직접". 외화 자동 적용은 체크 칸 title, 고시가 없으면 붉은 오류 한 줄.
 *
 * 캡처는 `SHOT_DIR` 이 있을 때만. 이 테스트가 만든 계약은 끝에 지운다(결제를 먼저 지운다). 이름은 지어낸 것이다(03-decisions 13-150).
 */
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const dark = async (page: Page) => {
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

test('계약 해지 · 보관 · 삭제 창과 갱신 등록 — 열두 달 막대 · 한 줄 · 두 막대, 삭제 경고 문장은 남음 (R-305)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const sw = await softwareNamed(page, 'E2E 계약 인포그래픽 대상 고정')
  const made: string[] = []
  const payments: string[] = []
  try {
    const base = {
      vendor: '예시 벤더', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2027-01-01', endDate: '2027-12-31', renewDate: '2027-12-01', autoRenew: false, softwareIds: [sw.id],
    }
    const c = await post(page, '/api/cost/contracts', { ...base, name: `E2E 해지 막대 ${tag}` })
    made.push(c.id)
    for (const period of ['2027-01', '2027-02']) {
      const p = await post(page, '/api/cost/payments', {
        contractId: c.id, paidAt: `${period}-05`, amountForeign: null, currency: null, fxRate: null, fxSource: null,
        amountKrw: '100000', note: null, period,
      })
      payments.push(p.id)
    }

    // ── 해지 창 — 열두 달 막대 ──
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/contracts/${c.id}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page.locator('.contract__tools').getByRole('button', { name: '해지 처리' }).click()
    const confirm = page.locator('.contract__confirm')
    await page.fill('#termOn', '2027/06/15')
    const bar = confirm.getByRole('img', { name: '해지한 달까지는 비용이 남고 다음 달부터 0 이 됩니다. 이미 결제가 붙은 달은 남습니다.' })
    await expect(bar.locator('.term-bar__cell')).toHaveText(['✓', '✓', '3', '4', '5', '6', '0', '0', '0', '0', '0', '0'])
    await expect(bar.locator('.term-bar__axis')).toContainText('해지 6월')
    await expect(confirm.getByRole('button', { name: '해지 처리' })).toHaveAccessibleDescription(/해지한 달까지는 비용이 남고/)
    await shot(page, 'terminate-1280-light')
    // 해지일을 바꾸면 막대도 바뀐다
    await page.fill('#termOn', '2027/03/31')
    await expect(bar.locator('.term-bar__cell')).toHaveText(['✓', '✓', '3', '0', '0', '0', '0', '0', '0', '0', '0', '0'])
    await confirm.getByRole('button', { name: '취소' }).click()

    // ── 보관 창 — 한 줄 ──
    await page.locator('.contract__tools').getByRole('button', { name: '보관', exact: true }).click()
    await expect(page.locator('.contract__archive-line')).toHaveText(/✕ 갱신 목록 · ✕ 만료 알림 · ✓ 비용/)
    await shot(page, 'archive-1280-light')
    await page.locator('.contract__confirm').getByRole('button', { name: '취소' }).click()

    // ── 삭제 창 — "복원할 수 없습니다" 는 남는다(결제 없는 계약) ──
    const d = await post(page, '/api/cost/contracts', { ...base, name: `E2E 삭제 문장 ${tag}` })
    made.push(d.id)
    await page.goto(`/ko/contracts/${d.id}`)
    await page.locator('.contract__tools').getByRole('button', { name: '삭제' }).click()
    await expect(page.locator('.contract__confirm')).toContainText('복원할 수 없습니다.')
    await page.locator('.contract__confirm').getByRole('button', { name: '취소' }).click()

    // ── 갱신 등록 — 두 막대 · 핀 · 채운 칸 태그, 머리 설명 문단 없음 ──
    await page.goto(`/ko/contracts/new?renewFrom=${c.id}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    const main = page.locator('main')
    await expect(main).not.toContainText('이전 계약의 대상 · 이름 · 공급자')
    await expect(main).not.toContainText('종료일을 수정하면')
    const bars = page.getByRole('img', { name: /^이전 계약 2027\/01\/01 ~ 2027\/12\/31 12개월, 이 계약 2028\/01\/01 ~ 2028\/12\/31 12개월, 갱신일 2028\/12\/01$/ })
    await expect(bars).toBeVisible()
    await expect(bars.locator('.renew-bars__name')).toHaveText(['이전 계약 12개월', '12개월'])
    await expect(bars.locator('.renew-bars__pin')).toHaveAttribute('title', '갱신일 2028/12/01')
    const filled = page.locator('.renew-bars__head .tag')
    await expect(filled).toHaveText('이전 계약에서 채운 칸 7')
    await expect(filled).toHaveAttribute('title', /^대상 · 이름 · 공급자 · 주기 · 금액 · 통화 · 자동 갱신\./)
    // 기간 칸 title, 종료일을 고치면 "직접"
    const term = page.getByRole('group', { name: '기간' })
    await expect(term).toHaveAttribute('title', /^1개월 · 1년 · 기타/)
    await expect(term.getByRole('radio', { name: '1년' })).toBeChecked()
    await shot(page, 'renew-1280-light')
    await page.getByLabel('종료일', { exact: true }).fill('2028/10/31')
    await expect(term.getByRole('radio', { name: '직접' })).toBeChecked()
    await expect(bars).toHaveCount(0)
    await expect(page.getByRole('img', { name: /이 계약 2028\/01\/01 ~ 2028\/10\/31/ })).toBeVisible()

    // 외화 — 자동 적용 체크 칸 title, 고시가 없으면 붉은 오류 한 줄(저장 때와 같은 문장)
    await page.locator('#currency').fill('USD')
    const auto = page.getByRole('checkbox', { name: '고시 환율 자동 적용' })
    await expect(auto).toBeChecked()
    await expect(page.locator('.contract-form__fx label.inline-check')).toHaveAttribute('title', /한국수출입은행 매매기준율을 가져옵니다/)
    const fxError = page.locator('.contract-form__fx .field-error')
    const fxTag = page.locator('.contract-form__fx .tag')
    await expect(fxError.or(fxTag)).toBeVisible()
    if (await fxTag.count()) await expect(fxTag).toHaveText(/^기준일 2028\/12\/01 · /)
    else await expect(fxError).toContainText('USD 고시')
    await auto.uncheck()
    await expect(fxError).toHaveCount(0)
    await expect(fxTag).toHaveCount(0)
    await page.locator('#currency').fill('KRW')

    await dark(page)
    await shot(page, 'renew-1280-dark')
    await page.goto(`/ko/contracts/${c.id}`)
    await dark(page)
    await page.locator('.contract__tools').getByRole('button', { name: '해지 처리' }).click()
    await page.fill('#termOn', '2027/06/15')
    await shot(page, 'terminate-1280-dark')

    // 390px — 두 막대 · 열두 달 막대가 옆으로 밀리지 않는다
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/ko/contracts/${c.id}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page.locator('.contract__tools').getByRole('button', { name: '해지 처리' }).click()
    await page.fill('#termOn', '2027/06/15')
    await expect(page.locator('.term-bar__cell')).toHaveCount(12)
    // 계약 상세 사실 구획(.contract__facts)의 390px 넘침은 이 변경 전부터 있다(다듬기 PR 몫) — 막대 · 확인 칸만 본다
    for (const sel of ['.contract__confirm', '.term-bar', '.term-bar__axis']) {
      const box = (await page.locator(sel).boundingBox())!
      expect(box.x + box.width, sel).toBeLessThanOrEqual(390)
    }
    await shot(page, 'terminate-390-light')
    await page.goto(`/ko/contracts/new?renewFrom=${c.id}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await expect(page.locator('.renew-bars')).toBeVisible()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'renew-390-light')
    expect(errors).toEqual([])
  } finally {
    for (const p of payments) await page.request.delete(`/api/cost/payments/${p}`)
    for (const id of made) await page.request.delete(`/api/cost/contracts/${id}`)
  }
})
