import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { openToday, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-188 — 정기 점검 탭(screens "정기 점검", 03-flows 26 · 03-decisions 13-249, 기준 그림 periodic-checks-1216).
 * ① 최고 관리자 — 대시보드 "정기 점검 n건"(무채색, 기한 지남이면 숫자만 주황) → 탭 네 구획 · 열세 줄(구성도 현행화 R-191 · 보조저장매체 실태 점검 R-193 · 반출입 이력 점검 R-194 · 계정 검토 R-197 · 운영 권한 목록 확인 R-224 · 교육 이수 확인 R-238) → 분기 업무 완료 기록(창 · 메모 안내) →
 *    다음 분기로 넘어감 → 다시 기록하면 "완료 · 날짜 · 점검자", 오늘 할 일 n 이 준다. 업무 · 기간 기록은 한 번뿐이라 **빈 테스트 DB 에서만 돈다**(`E2E_EMPTY_DB=1`).
 * ② 로그인 이력 조회만 있는 사용자 — 로그 점검 줄만 보이고, 남의 업무 기록은 api 404. 권한이 없으면 탭이 404(공용 테스트 DB 에서도 돈다).
 * 출처 IP 는 문서용 예약 대역 203.0.113.60 ~ 68(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

const todayCard = (page: Page) => page.getByRole('link', { name: /^\d+ 정기 점검/ })
const row = (page: Page, task: string) => page.locator(`tr.checks__row[data-task="${task}"]`)

test('최고 관리자 — 네 구획 열다섯 줄, 분기 업무 완료 기록, 오늘 할 일이 준다 (R-188)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')
  test.setTimeout(180_000)
  const errors = watchErrors(page)

  // 대시보드 — "정기 점검 n건", 무채색 카드(기한 지남이 있으면 숫자만 주황)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko')
  await expect(todayCard(page)).toHaveAccessibleName(/^15 정기 점검 /)
  await expect(todayCard(page)).not.toHaveClass(/today-card--/)
  await expect(todayCard(page).locator('.today-card__num')).toHaveClass(/is-warn/)
  await expect(todayCard(page)).toContainText(/기한 지남 \d+/)
  await expect(page.getByRole('link', { name: /^\d+ 로그 점검 / })).toHaveCount(0)
  const before = await page.locator('.today-card__sub', { hasText: /기한 지남/ }).textContent()

  // 탭 — 기록 묶음의 넷째 탭, 구획 넷 · 열다섯 줄, 머리 설명 없음(13-247)
  await page.goto('/ko/settings/checks')
  await expect(page.getByRole('heading', { level: 1, name: '정기 점검' })).toBeVisible()
  await expect(page.locator('.tabs').getByRole('link')).toHaveText(['변경 이력', '로그인 이력', '개인정보 접속기록', '접속 위치', '내보내기', '정기 점검'])
  await expect(page.locator('.checks__group th')).toHaveText(['매월', '분기', '반기', '연 1회'])
  await expect(page.locator('.checks__task')).toHaveText([
    '로그 점검', '월간 내보내기 확인', '서버 OS 업데이트', '복구 리허설', '클라우드 보안 설정 점검', '반출입 이력 점검', '보조저장매체 실태 점검', '계정 검토',
    '자산 실사', '권한 검토', '비밀 값 교체', '구성도 현행화', '운영 권한 목록 확인', '교육 이수 확인', '도입 소프트웨어 재검토',
  ])
  await expect(page.locator('.page-head__text p')).toHaveCount(0)
  // 앱 안 업무는 줄 끝 링크
  await expect(row(page, 'ASSET_AUDIT').getByRole('link', { name: '실사 →' })).toHaveAttribute('href', '/ko/audit')
  await expect(row(page, 'PERMISSION_REVIEW').getByRole('link', { name: '권한 내보내기 →' })).toHaveAttribute('href', '/ko/exports?target=users')
  await expect(row(page, 'SECRET_ROTATION').getByRole('link')).toHaveCount(0)

  // 클라우드 보안 설정 점검 — 앞 분기가 기한 지남(주황)
  const cloud = row(page, 'CLOUD_REVIEW')
  await expect(cloud.locator('.checks__state .checks__overdue')).toHaveText(/^기한 지남 · \d{4}\/\d{2}\/\d{2}$/)
  const prevQ = (await cloud.locator('.checks__period').textContent())!.trim()

  // 완료 기록 창 — 로그 점검과 같은 모양 · 같은 검사(이상 있음이면 메모 필수)
  await cloud.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: `클라우드 보안 설정 점검 · ${prevQ} 완료 기록` })
  await expect(dlg).toBeVisible()
  await expect(dlg).toContainText(/점검일 \d{4}\/\d{2}\/\d{2} · 점검자 .+ \(자동 입력\)/)
  await dlg.getByRole('radio', { name: '이상 있음' }).check()
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg.getByRole('alert')).toContainText('메모')
  await dlg.getByRole('textbox').fill('보안 그룹 규칙 하나 정리(예시)')
  await shot(page, 'r188-dialog-light-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()

  // 다음 분기로 넘어간다 — 미완료(무채색)
  await expect(cloud.locator('.checks__period')).not.toHaveText(prevQ)
  await expect(cloud.locator('.checks__state')).toHaveText('미완료')
  const nowQ = (await cloud.locator('.checks__period').textContent())!.trim()
  // 같은 기간을 다시 보내면 거절
  expect((await page.request.post('/api/settings/checks', { data: { task: 'CLOUD_REVIEW', period: '2000-Q1', result: 'OK', memo: '' } })).status()).toBe(409)

  // 이번 분기도 기록 → 완료 · 날짜 · 점검자, 버튼 없음
  await cloud.getByRole('button', { name: '완료 기록' }).click()
  const dlg2 = page.getByRole('dialog', { name: `클라우드 보안 설정 점검 · ${nowQ} 완료 기록` })
  await dlg2.getByRole('button', { name: '저장' }).click()
  await expect(dlg2).toBeHidden()
  await expect(cloud.locator('.checks__state')).toHaveText(/^완료 · \d{4}\/\d{2}\/\d{2} · .+$/)
  await expect(cloud.getByRole('button')).toHaveCount(0)

  // 로그 점검 줄 — 로그인 이력 화면의 한 줄과 같은 기록
  await view(page, '/ko/settings/login-log', 'light', 1280)
  await page.getByRole('region', { name: '로그인 이력 · 변경 이력 · 개인정보 접속기록 점검' }).getByRole('button', { name: '점검 기록 남기기' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.goto('/ko/settings/checks')
  await expect(row(page, 'LOG_REVIEW').locator('.checks__state')).toHaveText(/^완료 · /)

  // 세 모습 — 기한 지남 · 미완료 · 완료가 섞인 탭
  for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    await view(page, '/ko/settings/checks', theme, width)
    await expect(page.locator('.checks__overdue').first()).toBeVisible()
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `r188-checks-${theme}-${width}`)
  }

  // 대시보드 — 두 줄(클라우드 · 로그 점검)이 끝나 n 이 13(열다섯에서 둘, 서버 OS 업데이트 R-264 · 반출입 이력 점검 R-194 · 운영 권한 목록 확인 R-224 · 교육 이수 확인 R-238 · 도입 소프트웨어 재검토 R-239 포함)
  await view(page, '/ko', 'light', 1280)
  await expect(todayCard(page)).toHaveAccessibleName(/^13 정기 점검 /)
  expect(await page.locator('.today-card__sub', { hasText: /기한 지남/ }).textContent()).not.toBe(before)
  await shot(page, 'r188-dashboard-light-1280')

  // 변경 이력 — 정기 점검 기록이 작업명 "생성" · 대상 종류 "정기 점검" 으로 남는다
  await page.goto('/ko/settings/changes?entity=periodic_check')
  await expect(page.locator('.changes__table tbody tr')).toHaveCount(2)
  expect(errors).toEqual([])
})

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function login(browser: Browser, page: Page, tag: string, levels: Record<string, number> | null, slot: 0 | 1) {
  const email = `e2e-r188-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 점검 담당 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const name = `E2E 정기 점검 ${tag}`
  const group = levels ? await post(page, '/api/admin/groups', { id: null, name, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-188' }) : null
  // 로그인마다 다른 주소 묶음 — 한 테스트 안 두 번의 로그인이 같은 속도 제한 버킷에 들지 않는다
  const ip = `203.0.113.${60 + slot * 4 + randomInt(4)}`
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
    if (group) {
      await page.request.post('/api/admin/groups', { data: { id: group.id, name, description: null, levels, memberIds: [], reason: 'e2e R-188 정리' } })
      await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-188 정리' } })
    }
  }
  return { user, cleanup }
}

test('권한 — 로그인 이력 조회만 있으면 로그 점검 줄만, 남의 업무는 404, 권한이 없으면 탭이 없다 (R-188)', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const tag = uniqueTag(5)
  const logOnly = await login(browser, page, `${tag}a`, { login_log: 1 }, 0)
  try {
    const u = logOnly.user
    await u.goto('/ko/settings/checks')
    await expect(u.locator('.checks__task')).toHaveText(['로그 점검'])
    await expect(u.locator('.checks__group th')).toHaveText(['매월'])
    expect((await u.request.post('/api/settings/checks', { data: { task: 'SECRET_ROTATION', period: '2026', result: 'OK', memo: '' } })).status()).toBe(404)
    expect((await u.request.post('/api/settings/checks', { data: { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' } })).status()).toBe(404)
    // 오늘 할 일 — 로그 점검 줄이 미완료면 "정기 점검 1", 끝났으면 펼쳐야 보이는 회색 "0"(13-378 · 리뷰 R-310)
    const done = /^완료 · /.test((await u.locator('.checks__state').textContent())!.trim())
    await u.goto('/ko')
    await openToday(u)
    if (done) await expect(todayCard(u)).toHaveAccessibleName(/^0 정기 점검 /)
    else await expect(todayCard(u)).toHaveAccessibleName(/^1 정기 점검 /)
  } finally {
    await logOnly.cleanup()
  }
  const none = await login(browser, page, `${tag}b`, null, 1)
  try {
    const res = await none.user.goto('/ko/settings/checks')
    expect(res?.status()).toBe(404)
    await none.user.goto('/ko')
    await expect(todayCard(none.user)).toHaveCount(0)
    expect((await none.user.request.post('/api/settings/checks', { data: { task: 'CLOUD_REVIEW', period: '2026-Q4', result: 'OK', memo: '' } })).status()).toBe(404)
  } finally {
    await none.cleanup()
  }
})
