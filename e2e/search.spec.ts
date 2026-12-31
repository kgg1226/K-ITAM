import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors, uniqueTag } from './helpers'

/**
 * 단계 U-10 — 상단 전체 검색(screens "전체 검색")을 **화면으로** 본다. `/` 로 칸에 들어가 자산번호를 치고 Enter 로 상세가 열린다.
 * 한 글자는 요청을 보내지 않는다. 390px 에서는 돋보기를 눌러 펼치고, 펼친 칸과 결과가 가로로 넘치지 않는다.
 */

const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('전체 검색 — / 로 들어가 자산번호를 치고 Enter 로 상세가 열린다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const made = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `E2E 검색 자산 ${tag}` } })
  expect(made.status()).toBe(201)
  const id = (await made.json()).id as string
  const assetNo = ((await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }).assetNo

  await page.goto('/ko')
  const searches: string[] = []
  page.on('request', (r) => { if (r.url().includes('/api/search')) searches.push(r.url()) })

  // 넓은 화면에서는 칸이 늘 보이고 돋보기 단추는 없다
  await expect(page.locator('.gsearch__toggle')).toBeHidden()
  // "/" 처리기는 화면이 살아난 뒤(hydration) 붙는다 — load 직후 한 번만 누르면 그 전에 눌러 잃는 때가 있다(12번에 2번).
  // 칸에 들어갈 때까지 다시 누른다. 들어간 뒤에는 누르지 않으므로 칸에 "/" 가 적히지 않는다
  const input = page.locator('.gsearch__box input')
  await expect(async () => {
    await page.keyboard.press('/')
    await expect(input).toBeFocused({ timeout: 300 })
  }).toPass({ timeout: 10_000 })
  await expect(page.locator('.gsearch__toggle')).toBeHidden()

  // 한 글자는 요청을 보내지 않는다 — `/` 로 들어오면 팝업에는 업무 안내만 있고 객체 결과는 없다(screens "업무 안내", 리뷰 R-343)
  await input.fill('E')
  await page.waitForTimeout(700)
  expect(searches).toEqual([])
  await expect(page.locator('.gsearch__pop .gsearch__hit')).toHaveCount(0)
  await expect(page.locator('.gsearch__pop')).not.toContainText('검색 결과가 없습니다.')

  await input.fill(assetNo)
  const pop = page.locator('.gsearch__pop')
  await expect(pop.locator('.gsearch__group[aria-label="자산"] .gsearch__hit').first()).toContainText(`E2E 검색 자산 ${tag}`)
  await expect(pop.locator('.gsearch__hit').first()).toContainText(assetNo)
  await input.press('Enter')
  await page.waitForURL(new RegExp(`/ko/assets/${id}$`))

  // 찾은 것이 없으면 그렇게 말한다 · Esc 로 닫는다
  await page.keyboard.press('/')
  await input.fill(`없는검색어${tag}`)
  await expect(page.locator('.gsearch__pop')).toContainText('검색 결과가 없습니다.')
  await input.press('Escape')
  await expect(page.locator('.gsearch__pop')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('전체 검색 — 390px 에서는 돋보기로 펼치고 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/ko')
  await expect(page.locator('.gsearch__box')).toBeHidden()
  await page.click('.gsearch__toggle')
  const input = page.locator('.gsearch__box input')
  await expect(input).toBeVisible()
  await expect(input).toBeFocused()
  expect(await overflowsX(page)).toBe(false)
  await input.fill('E2E')
  await expect(page.locator('.gsearch__pop')).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
})
