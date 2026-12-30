import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { pickPerson, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-238 — 보안 서약 · 교육 이수 기록(03-flows 34, 13-284, 기준 그림 pledge-training-1217).
 * - 정보 수정 칸 "보안 서약" 줄로 서약일 · 서약서를 넣으면 머리에 날짜 링크, 없으면 주황 "서약 없음" · "올해 미이수".
 * - 임직원 목록 ⋯ "교육 이수 가져오기" — 건수 줄 "이수 · 미등록 · 오류", 적용하면 머리의 "올해 미이수" 가 사라진다.
 * - 목록 "보안" 필터 · 자산 할당 칸의 서약 안내 줄.
 * - 권한 그룹 없는 사용자 — 화면 · api 404, 머리 칸 · 필터 · 메뉴 없음.
 * 이 테스트가 만든 조직 · 사람만 쓴다(캡처 목록은 이 테스트의 조직으로 거른다). 출처 IP 는 문서용 예약 대역 203.0.113.30 ~ 32. 이름은 지어낸 값, 메일은 example.com.
 */
const BASE = 'http://localhost:3000'
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const csv = (rows: string[][]) => '﻿' + [['이메일', '이수일'], ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const slash = (d: string) => d.replaceAll('-', '/')

test('관리자 — 서약 입력 · 교육 이수 가져오기 · 보안 필터 · 할당 안내 줄 (R-238)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const today = kstToday()
  // 올해의 서약일 · 이수일은 오늘 — `${연도}-01-05` 는 1월 1일 ~ 4일에 미래가 된다(05-test "날짜", 리뷰 R-350)
  const jan = today
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `인사팀 ${tag}` })
  const haneul = await post(page, '/api/directory/people', { email: `r238-${tag}-a@example.com`, name: '김하늘', orgId: org.id, jobRoleId: null })
  const seojun = await post(page, '/api/directory/people', { email: `r238-${tag}-b@example.com`, name: '이서준', orgId: org.id, jobRoleId: null })

  // 처음 — 둘 다 서약 없음 · 올해 미이수
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/people/${haneul.id}`)
  const meta = page.locator('.person__meta')
  await expect(meta.locator('.person__sec').nth(0)).toHaveText(/보안 서약\s*서약 없음/)
  await expect(meta.locator('.person__sec').nth(1)).toHaveText(/보안 교육\s*올해 미이수/)
  await expect(meta.locator('.person__warn')).toHaveCount(2)
  expect(await meta.locator('.person__warn').first().evaluate((e) => getComputedStyle(e).color)).toBe('rgb(157, 100, 12)')

  // 서약 입력 — 정보 수정 칸
  await page.getByRole('link', { name: '정보 수정' }).click()
  await page.fill('#person-edit-pledge-day', slash(jan))
  await page.setInputFiles('#person-edit-pledge-file', { name: '보안 서약서.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 example') })
  await shot(page, 'r238-pledge-edit-light-1280')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await page.waitForURL((u) => !u.search.includes('edit'))
  const link = meta.locator('.person__sec').nth(0).getByRole('link', { name: slash(jan) })
  await expect(link).toBeVisible()
  const file = await page.request.get((await link.getAttribute('href'))!)
  expect(file.status()).toBe(200)
  expect(file.headers()['content-disposition']).toContain('attachment')
  expect(await file.text()).toBe('%PDF-1.4 example')
  await expect(meta.locator('.person__warn')).toHaveCount(1)

  // 교육 이수 가져오기 — ⋯ 에서 연다
  await page.goto('/ko/people')
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('menuitem', { name: '교육 이수 가져오기' }).or(page.getByRole('link', { name: '교육 이수 가져오기' })).first().click()
  await page.waitForURL(/\/ko\/import\?kind=training$/)
  await expect(page.getByRole('heading', { level: 1, name: 'CSV 가져오기' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '가져올 종류' }).locator('[aria-current="page"]')).toHaveText('교육 이수')
  const t = await page.request.get('/api/directory/training-import/template')
  expect(t.status()).toBe(200)
  const lines = (await t.text()).replace(/^﻿/, '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('"이메일","이수일"')
  expect(lines).toHaveLength(3)
  for (const l of lines.slice(1)) expect(l).toContain('@example.com')

  const rows = [
    [`R238-${tag}-A@example.com`, slash(jan)], //        2행 이수(대소문자 무시)
    [`r238-${tag}-none@example.com`, jan], //            3행 미등록
    [`r238-${tag}-b@example.com`, '2026-13-01'], //      4행 오류 — 날짜 형식
  ]
  await page.setInputFiles('#training-import-file', { name: `training-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(rows)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  const preview = page.getByRole('region', { name: '미리보기' })
  await expect(page.getByRole('heading', { name: '미리보기' })).toBeFocused()
  await expect(preview.locator('.people-import__counts')).toHaveText(/이수\s*1\s*미등록\s*1\s*오류\s*1/)
  await expect(preview.locator('.people-import__counts .is-error')).toHaveText(/오류\s*1/) // 오류는 붉은색(13-387 ③)
  await expect(preview.locator('.people-import__errors li')).toHaveCount(1)
  await expect(preview.locator('.people-import__errors li')).toContainText('4행')
  await expect(preview.locator('.people-import__errors li')).toContainText('이수일 형식이 맞지 않습니다: "2026-13-01"')
  for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate((th) => { document.documentElement.dataset.theme = th }, theme)
    if (theme === 'dark') await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `r238-training-preview-${theme}-${width}`)
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await preview.getByRole('button', { name: '오류 1행을 빼고 1건 적용' }).click()
  await expect(page.getByRole('status').filter({ hasText: '교육 이수' })).toHaveText('교육 이수 1건을 기록했습니다.')

  // 정기 점검 탭 — "교육 이수 확인" 연 1회 줄, 줄 끝 링크는 목록 "올해 교육 미이수" 필터
  await page.goto('/ko/settings/checks')
  const check = page.locator('tr.checks__row[data-task="TRAINING_REVIEW"]')
  await expect(check.locator('.checks__task')).toHaveText('교육 이수 확인')
  await expect(check.getByRole('link')).toHaveAttribute('href', '/ko/people?security=training')
  await shot(page, 'r238-checks-light-1280')

  // 머리 — 이수일이 보이고 주황 표시가 없다
  await page.goto(`/ko/people/${haneul.id}`)
  await expect(meta.locator('.person__sec').nth(1)).toHaveText(new RegExp(`보안 교육\\s*${slash(jan)}$`))
  await expect(meta.locator('.person__warn')).toHaveCount(0)
  await shot(page, 'r238-person-done-light-1280')
  await page.goto(`/ko/people/${seojun.id}`)
  await shot(page, 'r238-person-missing-light-1280')
  await page.setViewportSize({ width: 390, height: 900 })
  expect(await overflowsX(page), '390px 상세 가로 넘침').toBe(false)
  await shot(page, 'r238-person-missing-light-390')
  await page.setViewportSize({ width: 1280, height: 900 })

  // 보안 필터 — 이 테스트의 조직으로 거른다
  await page.goto(`/ko/people?orgId=${org.id}&security=pledge`)
  await expect(page.locator('#security')).toHaveValue('pledge')
  await expect(page.locator('.people__list').getByText('이서준', { exact: true })).toBeVisible()
  await expect(page.locator('.people__list').getByText('김하늘', { exact: true })).toHaveCount(0)
  await shot(page, 'r238-people-filter-light-1280')
  await page.goto(`/ko/people?orgId=${org.id}&security=training`)
  await expect(page.locator('.people__list').getByText('김하늘', { exact: true })).toHaveCount(0)

  // 할당 칸 — 서약 없는 사람을 고르면 주황 한 줄, 막지 않는다
  const code = letters()
  const big = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 서약 대 ${tag}`, code: `${code}A` })
  const leaf = await post(page, '/api/classification/classes', { parentId: big.id, name: `E2E 서약 소 ${tag}`, code: `${code}B` })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 서약 노트북 ${tag}`, classId: leaf.id, attrs: {}, ...blank })
  await page.goto(`/ko/assets/${asset.id}`)
  await page.locator('.actions__row').getByRole('button', { name: '할당' }).click()
  await pickPerson(page, page.locator('#holder'), '이서준', seojun.id)
  await expect(page.locator('.assign-pledge')).toHaveText('보안 서약 기록이 없는 사람입니다')
  expect(await page.locator('.assign-pledge').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(157, 100, 12)')
  await shot(page, 'r238-assign-line-light-1280')
  await pickPerson(page, page.locator('#holder'), '김하늘', haneul.id)
  await expect(page.locator('.assign-pledge')).toHaveCount(0)
  expect(errors).toEqual([])
})

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r238-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 서약 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const ip = `203.0.113.${30 + randomInt(3)}`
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
  return { user, personId: person.id, close: () => ctx.close() }
}

test('권한 — directory 수정이 없으면 화면 · api 404, 머리 칸 · 필터 · 메뉴가 없다 (R-238)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  const target = await post(page, '/api/directory/people', { email: `r238-${tag}-c@example.com`, name: '박도윤', orgId: null, jobRoleId: null })
  const { user, close } = await loginPlain(browser, page, tag)
  try {
    expect((await user.goto('/ko/people/training-import'))?.status()).toBe(404)
    expect((await user.request.get('/api/directory/training-import/template')).status()).toBe(404)
    const res = await user.request.post(`/api/directory/people/${target.id}/pledges`, { multipart: { signedOn: kstToday() } })
    expect(res.status()).toBe(404)
    await user.goto(`/ko/people/${target.id}`)
    await expect(user.locator('.person__sec')).toHaveCount(0)
    await user.goto('/ko/people?security=pledge')
    await expect(user.locator('#security')).toHaveCount(0)
    await expect(user.getByRole('link', { name: '교육 이수 가져오기' })).toHaveCount(0)
  } finally {
    await close()
  }
})
