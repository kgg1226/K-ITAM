// 비밀번호 규칙(03-decisions 13-305 · 13-306, 리뷰 R-259) — 새 비밀번호 15자 · 흔한 · 유출된 비밀번호 거절을 화면으로 확인한다.
// 거절만 하므로 관리자 비밀번호는 바뀌지 않는다. 12자 기존 비밀번호 로그인은 tests/app/password-rules.db.test.ts 가 본다.
import { expect, test } from '@playwright/test'
import { ADMIN, loginEither, overflowsX, watchErrors } from './helpers'

test.use({ deviceScaleFactor: 2 })
for (const [w, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light']] as const) {
  test(`r259 비밀번호 변경 거절 ${w} ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: w, height: 760 })
    await loginEither(page)
    const errs = watchErrors(page)
    await page.goto('/ko/password')
    await expect(page.locator('label[for="new"]')).toHaveText('새 비밀번호 (15자 이상)')
    // 14자 — 화면이 저장 전에 막는다
    await page.fill('#cur', ADMIN.newPassword)
    await page.fill('#new', 'blue-kettle-26')
    await page.fill('#again', 'blue-kettle-26')
    await page.getByRole('button', { name: '변경' }).click()
    await expect(page.locator('.pw p[role="alert"]')).toHaveText('비밀번호는 15자 이상이어야 합니다.')
    if (w === 1280 && theme === 'light') await page.screenshot({ path: `docs/review/captures/r259/password-short-${w}-${theme}.png` })
    // 흔한 · 유출된 비밀번호 — 서버가 저장할 때 거절한다
    await page.fill('#new', '1q2w3e4r5t6y7u8i9o0p')
    await page.fill('#again', '1q2w3e4r5t6y7u8i9o0p')
    await page.getByRole('button', { name: '변경' }).click()
    await expect(page.locator('.pw p[role="alert"]')).toHaveText('자주 쓰이거나 유출된 비밀번호입니다')
    expect(page.url()).toContain('/ko/password')
    if (w === 390) expect(await overflowsX(page)).toBe(false)
    await page.screenshot({ path: `docs/review/captures/r259/password-common-${w}-${theme}.png` })
    // 400(흔한 비밀번호 거절) 응답 한 줄 말고는 콘솔 오류가 없다
    expect(errs.filter((e) => !e.includes('400'))).toEqual([])
  })
}
