import { expect, test, type Page } from '@playwright/test'

/**
 * 알림함 뒤로 가기 · 목록 필터의 사람 고르기 칸(리뷰 R-91 가 · 나, 03-decisions 13-176 ⑤). 목록.txt 문장(다)은 단위 시험
 * (`modules/evidence/rules.test.ts`)이 본다.
 * - 가 — 알림을 눌러 옮긴 뒤 뒤로 가면 그 줄이 읽음이고, 안 읽음 건수(탭 · 머리 · 종 버튼)가 하나 줄어 있다.
 * - 나 — 계정 관리 "사용자" · 자산 목록 "사용자"(사람 고르기는 이 둘뿐이다)의 줄이 "이름 (조직 · 직책)", 필터 줄 고르기 칸은 최대 240px,
 *   계정 관리에서 사람으로 거른 0건 → "필터 해제" 뒤 고르기 칸이 빈다.
 * 사람 · 조직은 이메일 · 이름으로 찾아 다시 쓴다 — 돌릴 때마다 쌓이지 않게. 이메일은 example.com, 이름은 지어낸 것이다(13-150).
 */

async function ok<T>(page: Page, method: 'post' | 'get', url: string, data?: unknown): Promise<T> {
  const res = method === 'post' ? await page.request.post(url, { data }) : await page.request.get(url)
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

/** 이름이 같은 임직원 둘 — 조직 · 직책만 다르다(QA 순회 2026-12-04 둘째 #12 의 "한지우" 둘과 같은 꼴) */
const TWINS = [
  { email: 'r91-twin-1@example.com', org: 'E2E R-91 개발팀', title: '선임' },
  { email: 'r91-twin-2@example.com', org: 'E2E R-91 운영팀', title: '책임' },
] as const
const TWIN_NAME = 'E2E 한지우'

async function r91Twins(page: Page): Promise<string[]> {
  const orgs = await ok<{ id: string; name: string }[]>(page, 'get', '/api/directory/orgs')
  const people = await ok<{ id: string; email: string }[]>(page, 'get', '/api/directory/people')
  const ids: string[] = []
  for (const t of TWINS) {
    const orgId = orgs.find((o) => o.name === t.org)?.id
      ?? (await ok<{ id: string }>(page, 'post', '/api/directory/orgs', { parentId: null, name: t.org })).id
    const id = people.find((p) => p.email === t.email)?.id
      ?? (await ok<{ id: string }>(page, 'post', '/api/directory/people', { email: t.email, name: TWIN_NAME, orgId, jobRoleId: null, title: t.title })).id
    ids.push(id)
  }
  return ids
}

/** 안 읽음 건수 셋 — 탭 "안 읽음 n", 머리 "안 읽음 n", 종 버튼 "알림, 안 읽음 n건" */
async function unreadCounts(page: Page) {
  const tab = page.getByRole('navigation', { name: '알림 묶음' }).getByRole('link', { name: /^안 읽음/ }).locator('.tabs__mark')
  const head = page.locator('.page-head .count')
  const bell = page.locator('.top__icon')
  return {
    tab: Number(await tab.textContent()),
    head: Number((await head.textContent())!.replace(/\D/g, '')),
    bell: Number(((await bell.getAttribute('aria-label')) ?? '').replace(/\D/g, '') || 0),
  }
}

test('가 — 알림을 눌러 옮긴 뒤 뒤로 가면 그 줄이 읽음이고, 안 읽음 건수(탭 · 머리 · 종 버튼)가 하나 줄어 있다 (R-91 가)', async ({ page }) => {
  const tag = String(Date.now()).slice(-7)
  const name = `E2E R-91 알림 ${tag}`
  const assetId = (await ok<{ id: string }>(page, 'post', '/api/lifecycle/assets', { name, classId: null, ...blank })).id
  expect((await page.request.post('/api/loss/report', { data: { assetId, reason: `E2E R-91 신고 ${tag}` } })).status()).toBe(204)

  // QA 와 같은 길 — 처음 탭(안 읽음)에서 누른다
  await page.goto('/ko/notifications')
  const row = page.locator('.inbox__item').filter({ hasText: name })
  await expect(row).toHaveClass(/inbox__item--unread/)
  const before = await unreadCounts(page)
  expect(before.tab).toBe(before.head)
  expect(before.bell).toBe(before.head)
  // 아래 안내의 "Slack으로도" — 조사는 붙여 쓴다(R-91 라)
  await expect(page.locator('.inbox__foot')).toContainText('빨간 점은 Slack으로도 알리는 알림입니다. Slack에는 ')

  await row.getByRole('link').click()
  await page.waitForURL(/\/ko\/incidents$/)
  await page.goBack()
  await page.waitForURL(/\/ko\/notifications$/)

  // 안 읽음 탭이라 다시 읽으면 그 줄은 빠진다 — 읽음으로 남든 빠지든 "안 읽음" 으로 그려진 줄은 없다
  await expect(page.locator('.inbox__item--unread').filter({ hasText: name })).toHaveCount(0)
  await expect.poll(() => unreadCounts(page)).toEqual({ tab: before.tab - 1, head: before.head - 1, bell: before.bell - 1 })

  // 전체 탭에서는 읽은 줄로 남는다 — 서버에도 읽음이 들어갔다
  await page.goto('/ko/notifications?tab=all')
  await expect(page.locator('.inbox__item').filter({ hasText: name }).locator('.inbox__read')).toHaveText('읽음')
})

test('나 — 계정 관리 "사용자" 고르기 칸의 줄은 "이름 (조직 · 직책)" 이고 칸은 240px 을 넘지 않으며, "필터 해제" 뒤 빈다 (R-91 나)', async ({ page }) => {
  const [first, second] = await r91Twins(page)

  // 계정이 없는 사람으로 거르면 0건 — "필터 해제" 가 나온다
  await page.goto(`/ko/accounts?personId=${first}&view=all`)
  const pick = page.locator('#personId')
  await expect(pick).toHaveValue(first!)
  await expect(pick.locator(`option[value="${first}"]`)).toHaveText(`${TWIN_NAME} (E2E R-91 개발팀 · 선임)`)
  await expect(pick.locator(`option[value="${second}"]`)).toHaveText(`${TWIN_NAME} (E2E R-91 운영팀 · 책임)`)

  // 칸 폭 — 긴 이름 하나가 칸을 줄 끝까지 늘렸다(818px). 시험 DB 를 더럽히지 않게 긴 줄은 화면에서만 붙여 잰다
  await pick.evaluate((el) => {
    const o = document.createElement('option')
    o.textContent = '가'.repeat(60) + ' (아주 긴 조직 이름 · 아주 긴 직책)'
    el.appendChild(o)
  })
  expect((await pick.boundingBox())!.width).toBeLessThanOrEqual(240)

  await page.getByRole('link', { name: '필터 해제' }).click()
  await page.waitForURL((u) => !u.searchParams.has('personId'))
  // 거르기 줄을 새로 그려 고르기 칸이 "전체" 로 돌아온다 — 예전에는 그 사람을 든 채 남았다
  await expect(page.locator('#personId')).toHaveValue('')
})

test('나 — 자산 목록 "사용자" 체크 펼침 목록의 줄도 "이름 (조직 · 직책)" (R-91 나)', async ({ page }) => {
  await r91Twins(page)
  await page.goto('/ko/assets')
  const menu = page.getByRole('group', { name: '사용자' })
  await menu.locator('summary').click()
  const items = menu.locator('.check-menu__item').filter({ hasText: TWIN_NAME })
  await expect(items).toHaveCount(2)
  expect((await items.allTextContents()).map((x) => x.trim()).sort())
    .toEqual([`${TWIN_NAME} (E2E R-91 개발팀 · 선임)`, `${TWIN_NAME} (E2E R-91 운영팀 · 책임)`])
})
