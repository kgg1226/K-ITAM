import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-161 — 소프트웨어 목록 갱신 카드(03-decisions 13-236 · 13-103, 시안 README v1.3).
 * 이 테스트가 만든 소프트웨어 셋(갱신일 10일 지남 · 20일 뒤 · 200일 뒤)을 검색어로 걸러 본다.
 * - 카드 제목은 필터와 같은 "90일 안 갱신", 큰 숫자 = 90일 안 갱신 필터 건수(지난 갱신 포함) = 누른 뒤 목록 건수.
 * - 보조 줄 "90일 안 n건 · 지난 갱신 n건" — 지난 갱신은 위험색, 0건인 쪽은 뺀다. 점은 90일 안의 것만.
 * 캡처(밝은 · 어두운 × 1280px)는 `SHOT_DIR` 이 있을 때만 — 검색어로 걸러 이 테스트의 값만 보인다. 이름은 지어낸 값.
 */
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

async function software(page: Page, name: string, renewIn: number) {
  const sw = await post(page, '/api/account/software', { name, vendor: null, type: 'SAAS', note: null })
  const y = Number(kstDay().slice(0, 4))
  await post(page, '/api/cost/contracts', {
    name: `${name} 계약`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: `${y - 1}-01-01`, endDate: kstDay({ days: renewIn }), renewDate: kstDay({ days: renewIn }), autoRenew: false, softwareIds: [sw.id],
  })
}

test('90일 안 갱신 카드 — 큰 숫자 = 필터 건수(지난 갱신 포함), "90일 안 n건 · 지난 갱신 n건" (R-161)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  await software(page, `예시 지난 도구 ${tag}`, -10)
  await software(page, `예시 다가올 도구 ${tag}`, 20)
  await software(page, `예시 먼 도구 ${tag}`, 200)

  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.goto(`/ko/software?q=${encodeURIComponent(tag)}`)
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    const card = region(page, '90일 안 갱신')
    await expect(card.locator('.info-card__big')).toHaveText('2 건')
    await expect(card.locator('.sw-renew__split')).toHaveText('90일 안 1건 · 지난 갱신 1건')
    await expect(card.locator('.sw-renew__split .is-bad')).toHaveText('지난 갱신 1건')
    // 점 · 이름은 90일 안의 것만 — 200일 뒤 · 지난 것은 점이 없다
    await expect(card.locator('.sw-renewline__dot')).toHaveCount(1)
    await expect(card).toContainText(`가장 이른 것 · 예시 다가올 도구 ${tag}`)
    // 필터 칩 "90일 안 갱신" 건수와 같다
    await expect(page.locator('a.status-btn', { hasText: '90일 안 갱신' }).locator('.status-btn__count')).toHaveText('2')
    expect(await overflowsX(page)).toBe(false)
    if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/r161-renew-card-${theme}-1280.png` })
  }

  // 위험색 — 지난 갱신 글자는 보조 줄의 다른 글자와 색이 다르다
  const card = region(page, '90일 안 갱신')
  const bad = await card.locator('.sw-renew__split .is-bad').evaluate((el) => getComputedStyle(el).color)
  const plain = await card.locator('.sw-renew__split').evaluate((el) => getComputedStyle(el).color)
  expect(bad).not.toBe(plain)

  // 카드 제목을 누르면 90일 안 갱신 필터 — 목록이 카드 숫자와 같은 2건
  await card.getByRole('link', { name: '90일 안 갱신' }).click()
  await expect(page).toHaveURL(/state=renew/)
  await expect(page.locator('.software__table tbody tr')).toHaveCount(2)

  // 지난 갱신만 있으면 — 큰 숫자 1, 보조 줄은 "지난 갱신 1건" 만, 점 · 빈 안내 없음
  await page.goto(`/ko/software?q=${encodeURIComponent(`예시 지난 도구 ${tag}`)}`)
  const only = region(page, '90일 안 갱신')
  await expect(only.locator('.info-card__big')).toHaveText('1 건')
  await expect(only.locator('.sw-renew__split')).toHaveText('지난 갱신 1건')
  await expect(only.locator('.sw-renewline__dot')).toHaveCount(0)
  await expect(only.locator('.info-card__empty')).toHaveCount(0)

  // 90일 안만 있으면 — "90일 안 1건" 만
  await page.goto(`/ko/software?q=${encodeURIComponent(`예시 다가올 도구 ${tag}`)}`)
  await expect(region(page, '90일 안 갱신').locator('.sw-renew__split')).toHaveText('90일 안 1건')

  // 0건 — 큰 숫자 "0 건" 과 안내 줄은 그대로, 보조 줄 없음(리뷰 214). 200일 뒤 것만 걸러 본다
  await page.goto(`/ko/software?q=${encodeURIComponent(`예시 먼 도구 ${tag}`)}`)
  const none = region(page, '90일 안 갱신')
  await expect(none.locator('.info-card__big')).toHaveText('0 건')
  await expect(none.locator('.sw-renew__split')).toHaveCount(0)
  await expect(none.locator('.info-card__empty')).toHaveText('90일 안에 갱신할 소프트웨어가 없습니다')
  if (process.env.SHOT_DIR) await none.screenshot({ path: `${process.env.SHOT_DIR}/r161-renew-card-empty-light-1280.png` })

  expect(errors).toEqual([])
})
