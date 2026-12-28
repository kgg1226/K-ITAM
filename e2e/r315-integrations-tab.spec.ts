import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-315 — 관리자 설정 "외부 연동" 탭(03-decisions 13-383 ① · ②, screens 관리자 설정 "외부 연동").
 *
 * 흩어져 있던 연결 줄(일반 설정 "외부 연동" 카드 · 알림 · 메신저 탭의 메신저 연결 · 관리자 설정 머리의 업데이트 확인)이
 * 최고 관리자만 여는 탭 하나에 모인다. 서버 .env 로 켜는 연결은 회색 "서버 설정" 태그(title "서버 .env 에서 변경 · 재시작 필요"),
 * 상태를 쓰지 않는 셋(환율 · 접속 위치 IP 목록 · 의견함 저장소)은 이름 줄 + 그 화면 링크다.
 * 최고 관리자가 아니면 탭이 없고 주소로 열어도 404 다.
 *
 * 둘째 계정의 임시 비밀번호는 api 응답에서 받아 이 테스트 안에서만 쓴다(r69-ip-log.spec 과 같은 길). 이름은 지어낸 것,
 * 메일은 example.com 이다(03-decisions 13-150). 출처 IP 는 문서용 예약 대역(RFC 5737) 198.51.100.240~249.
 */

const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const res = method === 'POST' ? await page.request.post(url, { data }) : await page.request.put(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

test('외부 연동 탭 — 연결 줄이 한 곳에 모이고, 서버 설정 태그와 화면 링크가 붙는다(R-315)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/settings/admin/company')
  await page.locator('.tabs a', { hasText: '외부 연동' }).click()
  await page.waitForURL(/\/ko\/settings\/admin\/integrations$/)
  await expect(page.locator('.top__crumb')).toHaveText(/관리자 설정\s*›\s*외부 연동/)
  // 탭 순서 — 기능 바로 뒤
  const tabs = await page.locator('.tabs a').allTextContents()
  expect(tabs.indexOf('외부 연동')).toBe(tabs.indexOf('기능') + 1)

  const card = page.locator('#integrations')
  for (const name of ['PC 관리 프로그램', 'AWS 읽기 연결', '업데이트 확인']) await expect(card).toContainText(name)
  // 서버 .env 로 켜는 연결 — 회색 태그와 title
  const server = card.locator('.tag--quiet', { hasText: '서버 설정' })
  expect(await server.count()).toBeGreaterThanOrEqual(3)
  await expect(server.first()).toHaveAttribute('title', '서버 .env 에서 변경 · 재시작 필요')
  // AWS 읽기 연결 줄은 접근 키를 화면에서 넣으므로 title 이 다르다(13-383 ② 보충)
  await expect(card.locator('.settings__row', { hasText: 'AWS 읽기 연결' }).locator('.tag--quiet', { hasText: '서버 설정' }))
    .toHaveAttribute('title', '공급자 · 리전은 서버 .env 에서 변경 · 재시작 필요')
  // 상태를 쓰지 않는 셋 — 이름 줄 + 그 화면 링크(기능이 꺼진 화면은 줄도 없다)
  for (const [label, link, href] of [
    ['환율', '비용 화면', '/ko/costs'],
    ['접속 위치 IP 목록', '접속 위치 화면', '/ko/settings/access-location'],
    ['의견함 저장소', '의견함 화면', '/ko/feedback'],
  ] as const) {
    const row = card.locator('.settings__row', { hasText: label })
    if (!(await row.count())) continue
    await expect(row.locator('a.integration-link')).toHaveText(`${link} →`)
    await expect(row.locator('a.integration-link')).toHaveAttribute('href', href)
  }
  // 메신저 연결도 이 탭에 있다
  await expect(page.locator('#messenger')).toContainText('메신저 연결')

  // 옛 자리에는 없다 — 일반 설정 카드 · 알림 · 메신저 탭의 메신저 연결 · 관리자 설정 머리의 업데이트 확인 줄
  await page.goto('/ko/settings')
  await expect(page.locator('#integrations')).toHaveCount(0)
  await page.goto('/ko/settings/admin/notify')
  await expect(page.locator('#messenger')).toHaveCount(0)
  await expect(page.locator('#update-check')).toHaveCount(0)
  await expect(page.locator('.release-head__version')).toBeVisible()

  // 390px 에서도 가로로 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/admin/integrations')
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('외부 연동 탭 — 최고 관리자가 아니면 탭이 없고 주소로 열어도 404 다(R-315)', async ({ page, browser }) => {
  const tag = uniqueTag(6)
  const email = `e2e-r315-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 연동 조회 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  // 회사 정보 · 알림 조회 — 관리자 설정은 열리지만 최고 관리자는 아니다
  await post(page, '/api/admin/users', {
    userId: granted.userId, groupIds: [], levels: { company: 1, notify: 1 }, ipRestricted: false, superadmin: false, reason: 'e2e R-315 관리자 설정 조회만',
  }, 'PUT')

  const ip = `198.51.100.${240 + randomInt(10)}`
  const other = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  try {
    const them = await other.newPage()
    const signIn = await other.request.post('/api/auth/sign-in/email', {
      headers: { 'x-real-ip': ip, 'content-type': 'application/json' },
      data: { email, password: granted.tempPassword },
    })
    expect(signIn.status()).toBe(200)
    const next = `${randomBytes(12).toString('base64url')}Aa1!`
    await them.goto('/ko/settings/admin/company')
    await them.waitForURL(/\/password$/)
    await them.fill('#cur', granted.tempPassword!)
    await them.fill('#new', next)
    await them.fill('#again', next)
    await them.click('button[type=submit]')
    await them.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })

    await them.goto('/ko/settings/admin/company')
    await expect(them.locator('.tabs a', { hasText: '회사 정보' })).toBeVisible()
    await expect(them.locator('.tabs a', { hasText: '외부 연동' })).toHaveCount(0)
    const res = await them.goto('/ko/settings/admin/integrations')
    expect(res?.status()).toBe(404)
    // 설정 검색에도 없다
    await them.goto('/ko/settings')
    await them.getByRole('combobox', { name: '설정 검색' }).fill('메신저 연결')
    await expect(them.locator('.sset__res a', { hasText: '외부 연동' })).toHaveCount(0)
  } finally {
    await other.close()
  }
})
