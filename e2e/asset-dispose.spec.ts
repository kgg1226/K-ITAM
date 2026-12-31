import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 폐기 확인과 폐기 목록(03-decisions 13-10 · 03-flows "폐기 확인과 폐기 목록" · 01-structure R-35).
 * 자산 상세의 "폐기" 는 자산번호 · 시리얼을 다시 적고 사유를 적어야 켜지고, 서버도 같은 대조를 한다.
 * 폐기한 자산은 자산 화면의 탭 "폐기" 에 사유와 함께 나온다. 빈 DB 를 전제하지 않는다 — 자기가 만든 자산만 본다.
 */

const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('폐기 확인 — 자산번호 · 시리얼을 다시 적고 사유를 적어야 폐기되고, 폐기 목록에 사유와 함께 나온다', async ({ page }) => {
  const tag = uniqueTag(6)
  const serial = `E2E-DSP-${tag}`
  const made = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 폐기 ${tag}`, serial, classId: null, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }

  // ── 화면을 건너 api 를 불러도 서버가 다시 대조한다 ──
  const bad = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: 'WRONG', reason: '테스트' },
  })
  expect(bad.status()).toBe(400)
  expect(((await bad.json()) as { message: string }).message).toBe('시리얼이 맞지 않습니다.')

  // ── 상세의 "폐기" — 다시 적기 전에는 단추가 꺼져 있다 ──
  await page.goto(`/ko/assets/${id}`)
  await page.locator('.actions__row').getByRole('button', { name: '폐기' }).click()
  const box = page.getByRole('group', { name: '폐기' })
  const go = box.getByRole('button', { name: '폐기' })
  await expect(box).toContainText('복원할 수 없습니다')
  await expect(go).toBeDisabled()
  await box.getByLabel('자산번호 다시 적기').fill('NB-0000-0000')
  await expect(box).toContainText('자산번호가 맞지 않습니다.')
  await expect(go).toBeDisabled()
  // 대소문자 · 앞뒤 빈칸은 따지지 않는다
  await box.getByLabel('자산번호 다시 적기').fill(` ${assetNo.toLowerCase()} `)
  await box.getByLabel('시리얼 다시 적기').fill(serial.toLowerCase())
  await expect(box).toContainText('폐기 사유를 입력하십시오.')
  await expect(go).toBeDisabled()
  await box.getByLabel('폐기 사유').fill('노후로 수리 불가')
  await expect(go).toBeEnabled()
  await go.click()
  await expect(page.locator('.page-head')).toContainText('폐기')
  await expect(page.locator('.actions__row')).toHaveCount(0)

  // ── 폐기 목록 — 탭 "폐기", 사유 · 확인서 없음 ──
  await page.goto('/ko/assets')
  await page.getByRole('navigation', { name: '화면 묶음' }).getByRole('link', { name: '폐기' }).click()
  await expect(page).toHaveURL(/\/ko\/disposed/)
  const row = page.locator('.disposed__table tbody tr').filter({ hasText: assetNo })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(`E2E 폐기 ${tag}`)
  await expect(row).toContainText(serial)
  await expect(row).toContainText('노후로 수리 불가')
  await expect(row).toContainText('없음')
  // 맨 위가 방금 폐기한 것 — 최근이 위
  await expect(page.locator('.disposed__table tbody tr').first()).toContainText(assetNo)
  // 자산번호를 누르면 상세
  await row.getByRole('link', { name: assetNo }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}$`))
})

/** 폐기한 자산 하나를 만든다(api) — 폐기 목록이 비지 않게 */
async function disposedAsset(page: import('@playwright/test').Page, tag: string) {
  const serial = `E2E-DSP2-${tag}`
  const made = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 폐기 틀 ${tag}`, serial, classId: null, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  const done = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: serial, reason: '테스트 — 폐기 화면 틀' },
  })
  expect(done.ok()).toBe(true)
  return assetNo
}

test('폐기 목록 — 탭 줄 · 제목 자리가 보안 지원 종료와 같고, 1280px 에서 확인서 열이 가로 스크롤 없이 래퍼 안에 있다(리뷰 R-63 다)', async ({ page }) => {
  await disposedAsset(page, uniqueTag(6))
  await page.setViewportSize({ width: 1280, height: 900 })
  const spots = async (url: string) => {
    await page.goto(url)
    const tab = await page.getByRole('navigation', { name: '화면 묶음' }).getByRole('link', { name: '보안 지원 종료', exact: true }).boundingBox()
    const h1 = await page.getByRole('heading', { level: 1 }).boundingBox()
    return { tab: [tab!.x, tab!.y], h1: [h1!.x, h1!.y] }
  }
  const eol = await spots('/ko/eol')
  const disposed = await spots('/ko/disposed')
  expect(disposed).toEqual(eol)

  const wrap = page.getByRole('region', { name: '폐기한 자산' })
  expect(await wrap.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const w = (await wrap.boundingBox())!
  const cert = (await wrap.getByRole('columnheader', { name: '확인서' }).boundingBox())!
  expect(cert.x + cert.width).toBeLessThanOrEqual(w.x + w.width + 0.5)
  // 글자에 맞춘 열(폐기 시각 · 자산번호 · 확인서)은 1280px 에서 잘리지 않는다 — 폐기 시각는 시각까지 적는다
  const first = wrap.locator('tbody tr').first()
  for (const i of [0, 1, -1]) {
    const cell = i < 0 ? first.locator('td').last() : first.locator('td').nth(i)
    expect(await cell.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }

  // 390px 는 지금처럼 표만 옆으로 민다 — 문서는 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/disposed')
  expect(await page.getByRole('region', { name: '폐기한 자산' }).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  // 스크롤 래퍼 안에서도 폐기 시각는 시각까지 잘리지 않는다(리뷰 R-166)
  const at = page.getByRole('region', { name: '폐기한 자산' }).locator('tbody tr').first().locator('td').first()
  await expect(at).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
  expect(await at.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('폐기 기간 — 날짜를 적고 칸을 벗어나면(Tab) 거르고, 종료일이 시작일보다 앞서면 거르지 않고 안내한다(리뷰 R-63 마 · R-382, 13-152 ② · 13-425 ②)', async ({ page }) => {
  const assetNo = await disposedAsset(page, uniqueTag(6))
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/disposed')
  await page.waitForLoadState('networkidle')
  // Enter 없이 Tab — 주소에 from 이 붙는다
  await page.getByLabel('폐기일 시작', { exact: true }).fill('2000/01/01')
  await page.getByLabel('폐기일 시작', { exact: true }).press('Tab')
  await expect.poll(() => new URL(page.url()).searchParams.get('from')).toBe('2000-01-01')
  await expect(page.getByLabel('폐기일 시작', { exact: true })).toHaveValue('2000/01/01')
  await expect(page.locator('#period-err')).toHaveCount(0)
  await expect(page.locator('.disposed__table tbody tr').filter({ hasText: assetNo })).toHaveCount(1)

  // 거꾸로 — 끝일이 시작일보다 앞선다. 거르지 않고(방금 폐기한 자산이 그대로) 칸 아래 안내
  await page.waitForLoadState('networkidle')
  await page.getByLabel('폐기일 끝', { exact: true }).fill('1999/12/31')
  await page.getByLabel('폐기일 끝', { exact: true }).press('Tab')
  await expect.poll(() => new URL(page.url()).searchParams.get('to')).toBe('1999-12-31')
  // 문구 · 판정은 다른 기간 칸과 같다(13-425 ② · 리뷰 R-382)
  await expect(page.getByRole('alert').filter({ hasText: '종료일이' })).toHaveText('종료일이 시작일보다 앞섭니다.')
  await expect(page.locator('.disposed__table tbody tr').filter({ hasText: assetNo })).toHaveCount(1)
  await expect(page.getByLabel('폐기일 끝', { exact: true })).toHaveAttribute('aria-describedby', 'period-err')
  await expect(page.getByLabel('폐기일 끝', { exact: true })).toHaveAttribute('aria-invalid', 'true')
})
