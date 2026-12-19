import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-232 — 화면 문구를 상용 한자어 · 외래어로 줄임(03-decisions 13-279).
 * 바뀐 말이 많은 화면을 390 · 1280 으로 열어 가로 넘침이 없고, 물러난 말이 화면 글에 없음을 본다.
 * 문구 자체의 가드는 tests/arch/glossary.test.ts("쓰지 않는 말" 표)가 한다 — 여기서는 폭과 실제 화면.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r232/). 캡처 DB 는 예시 데이터만 든 빈 DB.
 */

const OLD = ['고르십시오', '고르기', '되돌리기', '내려받기', '조건 풀기', '비밀번호 틀림', '남은 날', '개인정보 가림', '파일 올리기', '단추', '일회성 몫', '단가로 셈', '계약으로 셈']

const PAGES: [string, string][] = [
  ['dashboard', '/ko'],
  ['accounts', '/ko/accounts?view=all'],
  ['disposed', '/ko/disposed'],
  ['checks', '/ko/settings/checks'],
  ['assets', '/ko/assets'],
  ['exports', '/ko/exports'],
  ['login-log', '/ko/settings/login-log'],
]

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function check(page: Page, name: string, url: string, width: number) {
  await page.goto(url)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(page.locator('main h1').first()).toBeVisible()
  const text = await page.locator('main').innerText()
  for (const w of OLD) expect(text.includes(w), `${name} ${width}px — "${w}"`).toBe(false)
  expect(await overflowsX(page), `${name} ${width}px 가로 넘침`).toBe(false)
  await shot(page, `${name}-${width}`)
}

for (const width of [390, 1280]) {
  test(`바뀐 문구 화면 — ${width}px 에서 넘침 없음 · 물러난 말 없음(리뷰 R-232)`, async ({ page }) => {
    test.setTimeout(120_000)
    const errs = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    for (const [name, url] of PAGES) await check(page, name, url, width)

    // 자산 목록 — 한 줄을 선택하면 "선택한 항목 일괄 처리" 막대
    await page.goto('/ko/assets')
    const first = page.locator('main tbody input[type=checkbox]').first()
    if (await first.count()) {
      await first.check()
      await expect(page.getByRole('region', { name: '선택한 항목 일괄 처리' })).toBeVisible()
      expect(await overflowsX(page), `assets-bulk ${width}px`).toBe(false)
      await shot(page, `assets-bulk-${width}`)
    }

    // 계약 상세 — 첫 계약
    const contracts = (await (await page.request.get('/api/cost/contracts')).json()) as { id: string }[]
    if (contracts.length) await check(page, 'contract', `/ko/contracts/${contracts[0]!.id}`, width)

    expect(errs).toEqual([])
  })
}
