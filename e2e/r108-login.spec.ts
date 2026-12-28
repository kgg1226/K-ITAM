import { expect, test, type Browser, type TestInfo } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-108 — 로그인 화면 입력 편의 · 다듬기(screens "로그인", 03-decisions 13-191).
 *
 * 보기 단추로 `type` 이 바뀌고 값 · 초점은 그대로 / 빈 칸으로 누르면 요청이 나가지 않고 첫 빈 칸으로 초점 /
 * 틀린 비밀번호 뒤 오류 상자 · 비밀번호 칸이 비고 초점 · 이메일은 남음 / Caps Lock 알림(`getModifierState` 흉내) / 390px 가로 넘침 없음.
 * 로그인하지 않은 새 창으로 본다. 틀린 시도는 지어낸 example.com 계정으로 한다(03-decisions 13-150) — 없는 계정도 같은 문구다.
 */

async function freshPage(browser: Browser, testInfo: TestInfo) {
  const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL, storageState: { cookies: [], origins: [] } })
  const page = await ctx.newPage()
  await page.goto('/ko/login')
  return { ctx, page }
}

test('보기 단추 — type 이 바뀌고 값 · 초점은 그대로, 누름 상태가 바뀐다', async ({ browser }, testInfo) => {
  const { ctx, page } = await freshPage(browser, testInfo)
  const errors = watchErrors(page)
  const pw = page.locator('#password')
  await pw.fill('example-pass-1234')
  const show = page.getByRole('button', { name: '비밀번호 보기' })
  await expect(show).toHaveAttribute('aria-pressed', 'false')
  await expect(show).toHaveText('보기')
  await show.click()
  await expect(pw).toHaveAttribute('type', 'text')
  await expect(pw).toHaveValue('example-pass-1234')
  await expect(pw).toBeFocused()
  await expect(show).toHaveAttribute('aria-pressed', 'true')
  await expect(show).toHaveText('숨기기')
  await show.click()
  await expect(pw).toHaveAttribute('type', 'password')
  await expect(pw).toHaveValue('example-pass-1234')
  // 값이 주소에 실리지 않는다
  expect(page.url()).not.toContain('example-pass')
  expect(errors).toEqual([])
  await ctx.close()
})

test('빈 칸으로 누르면 요청이 나가지 않고 그 칸 아래 알림, 첫 빈 칸으로 초점', async ({ browser }, testInfo) => {
  const { ctx, page } = await freshPage(browser, testInfo)
  let sent = 0
  page.on('request', (r) => { if (r.url().includes('/api/auth/sign-in')) sent += 1 })
  const submit = page.getByRole('button', { name: '로그인' })

  await submit.click()
  await expect(page.locator('#email-blank')).toHaveText('이메일을 적어 주십시오.')
  await expect(page.locator('#password-blank')).toHaveText('비밀번호를 적어 주십시오.')
  await expect(page.locator('#email')).toBeFocused()
  await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#email')).toHaveAttribute('aria-describedby', 'email-blank')

  // 이메일만 적으면 이메일 알림은 사라지고 초점은 비밀번호 칸으로
  await page.fill('#email', 'nobody-r108@example.com')
  await expect(page.locator('#email-blank')).toHaveCount(0)
  await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'false')
  await submit.click()
  await expect(page.locator('#password')).toBeFocused()
  await expect(page.locator('#password')).toHaveAttribute('aria-invalid', 'true')
  // 오류 상자는 빈 칸 알림에 쓰지 않는다
  await expect(page.locator('main.login p[role=alert]')).toHaveCount(0)
  expect(sent).toBe(0)
  await ctx.close()
})

test('틀린 비밀번호 뒤 — 머리 아래 오류 상자 하나, 비밀번호 칸이 비고 초점, 이메일은 남음', async ({ browser }, testInfo) => {
  const { ctx, page } = await freshPage(browser, testInfo)
  const button = page.locator('button[type=submit]')
  await page.fill('#email', 'nobody-r108@example.com')
  for (let i = 0; i < 4; i++) {
    await page.fill('#password', 'wrong-password-r108')
    await expect(button).toBeEnabled({ timeout: 15_000 })
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/sign-in/email'), { timeout: 20_000 }),
      button.click(),
    ])
    // 앞 테스트의 시도로 속도 제한에 걸렸으면 남은 초를 기다렸다가 다시
    if (res.status() === 429) continue
    expect(res.status()).toBe(401)
    break
  }
  const alert = page.locator('main.login p[role=alert]')
  await expect(alert).toHaveText('아이디 또는 비밀번호가 올바르지 않습니다.')
  await expect(page.locator('#password')).toHaveValue('')
  await expect(page.locator('#password')).toBeFocused()
  await expect(page.locator('#email')).toHaveValue('nobody-r108@example.com')
  // 오류 상자는 머리 바로 아래 — 이메일 칸보다 위
  const a = (await alert.boundingBox())!
  const head = (await page.locator('.login__head').boundingBox())!
  const email = (await page.locator('#email').boundingBox())!
  expect(a.y).toBeGreaterThanOrEqual(head.y + head.height)
  expect(a.y + a.height).toBeLessThanOrEqual(email.y)
  await ctx.close()
})

test('Caps Lock 이 켜져 있으면 비밀번호 칸 아래 알림, 꺼지거나 칸을 떠나면 사라진다', async ({ browser }, testInfo) => {
  const { ctx, page } = await freshPage(browser, testInfo)
  const caps = page.locator('#password-caps')
  await expect(caps).toHaveAttribute('aria-live', 'polite')
  await expect(caps).toHaveText('')
  await page.locator('#password').focus()
  // 브라우저의 Caps Lock 은 테스트에서 켤 수 없다 — getModifierState('CapsLock') 이 참인 키 이벤트를 흉내 낸다
  const key = (on: boolean) => page.locator('#password').evaluate((el, capsOn) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', bubbles: true, modifierCapsLock: capsOn } as KeyboardEventInit))
  }, on)
  await key(true)
  await expect(caps).toHaveText('Caps Lock 이 켜져 있습니다')
  await key(false)
  await expect(caps).toHaveText('')
  await key(true)
  await expect(caps).toHaveText('Caps Lock 이 켜져 있습니다')
  await page.locator('#email').focus()
  await expect(caps).toHaveText('')
  await ctx.close()
})

test('카드 머리 · 아래 한 줄 · 390px 가로 넘침 없음, 칸 · 단추 높이 44px', async ({ browser }, testInfo) => {
  const { ctx, page } = await freshPage(browser, testInfo)
  await expect(page.locator('.login__mark')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.locator('label[for=email]')).toHaveText('이메일')
  await expect(page.locator('.login__forgot')).toHaveText('비밀번호를 잊으셨으면 관리자에게 임시 비밀번호를 요청하십시오.')
  await expect(page.locator('.login__foot')).toHaveText('K-ITAM · ISMS-P IT 자산 관리')
  for (const sel of ['#email', '#password', 'button[type=submit]']) {
    expect(Math.round((await page.locator(sel).boundingBox())!.height), sel).toBe(44)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const card = (await page.locator('.login__card').boundingBox())!
  expect(card.x).toBeGreaterThanOrEqual(16)
  expect(card.x + card.width).toBeLessThanOrEqual(390 - 16)
  expect(await page.evaluate(() => { window.scrollTo(9999, 0); return window.scrollX })).toBe(0)
  await ctx.close()
})
