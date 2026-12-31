// 기능 켜고 끄기(03-flows 37, 03-decisions 13-341 · 리뷰 R-287) — 꺼진 기능의 화면 · api 는 404, 메뉴에서 빠지고, 다시 켜면 그대로.
// 탭 화면은 다음 PR 이다 — 여기서는 저장 api 로 끄고 켠다. 끝에서 반드시 다시 켠다(다른 테스트가 보안 지원 종료 화면을 본다).
// 권한 · 사유 · 변경 이력은 tests/app/features.db.test.ts 가 본다.
import { expect, test, type Page } from '@playwright/test'
import { loginEither, watchErrors } from './helpers'

test.use({ deviceScaleFactor: 2 })
test.describe.configure({ mode: 'serial' })

async function save(page: Page, id: string, on: boolean): Promise<number> {
  return (await page.request.put('/api/settings/features', { data: { id, on, reason: '테스트 — 기능 켜고 끄기' } })).status()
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

const DIR = 'docs/review/captures/r287'

for (const [w, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light']] as const) {
  test(`r287 기능 탭 ${w} ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: w, height: 900 })
    await loginEither(page)
    const errs = watchErrors(page)
    await page.goto('/ko/settings/admin/features')
    const box = page.locator('.features')
    await expect(box.getByRole('group', { name: '기본 — 항상 켬' })).toBeVisible()
    await expect(box.getByRole('group', { name: '보안과 심사 — 처음 설치 때 꺼짐' })).toBeVisible()
    await expect(box.getByRole('checkbox', { name: '자산', exact: true })).toBeDisabled()
    await expect(box.getByRole('checkbox', { name: '보안 지원 종료' })).toBeChecked()
    await page.screenshot({ path: `${DIR}/tab-${w}-${theme}.png`, fullPage: true })
    expect(errs).toEqual([])
  })
}

test('r287 기능 탭에서 끄면 확인 창에 숫자가 보이고, 끈 뒤 탭 · 점검 줄에서 빠지며, 다시 켜면 돌아온다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await loginEither(page)
  const errs = watchErrors(page)
  try {
    await page.goto('/ko/settings/admin/features')
    await page.getByRole('checkbox', { name: '자산 실사' }).click()
    const dlg = page.getByRole('dialog', { name: '자산 실사를 끕니다' })
    await expect(dlg).toBeVisible()
    await expect(dlg.locator('.features__counts')).toHaveText('메뉴 0 · 탭 1 · 정기 점검 1줄 · 자산 상세 구획 0 · 대시보드 카드 1')
    await expect(dlg.locator('.features__keep')).toHaveText('데이터는 보관 기간 동안 남음 · 다시 켜면 그대로 돌아옵니다.')
    // 사유 없이 끄면 붉은 한 줄
    await dlg.getByRole('button', { name: '끄기' }).click()
    await expect(dlg.getByRole('alert')).toHaveText('변경 사유를 입력해야 합니다.')
    await dlg.getByLabel('변경 사유').fill('테스트 — 실사를 쓰지 않음')
    await dlg.screenshot({ path: `${DIR}/off-dialog-1280-light.png` })
    await dlg.getByRole('button', { name: '끄기' }).click()
    await expect(dlg).toBeHidden()
    await expect(page.getByRole('checkbox', { name: '자산 실사' })).not.toBeChecked()

    // 자산 화면 탭 · 정기 점검 줄에서 빠지고 주소는 404
    await page.goto('/ko/assets')
    await expect(page.locator('a[href="/ko/audit"]')).toHaveCount(0)
    await page.screenshot({ path: `${DIR}/after-off-assets-1280-light.png` })
    await page.goto('/ko/settings/checks')
    await expect(page.locator('main')).not.toContainText('자산 실사')
    expect((await page.goto('/ko/audit'))?.status()).toBe(404)

    // 켤 때는 숫자 줄 없이 사유만
    await page.goto('/ko/settings/admin/features')
    await page.getByRole('checkbox', { name: '자산 실사' }).click()
    const on = page.getByRole('dialog', { name: '자산 실사를 켭니다' })
    await expect(on.locator('.features__counts')).toHaveCount(0)
    await on.getByLabel('변경 사유').fill('테스트 — 다시 씀')
    await on.getByRole('button', { name: '켜기' }).click()
    await expect(page.getByRole('checkbox', { name: '자산 실사' })).toBeChecked()
  } finally {
    await page.request.put('/api/settings/features', { data: { id: 'inventory-audit', on: true, reason: '테스트 — 되돌림' } })
  }
  expect((await page.goto('/ko/audit'))?.status()).toBe(200)
  expect(errs.filter((e) => !/404/.test(e))).toEqual([])
})
