import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-181 — 로그 점검 기록 창에서 "이상 있음" 인데 메모가 비었으면(빈 칸 · 공백만 모두)
 * 브라우저 말풍선이 아니라 이 화면의 문구 "이상 있음이면 메모를 적어야 합니다." 하나로 안내하고 저장 요청을 보내지 않는다.
 * 폼은 noValidate, 메모 칸의 required 는 의미로 남는다(로그인 폼과 같음).
 * 기록 버튼은 지난달분이 아직 없을 때만 보이므로 **빈 테스트 DB 에서만 돈다** — `E2E_EMPTY_DB=1`. 저장은 하지 않는다(R-177 테스트와 함께 돌아도 됨).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r181/).
 */
const MSG = '이상 있음이면 메모를 입력해야 합니다.'

test('빈 메모 · 공백 메모 모두 앱 문구로 막고 저장 요청이 없다 (R-181)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')
  const errors = watchErrors(page)
  const posts: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/ip-guard/log-review')) posts.push(r.url()) })

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/login-log')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const line = page.getByRole('region', { name: '로그인 이력 · 변경 이력 · 개인정보 접속기록 점검' })
  await line.getByRole('button', { name: '점검 기록 남기기' }).click()
  const dlg = page.locator('dialog.log-review__dialog')
  await expect(dlg).toBeVisible()
  const form = dlg.locator('form')
  expect(await form.evaluate((f: HTMLFormElement) => f.noValidate)).toBe(true)

  await dlg.getByRole('radio', { name: '이상 있음' }).check()
  const memo = dlg.getByRole('textbox')
  await expect(memo).toHaveAttribute('required', '')

  for (const v of ['', '   ']) {
    await memo.fill(v)
    await dlg.getByRole('button', { name: '저장' }).click()
    await expect(dlg.getByRole('alert')).toHaveText(MSG)
    await expect(memo).toHaveAttribute('aria-invalid', 'true')
    await expect(dlg).toBeVisible()
    if (v === '' && process.env.SHOT_DIR) await dlg.screenshot({ path: `${process.env.SHOT_DIR}/r181-memo-empty-light-1280.png` })
  }
  // 고치기 시작하면 안내가 사라진다
  await memo.fill('확인')
  await expect(dlg.getByRole('alert')).toHaveCount(0)
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(dlg).toBeHidden()
  expect(posts).toEqual([])
  expect(errors).toEqual([])
})
