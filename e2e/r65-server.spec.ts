import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-65 ① — 원장 몸통 화면의 서버 쪽 막힘(QA 순회 2026-12-03 #1 · #3 · #11).
 *
 * - 가: 자산 등록 · 수정 · 상세를 주소로 열 때 **없음 · 권한 없음은 모두 404** 다(500 이 아니다, 07-permissions). 같은 꼴이던
 *   변경 이력 화면도 — `change_log` 조회 권한 없음 · uuid 아닌 `?detail=`.
 * - 다: 겹치는 시리얼로 저장하면 안내 줄 아래 "기존 자산으로 이동"(그 자산 상세 링크) · "그대로 편집"(시리얼 칸에 초점) 둘.
 * - 카: 시리얼 칸은 120자까지만 받고, api 의 거름 문구에 영문 키(`serial`)가 없다.
 *
 * 권한 없는 계정은 이 테스트가 만든다 — 관리자가 임직원 한 명에게 계정 생성으로 계정을 만들고(임시 비밀번호는 api 응답에서 받아
 * 메모리에만 둔다 · 찍지 않는다), 새 비밀번호도 테스트 안에서 만들어 쓰고 버린다. 출처 IP 는 문서용 예약 대역(RFC 5737)
 * 203.0.113.150 ~ 199 — 다른 테스트의 대역과 겹치지 않는다. 메일은 example.com 이다(03-decisions 13-150).
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}

const blank = { classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

/** 권한 그룹 없는 사용자 하나로 들어간 브라우저 — 비밀번호 변경까지 마친다 */
async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r65-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 막힘 사람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()

  const ip = `203.0.113.${150 + (Number.parseInt(tag, 16) % 50)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/assets')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 주소로 넘어갔는지 본다(07-pitfalls 47)
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user, personId: person.id }
}

test('가 — 없음 · 권한 없음은 404, 500 이 아니다 (R-65 가)', async ({ page, browser }) => {
  const tag = randomBytes(3).toString('hex')
  const { ctx, user, personId } = await plainUser(browser, page, tag)
  const mine = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 내 노트북 ${tag}`, serial: null })
  // 할당은 204(본문 없음)
  const assigned = await page.request.post(`/api/lifecycle/assets/${mine.id}/action`, { data: { action: 'ASSIGN', holderId: personId } })
  expect(assigned.status()).toBe(204)
  const others = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 남의 노트북 ${tag}`, serial: null })

  // 일반 사용자 — 등록 · 남의 자산 수정 · 자기 자산 수정 · 변경 이력
  for (const url of ['/ko/assets/new', `/ko/assets/${others.id}/edit`, `/ko/assets/${mine.id}/edit`, '/ko/settings/changes']) {
    const res = await user.goto(url)
    expect(res?.status(), url).toBe(404)
  }
  // 자기 자산 상세는 그대로 열린다
  expect((await user.goto(`/ko/assets/${mine.id}`))?.status()).toBe(200)
  await ctx.close()

  // 최고 관리자 — 없는 uuid 의 상세 · 수정, uuid 아닌 변경 이력 펼치기
  const errors = watchErrors(page)
  const ghost = randomUUID()
  for (const url of [`/ko/assets/${ghost}`, `/ko/assets/${ghost}/edit`]) {
    expect((await page.goto(url))?.status(), url).toBe(404)
  }
  expect((await page.goto('/ko/settings/changes?detail=not-a-uuid'))?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('변경 이력')
  expect(errors.filter((e) => !e.includes('404'))).toEqual([])
})

test('다 · 카 — 겹친 시리얼은 이동 · 편집 둘을 묻고, 시리얼 칸은 120자까지 (R-65 다 · 카)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const tag = randomBytes(3).toString('hex')
  const serial = `SN-E2E-R65-${tag}`
  const first = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 먼저 노트북 ${tag}`, serial })
  const firstNo = ((await (await page.request.get(`/api/lifecycle/assets/${first.id}`)).json()) as { assetNo: string }).assetNo

  // 카 — 칸이 120자까지만 받고, api 를 바로 불러도 영문 키가 나오지 않는다
  await page.goto('/ko/assets/new')
  await expect(page.locator('#serial')).toHaveAttribute('maxlength', '120')
  await expect(page.locator('#model')).toHaveAttribute('maxlength', '120')
  const long = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: 'E2E 긴 시리얼', serial: 'S'.repeat(121) } })
  expect(long.status()).toBe(400)
  const msg = ((await long.json()) as { message: string }).message
  expect(msg).toBe('시리얼 칸은 120자까지 적으십시오.')
  expect(msg).not.toMatch(/serial/i)

  // 다 — 같은 시리얼로 저장
  await page.fill('#name', `E2E 나중 노트북 ${tag}`)
  await page.fill('#serial', serial)
  await page.getByRole('button', { name: '저장' }).click()
  // 분류 없이 저장 — 한 번 확인한다(13-396 ③ · 리뷰 R-344)
  await page.getByRole('button', { name: '분류 없이 등록' }).click()
  await expect(page.locator('#asset-form-error')).toContainText(`이미 ${firstNo} 에 등록되어 있습니다`)
  const go = page.getByRole('link', { name: `기존 자산으로 이동 · ${firstNo}` })
  await expect(go).toHaveAttribute('href', `/ko/assets/${first.id}`)
  await expect(page.locator('#serial')).toHaveAttribute('aria-invalid', 'true')

  await page.getByRole('button', { name: '그대로 편집' }).click()
  await expect(page.locator('#serial')).toBeFocused()
  await go.click()
  await page.waitForURL(`**/ko/assets/${first.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(firstNo)
})
