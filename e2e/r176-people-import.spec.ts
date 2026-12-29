import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-176 — 임직원 CSV 가져오기(03-flows 14-1, 기준 그림 people-import-1214).
 * - 임직원 목록 더 보기(⋯) → "임직원 가져오기"(자산 › CSV 가져오기 › 임직원, R-322) → 네 단계 · 예시 파일 다운로드 → 파일 올리기 → 미리보기(건수 줄 · 오류 2줄) → 적용 → 목록.
 *   1280 · 390px. 이 테스트가 만든 조직 · 직무 · 사람만 쓰므로 공용 테스트 DB 에서도 건수가 같다(캡처의 목록은 이 테스트의 조직으로 거른다).
 * - 권한 그룹 없는 사용자 — 화면 · api · 예시 파일 모두 404, ⋯ 에 "임직원 가져오기" 가 없다.
 * 출처 IP 는 문서용 예약 대역 203.0.113.7 ~ 9(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

/** 엑셀이 저장하는 꼴 — BOM · CRLF */
const csv = (rows: string[][]) => '﻿' + [['이름', '이메일', '조직', '직책', '직무'], ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'

const NAMES = ['강서진', '문하람', '윤채원', '서지호', '오다인', '홍예준']

test('관리자 — ⋯ 에서 열어 미리보기(오류 2줄) 뒤 적용하면 목록에 들어온다 (R-176)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `가져오기 ${tag}` })
  const roleName = `가져오기 직무 ${tag}`
  await post(page, '/api/directory/job-roles', { name: roleName, cia: { c: 2, i: 2, a: 1 } })
  const rows = [
    ...NAMES.slice(0, 4).map((n, i) => [n, `r176-${tag}-${i}@example.com`, `가져오기 ${tag}`, i === 0 ? '팀장' : '', roleName]),
    ['한소율', `r176-${tag}-x@example.com`, `영업3팀 ${tag}`, '', roleName], // 6행 — 조직 없음
    ...NAMES.slice(4).map((n, i) => [n, `r176-${tag}-${i + 4}@example.com`, `가져오기 ${tag}`, '', roleName]),
    ['백도윤', '', `가져오기 ${tag}`, '', roleName], // 9행 — 이메일 빈 칸
  ]

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/people')
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('menuitem', { name: '임직원 가져오기' }).or(page.getByRole('link', { name: '임직원 가져오기' })).first().click()
  await page.waitForURL(/\/ko\/import\?kind=people$/)
  await expect(page.getByRole('heading', { level: 1, name: 'CSV 가져오기' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '가져올 종류' }).locator('[aria-current="page"]')).toHaveText('임직원')
  const steps = page.getByRole('list', { name: '진행 단계' })
  await expect(steps.locator('[aria-current="step"]')).toContainText('예시 파일 다운로드')

  // 예시 파일 — 열 다섯 개 · 예시 두 줄
  const t = await page.request.get('/api/directory/people/import/template')
  expect(t.status()).toBe(200)
  expect(t.headers()['content-disposition']).toContain(encodeURIComponent('임직원 가져오기 예시_'))
  const lines = (await t.text()).replace(/^﻿/, '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('"이름","이메일","조직","직책","직무","고용형태","소속업체","종료예정일"')
  expect(lines).toHaveLength(3)
  await shot(page, 'r176-import-start-light-1280')

  await page.setInputFiles('#people-import-file', { name: `people-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(rows)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  const preview = page.getByRole('region', { name: '미리보기' })
  await expect(preview).toBeVisible()
  await expect(steps.locator('[aria-current="step"]')).toHaveText('3미리보기')
  await expect(page.getByRole('heading', { name: '미리보기' })).toBeFocused()
  await expect(preview.locator('.people-import__counts')).toHaveText(/신규\s*6\s*변경\s*0\s*그대로\s*0\s*오류\s*2/)
  await expect(preview.locator('.people-import__counts .is-error')).toHaveText(/오류\s*2/) // 오류는 붉은색(13-387 ③)
  const errs = preview.locator('.people-import__errors li')
  await expect(errs).toHaveCount(2)
  await expect(errs.nth(0)).toContainText('6행')
  await expect(errs.nth(0)).toContainText(`조직을 찾을 수 없습니다: "영업3팀 ${tag}"`)
  await expect(errs.nth(1)).toContainText('9행')
  await expect(errs.nth(1)).toContainText('이메일 칸이 비어 있습니다.')
  const apply = preview.getByRole('button', { name: '오류 2행을 빼고 6명 적용' })
  await expect(apply).toBeEnabled()

  for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate((th) => { document.documentElement.dataset.theme = th }, theme)
    if (theme === 'dark') await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `r176-import-preview-${theme}-${width}`)
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await page.setViewportSize({ width: 1280, height: 1000 })

  await apply.click()
  await expect(page.getByRole('status').filter({ hasText: '가져오기를 적용했습니다' })).toHaveText('가져오기를 적용했습니다 — 신규 6명 · 변경 0명.')
  await expect(steps.locator('[aria-current="step"]')).toContainText('적용')

  // 같은 파일을 다시 올리면 모두 그대로 — 적용할 줄이 없다
  await page.setInputFiles('#people-import-file', { name: `people-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(rows)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(preview.locator('.people-import__counts')).toHaveText(/신규\s*0\s*변경\s*0\s*그대로\s*6\s*오류\s*2/)
  await expect(preview.getByRole('button', { name: '적용', exact: true })).toBeDisabled()

  // 적용 뒤 목록 — 이 테스트의 조직으로 거른다
  await page.goto(`/ko/people?orgId=${org.id}`)
  for (const n of NAMES) await expect(page.locator('.people__list').getByText(n, { exact: true })).toBeVisible()
  await shot(page, 'r176-people-after-light-1280')
  await page.setViewportSize({ width: 390, height: 1000 })
  await page.goto('/ko/people/import')
  expect(await overflowsX(page), '390px 가져오기 첫 화면 가로 넘침').toBe(false)
  expect(errors).toEqual([])
})

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r176-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 가져오기 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const ip = `203.0.113.${7 + randomInt(3)}`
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

test('권한 — directory 수정이 없으면 화면 · api · 예시 파일 모두 404, ⋯ 에 없다 (R-176)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const { user, close } = await loginPlain(browser, page, uniqueTag(5))
  try {
    expect((await user.goto('/ko/people/import'))?.status()).toBe(404)
    expect((await user.request.get('/api/directory/people/import/template')).status()).toBe(404)
    const res = await user.request.post('/api/directory/people/import', {
      multipart: { file: { name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv([['가', 'a@example.com', '본사', '', '개발자']])) } },
    })
    expect(res.status()).toBe(404)
    await user.goto('/ko/people')
    await expect(user.getByRole('link', { name: '임직원 가져오기' })).toHaveCount(0)
  } finally {
    await close()
  }
})
