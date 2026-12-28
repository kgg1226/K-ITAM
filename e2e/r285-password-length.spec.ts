// 비밀번호 최소 길이 설정(03-decisions 13-338, 리뷰 R-285) — 접속 보안 탭 칸에서 저장하면 비밀번호 변경 화면의 안내 숫자 · 오류 문구가 따른다.
// 끝에서 기본값 15 로 되돌린다(다른 테스트 r259 가 "15자 이상" 을 본다). 권한 · 변경 이력은 tests/app/password-length.db.test.ts 가 본다.
import { expect, test, type Page } from '@playwright/test'
import { ADMIN, loginEither, overflowsX, watchErrors } from './helpers'

test.use({ deviceScaleFactor: 2 })
test.describe.configure({ mode: 'serial' })

const DIR = 'docs/review/captures/r285'
const field = (page: Page) => page.getByRole('spinbutton', { name: '비밀번호 최소 길이' })

async function saveLength(page: Page, n: number, reason: string) {
  await page.goto('/ko/settings/ip#password')
  await field(page).fill(String(n))
  await page.locator('#password').getByLabel('변경 사유').fill(reason)
  await page.locator('#password').getByRole('button', { name: '저장' }).click()
  await expect(page.locator('#password [role="status"]')).toHaveText('저장했습니다.')
}

test('r285 접속 보안 탭에서 최소 길이를 저장하면 비밀번호 변경 화면이 따른다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await loginEither(page)
  const errs = watchErrors(page)
  try {
    await page.goto('/ko/settings/ip#password')
    const sec = page.locator('#password')
    await expect(sec.getByRole('heading', { name: '비밀번호 최소 길이' })).toHaveAttribute('title', /8~64자 사이로 정합니다\. 기본 15자/)
    // 범위 밖 — 칸 줄 아래 붉은 한 줄, 저장이 눌리지 않는다
    await field(page).fill('65')
    await sec.getByLabel('변경 사유').fill('테스트 — 범위 확인')
    await expect(sec.locator('.field-error')).toHaveText('8~64 사이로 입력')
    await expect(sec.getByRole('button', { name: '저장' })).toBeDisabled()
    await sec.scrollIntoViewIfNeeded()
    await sec.screenshot({ path: `${DIR}/tab-range-1280-light.png` })

    await saveLength(page, 18, '테스트 — 사내 정책 18자')
    await expect(field(page)).toHaveValue('18')
    await sec.screenshot({ path: `${DIR}/tab-saved-1280-light.png` })

    await page.goto('/ko/password')
    await expect(page.locator('label[for="new"]')).toHaveText('새 비밀번호 (18자 이상)')
    await page.fill('#cur', ADMIN.newPassword)
    await page.fill('#new', 'blue-kettle-river')
    await page.fill('#again', 'blue-kettle-river')
    await page.getByRole('button', { name: '변경' }).click()
    await expect(page.locator('.pw p[role="alert"]')).toHaveText('비밀번호는 18자 이상이어야 합니다.')
    await page.screenshot({ path: `${DIR}/password-18-1280-light.png` })
  } finally {
    await saveLength(page, 15, '테스트 — 기본값으로 되돌림')
  }
  await page.goto('/ko/password')
  await expect(page.locator('label[for="new"]')).toHaveText('새 비밀번호 (15자 이상)')
  expect(errs).toEqual([])
})

for (const [w, theme] of [[1280, 'dark'], [390, 'light']] as const) {
  test(`r285 접속 보안 탭 칸 ${w} ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: w, height: 900 })
    await loginEither(page)
    await page.goto('/ko/settings/ip#password')
    const sec = page.locator('#password')
    await expect(field(page)).toHaveValue('15')
    if (w === 390) expect(await overflowsX(page)).toBe(false)
    await sec.scrollIntoViewIfNeeded()
    await sec.screenshot({ path: `${DIR}/tab-${w}-${theme}.png` })
  })
}
