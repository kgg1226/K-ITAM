import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { ADMIN, ensureAdminPerson, pickPerson, watchErrors, uniqueTag } from './helpers'

/**
 * 리뷰 R-68 — 퇴사 정리 상자(03-decisions 13-161, screens 임직원 상세).
 *
 * 사용 중 자산 하나 · 계정 하나 · 관리 책임자인 소프트웨어 하나인 사람을 만든다 → 임직원 상세 `?do=leave` 에 상자 세 묶음,
 * "퇴사 확정" 은 꺼져 있고 까닭 한 줄 → "회수 접수" → 켜짐 → 퇴사 → 남은 계정은 계정 관리 "확인 필요", 맡은 소프트웨어는
 * 소프트웨어 목록 "관리 책임자 재지정 필요"(05-questions U5-7 (나) · 03-decisions 13-167)에 있다.
 *
 * 관리 책임자는 지정만으로는 맡지 않는다 — 받는 사람이 이관 확인해야 한다(03-flows 21). 그래서 그 사람에게 계정 생성으로 로그인 계정을
 * 만들고(임시 비밀번호는 api 응답에서 받아 이 테스트 안에서만 쓰고 남기지 않는다 — list-boxes.spec 과 같은 길) 그 계정으로 확인한다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

const BASE = 'http://localhost:3000'
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

test('퇴사 정리 상자 — 세 묶음, 자산을 회수 접수해야 "퇴사 확정" 이 켜지고, 남은 계정 · 맡은 것은 퇴사 뒤 제자리로 간다', async ({ page, browser }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const email = `e2e-r68-${tag}@example.com`
  const person = await post<{ id: string; name: string }>(page, '/api/directory/people', {
    email, name: `E2E 정리 대상 ${tag}`, orgId: null, jobRoleId: null,
  })

  // ── 사용 중 자산 하나 ──
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 퇴사 노트북 ${tag}`, classId: null, ...blank })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: person.id })
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${asset.id}`)).json()) as { assetNo: string }

  // ── 계정 하나(소프트웨어 1) · 관리 책임자인 소프트웨어 하나(소프트웨어 2) ──
  const swUsed = `E2E 퇴사 메신저 ${tag}`
  const swManaged = `E2E 퇴사 디자인도구 ${tag}`
  const used = await post(page, '/api/account/software', { name: swUsed, vendor: null, type: 'SAAS', note: null })
  const managed = await post(page, '/api/account/software', { name: swManaged, vendor: null, type: 'SAAS', note: null })
  await post(page, '/api/account/accounts', {
    softwareId: used.id, planId: null, personId: person.id, isAdmin: false, consumesSeat: false,
    isShared: false, sharedAccountResponsibleId: null, loginId: `r68-${tag}`,
  })
  // 지정은 이관 대기 — 그 사람이 로그인해 확인해야 맡는다
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  await post(page, `/api/account/software/${managed.id}/manager`, { personId: person.id, reason: 'e2e 관리 책임자' })
  const ip = `192.0.2.${200 + randomInt(50)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const other = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const them = await other.newPage()
  const signIn = await other.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await them.goto('/ko/software?view=table')
  await them.waitForURL(/\/password$/)
  await them.fill('#cur', granted.tempPassword!)
  await them.fill('#new', next)
  await them.fill('#again', next)
  await them.click('button[type=submit]')
  await them.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  const accept = await other.request.post(`/api/account/software/${managed.id}/manager/accept`, { headers: { origin: BASE } })
  expect(accept.status()).toBe(204)
  await other.close()

  // ── 임직원 목록 줄의 "퇴사 처리" 는 상세의 퇴사 칸으로 간다 ──
  await page.goto('/ko/people')
  const row = page.locator('tr').filter({ hasText: person.name })
  await expect(row.getByRole('link', { name: '퇴사 처리' })).toHaveAttribute('href', `/ko/people/${person.id}?do=leave`)
  await row.getByRole('link', { name: '퇴사 처리' }).click()
  await page.waitForURL(new RegExp(`/ko/people/${person.id}\\?do=leave$`))

  // ── 상자 세 묶음 ──
  const box = page.getByRole('region', { name: '퇴사 정리' })
  const assets = box.getByRole('region', { name: /^회수할 자산/ })
  const accounts = box.getByRole('region', { name: /^해제할 계정/ })
  const handovers = box.getByRole('region', { name: /^맡은 것/ })
  await expect(assets.locator('.offboard__count')).toHaveText('1')
  const assetRow = assets.getByRole('listitem')
  await expect(assetRow.getByRole('link', { name: assetNo })).toHaveAttribute('href', `/ko/assets/${asset.id}`)
  await expect(assetRow).toContainText(`E2E 퇴사 노트북 ${tag}`)
  await expect(assetRow).toContainText('사용 중')
  await expect(accounts.locator('.offboard__count')).toHaveText('1')
  await expect(accounts.getByRole('link', { name: swUsed })).toHaveAttribute('href', `/ko/software/${used.id}`)
  await expect(accounts.getByRole('button', { name: `${swUsed} 해제` })).toBeVisible()
  await expect(handovers.locator('.offboard__count')).toHaveText('1')
  await expect(handovers.getByRole('link', { name: swManaged })).toHaveAttribute('href', `/ko/software/${managed.id}`)
  await expect(handovers.getByRole('listitem')).toContainText('관리 책임자')
  await expect(box).toContainText("남은 계정 · 맡은 공용 계정은 퇴사 뒤 소프트웨어 계정 '확인 필요' 에, 맡은 소프트웨어는 소프트웨어 목록 '관리 책임자 재지정 필요' 에 올라갑니다.")

  // ── 자산이 남아 있으면 "퇴사 확정" 이 꺼져 있고, 까닭이 단추에 이어져 있다(초점은 받는다) ──
  const leave = page.getByRole('region', { name: '퇴사 처리' })
  const confirm = leave.getByRole('button', { name: '퇴사 확정' })
  await leave.getByLabel('파기 예정일').fill('2999/01/01')
  await expect(confirm).toBeDisabled()
  await expect(confirm).toHaveAccessibleDescription('보유 자산을 모두 회수 접수해야 퇴사할 수 있습니다.')
  await confirm.click({ force: true })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('재직')

  // ── 인수자 지정 — 줄 아래 칸에서 넘겨받을 사람을 고르면 이관 대기로 남는다(맡는 것은 받는 사람이 확인한 뒤) ──
  const me = await ensureAdminPerson(page)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const meId = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())!.id
  const handover = handovers.getByRole('button', { name: `인수자 지정 ${swManaged}` })
  await expect(handover).toHaveAttribute('aria-expanded', 'false')
  await handover.click()
  await expect(handover).toHaveAttribute('aria-expanded', 'true')
  await expect(handovers.getByLabel('사유 (필수)')).toHaveValue('퇴사 정리')
  // 맡길 사람은 검색형 한 사람 칸(13-362) — 떠나는 사람은 후보에서 빠진다
  await pickPerson(handovers, handovers.locator('.mgr-form .pick__value'), me, meId)
  await handovers.getByRole('button', { name: '지정', exact: true }).click()
  await expect(handovers.locator('.tag--pending')).toHaveText(`이관 대기 — ${me}`)
  await expect(box.getByRole('heading', { name: '퇴사 정리' })).toBeFocused()

  // ── 회수 접수 → 줄이 빠지고 초점은 상자 제목, "퇴사 확정" 이 켜진다 ──
  await assets.getByRole('button', { name: `회수 접수 ${assetNo}` }).click()
  await expect(box.getByRole('region', { name: /^회수할 자산/ })).toHaveCount(0)
  await expect(box.getByRole('heading', { name: '퇴사 정리' })).toBeFocused()
  await expect(confirm).toBeEnabled()
  await expect(confirm).not.toHaveAttribute('aria-describedby')
  await confirm.click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('퇴사')

  // ── 남은 계정은 계정 관리 "확인 필요"(기본), 맡은 소프트웨어는 "관리 책임자 재지정 필요" ──
  await page.goto(`/ko/accounts?softwareId=${used.id}`)
  const accountRow = page.locator('table.accounts tbody tr').filter({ hasText: person.name })
  await expect(accountRow.locator('.accounts__status')).toContainText('회수 필요')
  await page.goto('/ko/software?view=table&managerLeft=1')
  await expect(page.locator('.software__table tbody tr').filter({ hasText: swManaged })).toHaveCount(1)
  await expect(page.locator('.software__table tbody tr').filter({ hasText: swUsed })).toHaveCount(0)

  expect(errors).toEqual([])
})
