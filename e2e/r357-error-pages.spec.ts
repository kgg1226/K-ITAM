import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { softwareNamed, uniqueTag } from './helpers'

/**
 * 리뷰 R-357 — 오류 화면 · 탭 제목 · 변경 이력 대상 링크(03-decisions 13-404, docs/screens/core-login.md "오류 화면",
 * rulebook 04-ui "브라우저 탭 제목").
 * - 404 의 세 경우(없는 주소 · 없는 항목 · 권한 없음)가 같은 상태 · 같은 문구이고 메뉴와 위쪽 줄이 남는다.
 * - 탭 제목은 "화면 이름 · K-ITAM", 자산 상세는 자산번호, 계약 상세는 종류만.
 * - 변경 이력 조회 권한만 있는 계정은 계약 · 직무 이름이 링크가 아니다(누르면 404 였다). 임직원 이름은 링크다.
 * 권한 그룹 계정의 출처 IP 는 문서용 예약 대역 192.0.2.1 ~ 9(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com.
 */
const BASE = 'http://localhost:3000'
const NOT_FOUND = { title: '화면을 찾을 수 없습니다', desc: '삭제되었거나 볼 수 있는 권한이 없는 화면입니다.' }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 404 화면 — 메뉴 · 위쪽 줄이 남고 제목 · 설명 한 줄만, 버튼 없음 */
async function expectNotFound(page: Page, path: string) {
  const res = await page.goto(path)
  expect(res?.status(), path).toBe(404)
  await expect(page.locator('aside nav'), path).toBeVisible()
  await expect(page.locator('.top')).toBeVisible()
  await expect(page.locator('main h1'), path).toHaveText(NOT_FOUND.title)
  await expect(page.locator('main .page-head__text > p'), path).toHaveText(NOT_FOUND.desc)
  await expect(page.locator('main button')).toHaveCount(0)
  await expect(page).toHaveTitle(`${NOT_FOUND.title} · K-ITAM`)
}

/** 권한 그룹 계정 — 임시 비밀번호로 로그인해 변경을 마친 창 */
async function groupUser(browser: Browser, page: Page, tag: string, levels: Record<string, number>) {
  const email = `e2e-r357-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 오류 화면 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const group = await post(page, '/api/admin/groups', { id: null, name: `E2E 오류 화면 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-357' })
  const ip = `192.0.2.${1 + randomInt(9)}`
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
  const cleanup = async () => {
    await ctx.close()
    await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 오류 화면 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-357 정리' } })
    await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-357 정리' } })
  }
  return { user, cleanup }
}

test('404 — 없는 주소 · 없는 항목 · 꺼진 기능 주소 모두 메뉴 안의 같은 화면이다', async ({ page }) => {
  await expectNotFound(page, '/ko/r357-no-such-page')
  await expectNotFound(page, '/ko/settings/r357/deep/path')
  await expectNotFound(page, '/ko/contracts/00000000-0000-4000-8000-000000000357')
  await expectNotFound(page, '/ko/assets/00000000-0000-4000-8000-000000000357')
})

test('탭 제목 — 화면 이름 · K-ITAM, 자산 상세는 자산번호, 계약 상세는 종류만', async ({ page }) => {
  await page.goto('/ko')
  await expect(page).toHaveTitle('대시보드 · K-ITAM')
  await page.goto('/ko/assets')
  await expect(page).toHaveTitle('자산 · K-ITAM')
  await expect(page.locator('main h1').first()).toContainText('자산')
  await page.goto('/ko/costs?tab=compare')
  await expect(page).toHaveTitle(`${(await page.locator('main h1').innerText()).trim()} · K-ITAM`)

  // 계약 상세 — 탭 제목에는 계약 이름을 싣지 않는다(방문 기록에 남지 않게)
  const contract = await post(page, '/api/cost/contracts', {
    name: `E2E 오류 화면 계약 ${uniqueTag()}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [(await softwareNamed(page, 'E2E 오류 화면 SW 고정')).id],
  })
  await page.goto(`/ko/contracts/${contract.id}`)
  await expect(page).toHaveTitle('계약 상세 · K-ITAM')
  await page.goto(`/ko/contracts/${contract.id}/edit`)
  await expect(page).toHaveTitle('계약 상세 · K-ITAM')

  // 자산 상세 — 목록 첫 자산의 자산번호
  await page.goto('/ko/assets')
  const first = page.locator('main table a[href*="/ko/assets/"]').first()
  if (await first.count()) {
    await first.click()
    await page.waitForURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
    const assetNo = (await page.locator('main h1').innerText()).trim().split('\n')[0]!.trim()
    await expect(page).toHaveTitle(`${assetNo} · K-ITAM`)
  }

  // 로그인 화면
  const anon = await page.context().browser()!.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } })
  const p = await anon.newPage()
  await p.goto('/ko/login')
  await expect(p).toHaveTitle('로그인 · K-ITAM')
  await anon.close()
})

test('권한이 없는 화면은 없는 화면과 같은 404 · 변경 이력의 계약 · 직무 이름은 링크가 아니다', async ({ browser, page }) => {
  const tag = uniqueTag()
  // 직무 변경 기록을 하나 남긴다
  await post(page, '/api/directory/job-roles', { name: `E2E 오류 화면 직무 ${tag}`, cia: { c: 1, i: 1, a: 1 } })
  const { user, cleanup } = await groupUser(browser, page, tag, { change_log: 1 })
  try {
    await expectNotFound(user, '/ko/settings/job-roles')
    await expectNotFound(user, '/ko/contracts')

    await user.goto('/ko/settings/changes?entity=job_role&entity=contract')
    const rows = user.locator('main table tbody tr')
    if (await rows.count()) {
      await expect(user.locator('main table tbody a[href*="/settings/job-roles"]')).toHaveCount(0)
      await expect(user.locator('main table tbody a[href*="/contracts/"]')).toHaveCount(0)
    }
    await user.goto('/ko/settings/changes?entity=person')
    const personLinks = user.locator('main table tbody td a[href^="/ko/people/"]')
    if (await user.locator('main table tbody tr').count()) expect(await personLinks.count()).toBeGreaterThan(0)
  } finally {
    await cleanup()
  }
})
