import { expect, test } from '@playwright/test'
import { loginEither, watchErrors } from './helpers'

/**
 * 테마 — design-system 「테마」, step-D D-6·D-8.
 *
 * **OS 가 라이트여도 기본은 다크다.** OS 설정을 따르는 블록을 두었던 동안 쿠키가 없으면
 * 대부분의 기본 환경에서 라이트가 떴다(PR #4 C-1). 그 경우를 일부러 고정해 둔다.
 */
test.use({ colorScheme: 'light' })

const DARK = 'rgb(23, 24, 28)'
const LIGHT = 'rgb(255, 255, 255)'
const bodyBg = (page: import('@playwright/test').Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor)

async function choose(page: import('@playwright/test').Page, label: '밝음' | '어두움') {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/me/theme') && r.ok()),
    page.click(`.seg button:has-text("${label}")`),
  ])
}

test('기본 테마가 다크다', async ({ page }) => {
  await page.context().clearCookies()
  await loginEither(page)
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(bg).toBe(DARK)
})

test('설정에서 밝음을 고르면 새로고침 뒤에도 남고, 어두움으로 되돌릴 수 있다', async ({ page }) => {
  const errs = watchErrors(page)
  await page.goto('/ko/settings')
  await expect(page.locator('h1')).toHaveText('일반 설정')

  // 저장 응답을 기다린다. 색만 보고 넘어가면 이미 같은 색일 때 쿠키가 박히기 전에 새로고침한다.
  await choose(page, '밝음')
  await expect.poll(() => bodyBg(page)).toBe(LIGHT)
  await page.reload()
  // 서버가 쿠키를 읽어 <html data-theme> 을 처음부터 그린다 — 번쩍이지 않는다.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await bodyBg(page)).toBe(LIGHT)

  await choose(page, '어두움')
  await expect.poll(() => bodyBg(page)).toBe(DARK)
  await page.reload()
  expect(await bodyBg(page)).toBe(DARK)
  expect(errs).toEqual([])
})
