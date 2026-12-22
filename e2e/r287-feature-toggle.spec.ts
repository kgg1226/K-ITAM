// 기능 켜고 끄기(03-flows 37, 03-decisions 13-341 · 리뷰 R-287) — 꺼진 기능의 화면 · api 는 404, 메뉴에서 빠지고, 다시 켜면 그대로.
// 탭 화면은 다음 PR 이다 — 여기서는 저장 api 로 끄고 켠다. 끝에서 반드시 다시 켠다(다른 시험이 보안 지원 종료 화면을 본다).
// 권한 · 사유 · 변경 이력은 tests/app/features.db.test.ts 가 본다.
import { expect, test, type Page } from '@playwright/test'
import { loginEither, watchErrors } from './helpers'

test.describe.configure({ mode: 'serial' })

async function save(page: Page, id: string, on: boolean): Promise<number> {
  return (await page.request.put('/api/settings/features', { data: { id, on, reason: '시험 — 기능 켜고 끄기' } })).status()
}

test('r287 보안 지원 종료를 끄면 화면 · api 가 404 이고 메뉴에서 빠진다, 다시 켜면 돌아온다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await loginEither(page)
  const errs = watchErrors(page)
  // 켜져 있을 때는 자산 화면 탭에 보안 지원 종료가 있다
  await page.goto('/ko/assets')
  await expect(page.locator('a[href="/ko/eol"]').first()).toBeVisible()
  try {
    expect(await save(page, 'asset', false)).toBe(400)
    expect(await save(page, 'eol', false)).toBe(200)

    const shown = await page.goto('/ko/eol')
    expect(shown?.status()).toBe(404)
    const api = await page.request.get('/api/eol/hw-support')
    expect(api.status()).toBe(404)
    expect(await api.json()).toEqual({ message: '찾을 수 없습니다.' })

    await page.goto('/ko/assets')
    await expect(page.locator('main')).toBeVisible()
    await expect(page.locator('a[href="/ko/eol"]')).toHaveCount(0)
  } finally {
    expect(await save(page, 'eol', true)).toBe(200)
  }
  const back = await page.goto('/ko/eol')
  expect(back?.status()).toBe(200)
  // 404 화면을 연 때의 콘솔 오류(문서 404)는 빼고 본다
  expect(errs.filter((e) => !/404/.test(e))).toEqual([])
})
