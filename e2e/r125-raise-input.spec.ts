import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, softwareNamed, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-125 — 소프트웨어 상세 요약 줄 "내년 예상 인상률" 칸과 관리 책임자의 "입력" 버튼(03-decisions 13-225, 기준 그림 `mockup/raise-place-1210/` 2안).
 *
 * - 비용 수정 권한자(테스트 계정) — 칸은 보이고 "입력" 버튼은 없다. 입력은 지금처럼 "소프트웨어 수정" 칸에서.
 * - 그 소프트웨어의 관리 책임자(권한 그룹 없음) — 금액을 관리 책임자에게 공개하면 칸과 "입력" 버튼이 보인다. 누르면 한 칸 · 저장 · 취소,
 *   저장하면 값이 "n%" 로 바뀌고 초점이 "입력" 버튼으로 돌아온다. Esc 는 취소. 범위 밖 값은 칸 아래 오류.
 * - 금액 공개를 닫으면 칸째 없다.
 * - 리뷰 R-128(13-227) — 요약 줄의 "월간 비용" · "가장 이른 갱신" 도 인상률과 같은 판정이다. 관리 책임자에게 세 칸이 함께 보이고, 공개를 닫으면 세 칸이 함께 빠진다.
 * 자동 값이 있을 때 버튼이 없는 경우 · 남의 소프트웨어는 DB 테스트(finance-forecast.db.test)이 본다 — 자동 값은 다른 테스트의 계약에 따라 달라진다.
 *
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 두고 찍지 않는다(r72-renew 와 같은 길). 출처 IP 는 문서용 예약 대역
 * 198.51.100.200 ~ 249(다른 테스트와 겹치지 않음). 소프트웨어는 이름으로 다시 쓰고, 끝에 인상률을 비우고 공개 범위를 되돌린다. 이름은 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'
const SW = 'E2E 인상률 입력 고정'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json().catch(() => ({}))) as T
}

/** 권한 그룹 없는 사용자 하나로 들어간 브라우저 — 비밀번호 변경까지 마친다 */
async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r125-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 인상률 담당 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const ip = `198.51.100.${200 + randomInt(50)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/software')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 주소로 넘어갔는지 본다(07-pitfalls 47)
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user, personId: person.id }
}

/** 정보 공개 범위 `cost.amount` — 지금 값을 읽고, 관리 책임자 칸만 바꾸고, 되돌린다 */
async function amountVisibility(page: Page) {
  await page.goto('/ko/admin/visibility')
  const switches = page.locator('.vis-table tr[data-key="cost.amount"]').getByRole('switch')
  await expect(switches.first()).toBeVisible()
  const before = {
    general: (await switches.nth(0).getAttribute('aria-checked')) === 'true',
    manager: (await switches.count()) > 1 ? (await switches.nth(1).getAttribute('aria-checked')) === 'true' : false,
  }
  const save = async (manager: boolean, reason: string) => {
    await post(page, '/api/admin/visibility', { changes: { 'cost.amount': { general: before.general, manager } }, reason })
  }
  return { before, save }
}

/** 관리자 값을 비운다 — 다음 실행이 "—" 에서 시작하게 */
async function clearRaise(page: Page, id: string) {
  const { version } = (await (await page.request.get(`/api/account/software/${id}`)).json()) as { version: number }
  const res = await page.request.put(`/api/cost/software/${id}/raise`, { data: { version, expectedRaisePct: null } })
  expect.soft(res.status(), '인상률 비우기').toBe(204)
}

/** 요약 줄 금액 세 칸의 이름(리뷰 R-128) — 같은 판정이라 함께 보이고 함께 빠진다 */
const AMOUNT_CELLS = ['월간 비용', '가장 이른 갱신', '내년 예상 인상률']
const summaryTerms = (p: Page) => p.locator('.software-detail__summary dt')

const raiseItem = (p: Page) => p.locator('.software-detail__summary > div').filter({ has: p.locator('dt', { hasText: '내년 예상 인상률' }) })

test('요약 줄 "내년 예상 인상률" — 비용 수정 권한자는 값만, 관리 책임자는 "입력" → 한 칸 · 저장 · 취소, 공개를 닫으면 칸째 없다(R-125)', async ({ page, browser }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const sw = await softwareNamed(page, SW)
  await clearRaise(page, sw.id)
  const vis = await amountVisibility(page)
  const { ctx, user, personId } = await plainUser(browser, page, tag)
  const userErrors = watchErrors(user)
  let opened = false
  try {
    // ── 관리 책임자 지정 → 받는 사람이 확인(03-decisions 8-3) ──
    await post(page, `/api/account/software/${sw.id}/manager`, { personId, reason: `e2e R-125 ${tag}` })
    const accepted = await user.request.post(`/api/account/software/${sw.id}/manager/accept`)
    expect(accepted.status(), '관리 책임자 확인').toBeLessThan(300)
    if (!vis.before.manager) {
      await vis.save(true, `e2e R-125 금액을 관리 책임자에게 공개 ${tag}`)
      opened = true
    }

    // ── 비용 수정 권한자 — 칸은 있고 "입력" 버튼은 없다 ──
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/software/${sw.id}`)
    await expect(raiseItem(page).locator('dd')).toHaveText('—')
    await expect(raiseItem(page).getByRole('button', { name: '입력' })).toHaveCount(0)

    // ── 관리 책임자 — 칸과 "입력" 버튼 ──
    for (const width of [1280, 390]) {
      await user.setViewportSize({ width, height: 900 })
      await user.goto(`/ko/software/${sw.id}`)
      const item = raiseItem(user)
      await expect(item.locator('dd')).toContainText('—')
      const open = item.getByRole('button', { name: '입력' })
      await expect(open).toBeVisible()
      // 금액 세 칸이 함께 보인다(R-128)
      for (const name of AMOUNT_CELLS) await expect(summaryTerms(user).filter({ hasText: name }), name).toHaveCount(1)
      await shot(user, `r125-summary-light-${width}`)
      if (width === 1280) await shot(user, 'r128-summary-manager-light-1280')
      await open.click()
      const input = item.getByRole('textbox', { name: '내년 예상 인상률(%)' })
      await expect(input).toBeFocused()
      await expect(item.getByRole('button', { name: '저장' })).toBeVisible()
      await expect(item.getByRole('button', { name: '취소' })).toBeVisible()
      await shot(user, `r125-input-open-light-${width}`)
      expect(await overflowsX(user), `가로 넘침 ${width}`).toBe(false)
      // Esc 는 취소 — 초점이 "입력" 버튼으로 돌아온다
      await input.press('Escape')
      await expect(open).toBeFocused()
    }

    // ── 범위 밖 값은 칸 아래 오류, 맞는 값은 저장 → "4.5%" · 초점은 "입력" 버튼 ──
    const item = raiseItem(user)
    await item.getByRole('button', { name: '입력' }).click()
    const input = item.getByRole('textbox', { name: '내년 예상 인상률(%)' })
    await input.fill('100.5')
    await item.getByRole('button', { name: '저장' }).click()
    await expect(item.getByRole('alert')).toContainText('-50 ~ 100')
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await input.fill('4.5')
    await item.getByRole('button', { name: '저장' }).click()
    await expect(item.locator('dd')).toContainText('4.5%')
    await expect(item.getByRole('button', { name: '입력' })).toBeFocused()
    await user.setViewportSize({ width: 1280, height: 900 })
    await shot(user, 'r125-summary-saved-light-1280')
    // 비용 수정 권한자도 같은 값을 본다
    await page.reload()
    await expect(raiseItem(page).locator('dd')).toHaveText('4.5%')

    // ── 금액 공개를 닫으면 칸째 없다(처음부터 열려 있던 설정이면 건드리지 않는다) ──
    if (opened) {
      await vis.save(false, `e2e R-125 공개 범위 되돌림 ${tag}`)
      opened = false
      await user.reload()
      for (const name of AMOUNT_CELLS) await expect(summaryTerms(user).filter({ hasText: name }), name).toHaveCount(0)
    }
    // 범위 밖 값(100.5)을 일부러 보낸 400 하나만 — 그 밖의 콘솔 오류는 없다
    expect(userErrors.filter((e) => !e.includes('status of 400'))).toEqual([])
    expect(userErrors.filter((e) => e.includes('status of 400'))).toHaveLength(1)
    expect(errors).toEqual([])
  } finally {
    if (opened) await vis.save(false, `e2e R-125 공개 범위 되돌림 ${tag}`)
    await clearRaise(page, sw.id)
    await ctx.close()
  }
})
