import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-239 — 소프트웨어 도입 보안 검토(03-flows 35, 13-285, 기준 그림 saas-review-1218).
 * - 상세 머리 관리 책임자 줄 끝 "보안 검토 yyyy/mm/dd · 결론" — 승인 무채색, 조건부 · 보류 · 검토 없음 주황, 문서가 있으면 날짜가 다운로드 링크.
 * - ⋯ "보안 검토 기록" 칸 — 검토일 · 결론 · 문서. 다시 검토하면 새 기록.
 * - 목록 "보안 검토" 선택 칸 · 정기 점검 "도입 소프트웨어 재검토" 줄 링크.
 * - 권한 그룹 없는 사용자 — 조각과 다운로드는 보이고, 기록 메뉴 · 기록 api 는 없다(404).
 * 이 테스트가 만든 소프트웨어만 쓴다(목록은 이 테스트의 꼬리 글자로 찾는다). 출처 IP 는 문서용 예약 대역 203.0.113.33 ~ 35. 메일은 example.com.
 */
const BASE = 'http://localhost:3000'
const AMBER = 'rgb(157, 100, 12)'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

/** 어두운 테마는 앱의 `data-theme` 로 켠다(리뷰 301 — 브라우저 색 설정만 바꾸면 밝은 화면 그대로였다) */
async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const slash = (d: string) => d.replaceAll('-', '/')
const software = (page: Page, name: string, vendor: string) => post(page, '/api/account/software', { name, vendor, type: 'SAAS', note: null })
const review = (page: Page, id: string, reviewedOn: string, result: string) =>
  page.request.post(`/api/account/software/${id}/reviews`, { multipart: { reviewedOn, result } })

test('관리자 — 보안 검토 기록 · 머리 조각 · 목록 선택 칸 · 정기 점검 줄 (R-239)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const today = kstToday()
  const pixel = await software(page, `Pixelwave ${tag}`, '디자인 도구')
  const talk = await software(page, `Talkbase ${tag}`, '메신저')
  const docu = await software(page, `Docuworks ${tag}`, '문서 도구')

  // 처음 — 기록이 없으면 주황 "보안 검토 없음"
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/software/${pixel.id}`)
  const mark = page.locator('.page-head .sw-review')
  await expect(mark).toHaveText('보안 검토 없음')
  expect(await mark.evaluate((e) => getComputedStyle(e).color)).toBe(AMBER)

  // ⋯ "보안 검토 기록" — 검토일 · 결론 · 문서
  await page.click('.page-head .more__btn')
  await page.click('.page-head .pop__item:has-text("보안 검토 기록")')
  await page.waitForURL(/do=review/)
  // 모달 창(보드 1안) — 검토일 · 결론 세그먼트 · 문서
  const form = page.getByRole('dialog', { name: '보안 검토 기록' })
  await expect(form).toBeVisible()
  expect(await form.evaluate((d) => d.matches(':modal'))).toBe(true)
  await expect(form.getByRole('group', { name: '결론' }).getByRole('radio')).toHaveCount(3)
  // Esc 로 닫으면 주소에서 do=review 가 빠진다
  await page.keyboard.press('Escape')
  await page.waitForURL((u) => !u.search.includes('do=review'))
  await page.goto(`/ko/software/${pixel.id}?do=review`)
  await expect(form).toBeVisible()
  // 결론을 고르지 않으면 저장하지 않는다
  await form.getByRole('button', { name: '저장' }).click()
  await expect(form.getByRole('alert')).toHaveText('결론을 선택해야 합니다.')
  await form.locator('label:has-text("조건부")').click()
  await page.setInputFiles(`#${await form.locator('input[type=file]').getAttribute('id')}`, {
    name: '도입 검토서.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 example'),
  })
  await shot(page, 'r239-record-light-1280')
  await form.getByRole('button', { name: '저장' }).click()
  await page.waitForURL((u) => !u.search.includes('do=review'))
  await expect(mark).toHaveText(`보안 검토 ${slash(today)} · 조건부`)
  expect(await mark.evaluate((e) => getComputedStyle(e).color)).toBe(AMBER)
  const link = mark.getByRole('link', { name: slash(today) })
  const file = await page.request.get((await link.getAttribute('href'))!)
  expect(file.status()).toBe(200)
  expect(file.headers()['content-disposition']).toContain('attachment')

  // 다시 검토 — 새 기록이 위에 선다(승인은 무채색, 문서 없으면 날짜는 글자)
  expect((await review(page, pixel.id, today, 'APPROVED')).status()).toBe(201)
  await page.reload()
  await expect(mark).toHaveText(`보안 검토 ${slash(today)} · 승인`)
  await expect(mark.getByRole('link')).toHaveCount(0)
  expect(await mark.evaluate((e) => getComputedStyle(e).color)).not.toBe(AMBER)
  // 미래 날짜는 서버가 막는다
  const future = new Date(Date.now() + 9 * 3600_000 + 86_400_000).toISOString().slice(0, 10)
  expect((await review(page, pixel.id, future, 'APPROVED')).status()).toBe(400)

  // 다른 둘 — 조건부 · 검토 없음
  expect((await review(page, talk.id, today, 'CONDITIONAL')).status()).toBe(201)
  for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    for (const [sw, name] of [[pixel, 'approved'], [talk, 'conditional'], [docu, 'none']] as const) {
      await view(page, `/ko/software/${sw.id}`, theme, width)
      await expect(mark).toBeVisible()
      expect(await overflowsX(page), `${name} ${theme} ${width}px 가로 넘침`).toBe(false)
      if (width === 1280 || name === 'conditional') await shot(page, `r239-detail-${name}-${theme}-${width}`)
    }
  }

  // 목록 "보안 검토" 선택 칸 — 이 테스트의 셋 가운데
  await view(page, `/ko/software?q=${tag}`, 'light', 1280)
  await page.selectOption('#review', 'none')
  await page.waitForURL(/review=none/)
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('tbody tr').first()).toContainText(`Docuworks ${tag}`)
  await shot(page, 'r239-list-none-light-1280')
  await page.goto(`/ko/software?q=${tag}&review=conditional`)
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('tbody tr').first()).toContainText(`Talkbase ${tag}`)
  await expect(page.locator('#review')).toHaveValue('conditional')
  await page.goto(`/ko/software?q=${tag}&review=hold`)
  await expect(page.locator('tbody tr')).toHaveCount(0)
  await view(page, `/ko/software?q=${tag}&review=none`, 'light', 390)
  expect(await overflowsX(page), '목록 390px 가로 넘침').toBe(false)

  // 정기 점검 — "도입 소프트웨어 재검토" 줄은 목록 "검토 없음" 으로 간다
  await view(page, '/ko/settings/checks', 'light', 1280)
  const row = page.locator('.checks__row[data-task="SOFTWARE_REVIEW"]')
  await expect(row.locator('.checks__task')).toHaveText('도입 소프트웨어 재검토')
  await expect(row.getByRole('link', { name: '소프트웨어 목록 →' })).toHaveAttribute('href', '/ko/software?review=none')
  // 완료하면 건수 줄 — 검토 없음이 0 이 아니면 그 숫자만 주황. 공용 DB 의 다른 테스트 건수를 바꾸지 않게 빈 DB 에서만
  if (process.env.E2E_EMPTY_DB === '1') {
    // 지난해가 기한 지남이면 그 해부터 — 올해 줄이 완료로 보일 때까지
    for (let i = 0; i < 2 && (await row.locator('.checks__counts').count()) === 0; i++) {
      const period = (await row.locator('.checks__period').textContent())!.trim()
      await post(page, '/api/settings/checks', { task: 'SOFTWARE_REVIEW', period, result: 'OK', memo: '' })
      await page.reload()
    }
    await expect(row.locator('.checks__counts')).toHaveText(/^소프트웨어 \d+ · 검토 없음 \d+ · 조건부 \d+$/)
    expect(await row.locator('.checks__counts-warn').evaluate((e) => getComputedStyle(e).color)).toBe(AMBER)
    await shot(page, 'r239-checks-light-1280')
  }
  expect(errors).toEqual([])
})

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r239-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 검토 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const ip = `203.0.113.${33 + randomInt(3)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { user, close: () => ctx.close() }
}

test('권한 — 사용자는 조각 · 문서를 보고, 기록 메뉴 · 기록 api 는 없다 (R-239)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  const sw = await software(page, `Sketchline ${tag}`, '디자인 도구')
  const made = await page.request.post(`/api/account/software/${sw.id}/reviews`, {
    multipart: { reviewedOn: kstToday(), result: 'ON_HOLD', file: { name: 'r.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') } },
  })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  const { user, close } = await loginPlain(browser, page, tag)
  try {
    await user.goto(`/ko/software/${sw.id}`)
    await expect(user.locator('.page-head .sw-review')).toHaveText(`보안 검토 ${slash(kstToday())} · 보류`)
    await expect(user.locator('.page-head .pop__item:has-text("보안 검토 기록")')).toHaveCount(0)
    await user.goto(`/ko/software/${sw.id}?do=review`)
    await expect(user.getByRole('dialog')).toHaveCount(0)
    expect((await user.request.get(`/api/account/software/${sw.id}/reviews/${id}`)).status()).toBe(200)
    expect((await user.request.post(`/api/account/software/${sw.id}/reviews`, { multipart: { reviewedOn: kstToday(), result: 'APPROVED' } })).status()).toBe(404)
    // 다른 소프트웨어 주소로는 없는 것과 같다
    const other = await software(page, `Docuworks ${tag}`, '문서 도구')
    expect((await user.request.get(`/api/account/software/${other.id}/reviews/${id}`)).status()).toBe(404)
  } finally {
    await close()
  }
})
