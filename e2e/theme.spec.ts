import { expect, test, type Page } from '@playwright/test'
import { loginEither, watchErrors } from './helpers'

/**
 * 테마 — design-system 「테마」, step-U U-1 완료 조건.
 *
 * **기본은 라이트다.** 기기가 다크여도 쿠키가 없으면 라이트가 뜬다 — 기기를 따르는 것은
 * 사람이 "기기 설정 따름" 을 고른 때뿐이다. 그 경우를 일부러 고정해 둔다.
 */
test.use({ colorScheme: 'dark' })

const DARK = 'rgb(23, 24, 28)'
const LIGHT = 'rgb(255, 255, 255)'
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)

async function choose(page: Page, label: '라이트' | '다크' | '기기 설정 따름') {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/me/theme') && r.ok()),
    page.click(`.seg button:has-text("${label}")`),
  ])
}

test('쿠키 없이 들어가면 기기가 다크여도 라이트가 뜬다', async ({ page }) => {
  await page.context().clearCookies()
  await loginEither(page)
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  expect(await bodyBg(page)).toBe(LIGHT)
})

test('다크 · 기기 설정 따름을 고르면 새로고침 뒤에도 남고, 라이트로 되돌릴 수 있다', async ({ page }) => {
  const errs = watchErrors(page)
  await page.goto('/ko/settings')
  await expect(page.locator('h1')).toHaveText('일반 설정')

  // 저장 응답을 기다린다. 색만 보고 넘어가면 이미 같은 색일 때 쿠키가 박히기 전에 새로고침한다.
  await choose(page, '다크')
  await expect.poll(() => bodyBg(page)).toBe(DARK)
  await page.reload()
  // 서버가 쿠키를 읽어 <html data-theme> 을 처음부터 그린다 — 번쩍이지 않는다.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await bodyBg(page)).toBe(DARK)

  // 기기가 다크(위의 colorScheme)이므로 "기기 설정 따름" 은 다크로 그린다.
  await choose(page, '기기 설정 따름')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system')
  expect(await bodyBg(page)).toBe(DARK)
  await expect(page.locator('.seg button[aria-pressed="true"]')).toHaveText('기기 설정 따름')

  await choose(page, '라이트')
  await expect.poll(() => bodyBg(page)).toBe(LIGHT)
  await page.reload()
  expect(await bodyBg(page)).toBe(LIGHT)
  expect(errs).toEqual([])
})

test('화면에서 외부 글꼴 서버로 나가는 요청이 없다', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => {
    const host = new URL(r.url()).hostname
    if (host !== 'localhost' && host !== '127.0.0.1') outside.push(r.url())
  })
  await page.goto('/ko')
  await page.waitForLoadState('networkidle')
  // 글꼴은 저장소에 실려 같은 서버에서 나간다(design-system "타이포").
  expect(outside).toEqual([])
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family))
  expect(fonts.some((f) => f.includes('Pretendard'))).toBe(true)
})
