import { expect, test, type Page } from '@playwright/test'
import { watchErrors, uniqueTag } from './helpers'

/**
 * 알림함 뒤로 가기 · 목록 필터 줄의 사람 고르기 칸(리뷰 R-91 · 03-decisions 13-176 ⑤).
 * - 가 — 알림을 눌러 옮긴 뒤 브라우저 뒤로 가기로 알림함에 돌아오면, 그 줄은 읽음이고 안 읽음 건수(머리 · 탭 · 종 버튼)가 줄어 있다.
 * - 나 — 계정 관리의 사용자 고르기 칸 줄은 "이름 (조직 · 직책)", 칸은 최대 240px · 말줄임. 사람으로 거른 0건에서 "필터 해제" 를
 *   누르면 그 칸이 빈다. 자산 목록의 사용자 체크 펼침도 같은 줄 · 같은 폭.
 * 사람 · 조직은 고정 이메일 · 이름으로 찾아 다시 쓴다 — 돌릴 때마다 쌓이지 않게(리뷰 R-102 와 같은 까닭). 실제 개인정보를 쓰지 않는다.
 */

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

const ORG = 'E2E R-91 조직'
const SHORT = { name: 'E2E R-91 한결', email: 'e2e-r91-short@example.com', title: '선임' }
// 고르기 칸 하나를 혼자 넓히던 긴 이름(QA 순회 2026-12-04(둘째) #12) — 끊을 곳이 있어도 고르기 칸은 줄을 바꾸지 않는다
const LONG = { name: 'E2E R-91 이름이 아주 아주 길어서 선택 칸을 혼자 넓히던 점검 대상', email: 'e2e-r91-long@example.com', title: '수석 연구원' }

type Org = { id: string; name: string; children: Org[] }
const flat = (nodes: Org[]): Org[] => nodes.flatMap((n) => [n, ...flat(n.children ?? [])])

/** 고정 조직 하나와 그 조직의 두 사람 — 없으면 만든다 */
async function r91People(page: Page): Promise<{ short: string; long: string }> {
  const orgs = flat((await (await page.request.get('/api/directory/orgs')).json()) as Org[])
  const orgId = orgs.find((o) => o.name === ORG)?.id ?? (await post(page, '/api/directory/orgs', { parentId: null, name: ORG })).id
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const one = async (p: typeof SHORT) =>
    people.find((x) => x.email === p.email)?.id ??
    (await post(page, '/api/directory/people', { name: p.name, email: p.email, orgId, jobRoleId: null, title: p.title })).id
  return { short: await one(SHORT), long: await one(LONG) }
}

/** 알림함 머리의 안 읽음 수 · "안 읽음" 탭의 수 · 종 버튼의 수 */
async function unreadCounts(page: Page): Promise<number[]> {
  const head = await page.locator('.page-head .count').textContent()
  const tab = await page.getByRole('navigation', { name: '알림 묶음' }).getByRole('link', { name: /^안 읽음/ }).locator('.tabs__mark').textContent()
  const bell = await page.locator('.top__icon').getAttribute('aria-label')
  // 안 읽은 것이 없으면 종 버튼 이름에 수가 없다("알림") — 0 으로 읽는다
  return [head, tab, bell].map((t) => Number(/(\d+)/.exec(t ?? '')?.[1] ?? 0))
}

test('가 — 알림을 눌러 옮긴 뒤 뒤로 가면 그 줄이 읽음이고 안 읽음 건수가 줄어 있다 (R-91 가)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const name = `E2E R-91 알림 ${tag}`
  // 분실 신고 — 받는 계정을 정하지 않았으면 시스템 운영자(테스트 계정)가 받는다(notifications.spec 과 같은 길)
  const assetId = (await post(page, '/api/lifecycle/assets', { name, classId: null, ...blank })).id
  await post(page, '/api/loss/report', { assetId, reason: `E2E R-91 신고 ${tag}` })

  await page.goto('/ko/notifications')
  const item = page.locator('.inbox__item').filter({ hasText: name })
  await expect(item).toHaveClass(/inbox__item--unread/)
  const before = await unreadCounts(page)
  expect(before.every((n) => n >= 1)).toBe(true)

  await item.getByRole('link').click()
  await page.waitForURL(/\/ko\/incidents$/)
  await page.goBack()
  await page.waitForURL(/\/ko\/notifications$/)

  // 처음 탭(안 읽음)에서 돌아왔다 — 다시 읽으면 그 줄은 이 탭에서 빠진다. 다시 읽기 전에도 읽음으로 그린다
  await expect(page.locator('.inbox__item--unread').filter({ hasText: name })).toHaveCount(0)
  await expect(page.locator('.inbox__item').filter({ hasText: name })).toHaveCount(0)
  await expect.poll(() => unreadCounts(page)).toEqual(before.map((n) => n - 1))

  // 되돌린다 — 분실 판정(찾음)으로 알림의 일을 끝낸다
  const asset = (await (await page.request.get(`/api/lifecycle/assets/${assetId}`)).json()) as { version: number }
  await post(page, '/api/loss/judge', { assetId, action: 'DISMISS', reason: `E2E R-91 찾음 ${tag}`, version: asset.version })
  expect(errors).toEqual([])
})

test('나 — 계정 관리 사용자 칸은 검색형(이름 · 조직) · 최대 240px, 필터 해제 뒤 빈다 (R-91 나 · R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const { short, long } = await r91People(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/accounts?view=all')

  // 검색형 사람 선택(13-362) — 후보 줄은 이름 + 조직, 칸은 240px 를 넘지 않는다
  const pick = page.locator('#personId')
  expect((await pick.boundingBox())!.width).toBeLessThanOrEqual(240)
  await pick.click()
  await page.locator('input.pick__search').fill('E2E R-91')
  await expect(page.locator(`[role="option"][data-id="${short}"]`)).toContainText(SHORT.name)
  await expect(page.locator(`[role="option"][data-id="${short}"] .pick__sub`)).toHaveText(ORG)

  // 계정이 없는 사람으로 거르면 0건 — "필터 해제" 를 누르면 칸이 빈다(자산 목록 R-89 와 같은 길)
  await page.locator(`[role="option"][data-id="${short}"]`).click()
  await page.waitForURL((u) => u.searchParams.get('personId') === short)
  const reset = page.getByRole('link', { name: '필터 해제' })
  await expect(reset).toBeVisible()
  await expect(page.locator('#personId')).toHaveText(SHORT.name)
  await reset.click()
  await page.waitForURL((u) => u.pathname === '/ko/accounts' && !u.searchParams.has('personId'))
  await expect(page.locator('#personId')).toHaveText('전체')

  // 긴 이름을 고르면 칸은 그대로 240px 안
  await page.goto(`/ko/accounts?view=all&personId=${long}`)
  await expect(page.locator('#personId')).toHaveText(LONG.name)
  expect((await page.locator('#personId').boundingBox())!.width).toBeLessThanOrEqual(240)
  expect(errors).toEqual([])
})

test('나 — 자산 목록의 사용자 칸(검색형)도 고른 긴 이름은 240px 안에서 말줄임 (R-91 나 · R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const { long } = await r91People(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets?holderId=${long}`)
  const menu = page.getByRole('group', { name: '사용자', exact: true })
  const btn = menu.locator('.check-menu__btn')
  await expect(btn).toHaveText(LONG.name)
  expect((await btn.boundingBox())!.width).toBeLessThanOrEqual(240)
  // 글이 칸보다 길어 말줄임된다 — 전체 글은 이름표(aria-label) · title 에 남는다
  const text = btn.locator('.check-menu__text')
  expect(await text.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await expect(btn).toHaveAttribute('title', LONG.name)
  // 펼치면 고른 사람이 칩으로 남는다(13-362 ②)
  await btn.click()
  await expect(menu.locator('.pick__chip').filter({ hasText: LONG.name })).toHaveCount(1)
  expect(errors).toEqual([])
})
