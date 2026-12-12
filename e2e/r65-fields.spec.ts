import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-65 ② — 소프트웨어 · 임직원 칸(QA 순회 2026-12-03 #2 · #10 · #12 · #13).
 *
 * - 나: 할당 묶음의 플랜 칸 처음 값은 유일한 플랜 → 여럿이면 첫 플랜, 좌석 칸은 플랜이 있으면 켜고 "플랜 없음" 이면 끄고 잠근다(13-157).
 *   그래서 사람만 고르면 꽉 찬 플랜의 시트 상한 줄이 선다(13-223 — 예전에는 "플랜 없음 + 좌석" 으로 막혔다).
 * - 차: 화면 글자는 "로그인 아이디" 하나다("계정 식별자" 없음).
 * - 타: 소프트웨어 상세 계정 검색은 "검색" 단추 없이 Enter 로 거른다 — 고른 플랜 칩은 그대로 든다.
 * - 파: 임직원 목록은 보는 곳이다(13-156) — `directory` 수정 권한이 있어도 줄에 고르기 칸이 없고, 조직 칸은 조직 화면 링크, 직무 칸은 글자다.
 *   줄의 휴직 · 퇴사 처리 단추는 그대로다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

const person = (page: Page, tag: string, n: number, extra: { orgId?: string | null; jobRoleId?: string | null } = {}) =>
  post<{ id: string; name: string }>(page, '/api/directory/people', {
    email: `e2e-r65f-${tag}-${n}@example.com`, name: `E2E 칸 ${tag}-${n}`, orgId: null, jobRoleId: null, ...extra,
  })

/** 이름 있는 플랜 하나(상한 2)만 있는 소프트웨어 — 플랜을 더하면 저절로 생긴 기본 플랜은 걷힌다(13-123) */
async function softwareWithSeats(page: Page, tag: string) {
  const sw = await post(page, '/api/account/software', { name: `E2E 칸 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const plan = await post(page, '/api/account/plans', { softwareId: sw.id, name: '상한 둘', seatTotal: 2, unitPrice: null, currency: null, order: 1 })
  return { swId: sw.id, planId: plan.id }
}

async function account(page: Page, softwareId: string, planId: string, personId: string, loginId: string) {
  await post(page, '/api/account/accounts', {
    softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId,
  })
}

test('나 · 차 · 타 — 처음 플랜으로 시트 초과 상자가 뜨고, "로그인 아이디" 하나, 검색은 Enter 로 (R-65)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const { swId, planId } = await softwareWithSeats(page, tag)
  const [p1, p2, p3] = await Promise.all([1, 2, 3].map((n) => person(page, tag, n)))
  await account(page, swId, planId, p1!.id, `r65f-${tag}-one`)
  await account(page, swId, planId, p2!.id, `r65f-${tag}-two`)

  // ── 나: 플랜 하나(상한 2)에 둘이 쓰는 소프트웨어 — 칸을 열면 그 플랜이 골라져 있고 좌석 칸이 켜져 있다 ──
  await page.goto(`/ko/software/${swId}?do=assign`)
  const form = page.locator('#sw-side form.assign')
  const planPick = form.getByLabel('플랜', { exact: true })
  const seat = form.getByLabel('시트', { exact: true })
  await expect(planPick).toHaveValue(planId)
  await expect(seat).toBeChecked()
  await expect(seat).toBeEnabled()

  // 사람만 고르면 — 꽉 찬 플랜의 시트 상한 줄이 서고 할당 단추가 꺼진다(13-223)
  await form.getByRole('searchbox').fill(p3!.name)
  await form.getByLabel(p3!.name, { exact: true }).check()
  const box = form.getByRole('alert')
  await expect(box).toBeVisible()
  await expect(box).toContainText('상한 둘')
  await expect(form.getByRole('button', { name: '계정 할당' })).toBeDisabled()

  // "플랜 없음" 을 고르면 좌석 칸이 꺼지고 잠긴다 — 시트를 쓰지 않으니 줄도 사라진다
  await planPick.selectOption({ label: '플랜 없음' })
  await expect(seat).not.toBeChecked()
  await expect(seat).toBeDisabled()
  await expect(box).toHaveCount(0)
  // 플랜을 다시 고르면 좌석 칸이 켜진다
  await planPick.selectOption(planId)
  await expect(seat).toBeChecked()
  await expect(seat).toBeEnabled()

  // ── 차: 계정 표의 머리는 "로그인 아이디", "계정 식별자" 는 어디에도 없다 ──
  await page.goto(`/ko/software/${swId}`)
  await expect(page.getByRole('columnheader', { name: '로그인 아이디' })).toBeVisible()
  await expect(page.getByText('계정 식별자')).toHaveCount(0)

  // ── 타: 플랜 칩을 고른 채 검색 — "검색" 단추가 없고 Enter 로 거른다. 칩은 숨은 칸으로 든다 ──
  await page.getByRole('link', { name: /^상한 둘\s*2$/ }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/software/${swId}\\?plan=${planId}$`))
  const filter = page.getByRole('form', { name: '이름 · 로그인 아이디 검색' })
  await expect(filter.getByRole('button')).toHaveCount(0)
  const q = filter.getByRole('searchbox')
  await q.fill(`r65f-${tag}-two`)
  await q.press('Enter')
  await expect(page).toHaveURL(new RegExp(`plan=${planId}&q=r65f-${tag}-two$`))
  const rows = page.locator('table.accounts tbody tr')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(p2!.name)

  expect(errors).toEqual([])
})

test('파 — 임직원 목록은 보는 곳: 고르기 칸 없이 조직은 링크, 직무는 글자, 줄 단추는 그대로 (R-65 · 13-156)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 칸 조직 ${tag}` })
  const role = `E2E 칸 직무 ${tag}`
  await post(page, '/api/directory/job-roles', { name: role, cia: { c: 1, i: 1, a: 1 } })
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id
  const who = await person(page, tag, 1, { orgId: org.id, jobRoleId })

  // 최고 관리자 — `directory` 수정 권한이 있다(줄의 "휴직" 단추가 그 증거)
  await page.goto(`/ko/people?orgId=${org.id}`)
  const table = page.locator('table.people__table')
  const row = table.locator('tbody tr').filter({ hasText: who.name })
  await expect(row).toHaveCount(1)
  await expect(row.getByRole('button', { name: '휴직' })).toBeVisible()
  // 표 어디에도 고르기 칸이 없다
  await expect(table.locator('select')).toHaveCount(0)
  // 직무 칸은 글자 — 링크가 아니다
  await expect(row.getByText(role, { exact: true })).toBeVisible()
  await expect(row.getByRole('link', { name: role })).toHaveCount(0)
  // 조직 칸은 조직 화면으로 가는 링크
  const orgLink = row.getByRole('link', { name: `E2E 칸 조직 ${tag}` })
  await expect(orgLink).toHaveAttribute('href', `/ko/settings/org?org=${org.id}`)
  await orgLink.click()
  await expect(page).toHaveURL(new RegExp(`/ko/settings/org\\?org=${org.id}$`))

  expect(errors).toEqual([])
})
