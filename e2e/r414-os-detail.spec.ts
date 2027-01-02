import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-414 — OS 상세 버전(03-decisions 13-444, screens/lifecycle "OS 상세 버전").
 * 등록 · 수정 화면의 입력 칸, 자산 상세의 두 줄(값 · 기록일), 변경 이력 한 줄, 보안 지원 종료 화면의 "상세 버전이 없는 자산" 건수 링크를 본다.
 * 수정 전에는 칸이 없어 빌드 번호를 적을 곳이 없었다. 이름은 지어낸 것이다(03-decisions 13-150). 만든 자료는 지우지 않는다(이름에 태그).
 */
const blank = { serial: null, classId: null, attrs: {}, model: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function newAsset(page: Page, data: Record<string, unknown>): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, ...data } })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

for (const width of [1280, 390]) {
  test(`등록 · 수정 · 상세 · 이력 — ${width}px`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 1000 })
    const name = `E2E 상세 버전 ${uniqueTag(6)}`

    // 등록 화면 — OS 칸 바로 뒤에 입력 칸
    await page.goto('/ko/assets/new')
    await expect(page.getByLabel('OS 상세 버전')).toHaveAttribute('placeholder', '예: 26100.10253')

    const id = await newAsset(page, { name, osProduct: 'windows', osDetail: '10.0.26100.2605' })
    await page.goto(`/ko/assets/${id}`)
    const dd = page.locator('.asset-page__os-detail')
    await expect(dd.locator('> .num')).toHaveText('26100.2605')
    await expect(dd.locator('.asset-page__os-detail-at')).toContainText('기록')
    // 수집하지 않은 값이라 "자동" 태그가 없다
    await expect(dd.locator('.tag')).toHaveCount(0)

    await page.goto(`/ko/assets/${id}/edit`)
    const field = page.locator('#osDetail')
    await expect(field).toHaveValue('26100.2605')
    await field.fill('26100.3037')
    await page.click('.asset-form button[type=submit]')
    await page.waitForURL(new RegExp(`/ko/assets/${id}$`))
    await expect(dd.locator('> .num')).toHaveText('26100.3037')
    await expect(page.locator('.asset-history li').first()).toContainText('OS 상세 버전 26100.2605 → 26100.3037')

    // 비우면 상세에서 줄이 사라진다
    await page.goto(`/ko/assets/${id}/edit`)
    await page.locator('#osDetail').fill('')
    await page.click('.asset-form button[type=submit]')
    await page.waitForURL(new RegExp(`/ko/assets/${id}$`))
    await expect(dd).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('보안 지원 종료 — 상세 버전이 없는 자산 건수를 누르면 그 조건의 자산 목록', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })
  const name = `E2E 상세 버전 없음 ${uniqueTag(6)}`
  await newAsset(page, { name, osProduct: 'windows', osDetail: null })
  await page.goto('/ko/eol')
  const link = page.locator('.eol__detail-none a')
  await expect(link).toHaveText(/^\d[\d,]*대$/)
  const count = Number((await link.innerText()).replace(/[^\d]/g, ''))
  await link.click()
  await page.waitForURL(/\/ko\/assets\?.*osDetail=none/)
  await expect(page.locator('.work-condition')).toContainText('OS 상세 버전 없음')
  // 목록 건수가 링크의 건수와 같다
  await expect(page.locator('.work-condition')).toContainText(`→ ${count.toLocaleString('ko-KR')}건`)
  expect(errors).toEqual([])
})
