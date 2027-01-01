import { randomBytes } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-65 ③ — 배치 · 모양(QA 순회 2026-12-03 #4 · #5 · #7 · #8 · #9).
 *
 * - 라: 1280px 에서 자산 목록의 모든 열이 래퍼 안에 가로 스크롤 없이 보인다. 390px 는 스크롤 래퍼 그대로(R-63 다와 같은 규칙).
 * - 마: 말줄임하는 칸은 `title` 로 전체 글을 준다. 임직원 목록 메일은 1280px 에서 잘리지 않고, 퇴사의 "파기 예정일" 은 상태 아래 둘째 줄.
 * - 사: 일곱 화면(자산 · 자산 상세 · 임직원 목록 · 임직원 상세 · 소프트웨어 · 소프트웨어 상세 · 계정)의 첫 요소 자리가 같다.
 *   임직원 상세 "정보 수정" 은 주 단추.
 * - 아: 자산 상세 구매 정보 "저장" 은 주 단추.
 * - 자: 소프트웨어 상세 머리 이름 상자는 이름 앞 두 글자(목록과 같은 함수).
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

test.use({ viewport: { width: 1280, height: 800 } })

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

/** 상자 하나가 다른 상자 안에 드는가(가로) — 반올림 오차 1px 을 둔다 */
async function insideX(inner: Locator, outer: Locator) {
  const a = (await inner.boundingBox())!
  const b = (await outer.boundingBox())!
  expect(a.x).toBeGreaterThanOrEqual(b.x - 1)
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 1)
}

/** 칸의 글이 잘리지 않았는가 — 넘친 폭이 없다 */
const notClipped = (cell: Locator) => cell.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)

test('라 · 마 — 자산 목록: 1280px 은 마지막 열까지 래퍼 안, 390px 은 스크롤 래퍼, 말줄임 칸은 title (R-65)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const who = await post<{ id: string; name: string }>(page, '/api/directory/people', {
    email: `e2e-r65l-${tag}@example.com`, name: `E2E 배치 사용자 ${tag} 아주 긴 이름`, orgId: null, jobRoleId: null,
  })
  const name = `E2E 배치 ${tag} 말줄임이 걸릴 만큼 아주 긴 자산 이름`
  const made = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name, classId: null, warrantyUntil: '2999-01-01' } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  expect((await page.request.post(`/api/lifecycle/assets/${id}/action`, { data: { action: 'ASSIGN', holderId: who.id } })).status()).toBe(204)

  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 배치 ${tag}`)}`)
  const wrap = page.locator('.assets__scroll')
  const table = wrap.locator('table.assets__table')
  // 마지막 열 머리("무상 수리 만료")가 래퍼 안 — 가로 스크롤이 없다
  await expect(table.locator('thead th').last()).toHaveText('무상 수리 만료')
  await insideX(table.locator('thead th').last(), wrap)
  expect(await wrap.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)

  // 말줄임 칸은 전체 글을 title 로 — 이름 · 사용자
  const row = table.locator('tbody tr').filter({ hasText: `E2E 배치 ${tag}` })
  await expect(row).toHaveCount(1)
  await expect(row.locator('td', { hasText: `E2E 배치 ${tag}` }).first()).toHaveAttribute('title', name)
  await expect(row.locator('td', { hasText: who.name })).toHaveAttribute('title', who.name)

  // 390px 는 스크롤 래퍼 그대로 — 표가 래퍼보다 넓고 래퍼 안에서 민다
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(() => wrap.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  expect(errors).toEqual([])
})

test('마 — 임직원 목록: 메일은 1280px 에서 잘리지 않고, 파기 예정일은 상태 아래 둘째 줄, 말줄임 칸은 title (R-65)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 배치 조직 ${tag} 이름이 긴 본부` })
  // 흔한 길이의 주소(한 줄) 하나와 아주 긴 주소(줄바꿈) 하나
  const short = await post<{ id: string; name: string; email: string; version: number }>(page, '/api/directory/people', {
    email: `hong.${tag}@example.com`, name: `E2E 배치 ${tag}-1`, orgId: org.id, jobRoleId: null, title: '선임 연구원 겸 파트 리더',
  })
  const long = await post<{ id: string; name: string; email: string; version: number }>(page, '/api/directory/people', {
    email: `e2e-r65-layout-${tag}-a-very-long-local-part@example.com`, name: `E2E 배치 ${tag}-2`, orgId: org.id, jobRoleId: null,
  })
  expect((await page.request.patch(`/api/directory/people/${long.id}`, {
    data: { version: long.version, status: 'LEFT', retainUntil: '2999-01-01' },
  })).status()).toBe(204)

  await page.goto(`/ko/people?orgId=${org.id}`)
  const table = page.locator('table.people__table')
  const rowShort = table.locator('tbody tr').filter({ hasText: short.name })
  const rowLong = table.locator('tbody tr').filter({ hasText: long.name })

  // 메일은 말줄임하지 않는다 — 흔한 길이는 한 줄, 긴 주소는 줄을 바꿔 다 보인다. 메일은 이름 칸 둘째 줄(R-379)
  const mailShort = rowShort.locator('td .people__mail')
  await expect(mailShort).toHaveText(short.email)
  expect(await notClipped(mailShort)).toBe(true)
  const lines = await mailShort.evaluate((td) => {
    const r = document.createRange()
    r.selectNodeContents(td)
    return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size
  })
  expect(lines).toBe(1)
  expect(await notClipped(rowLong.locator('td .people__mail'))).toBe(true)
  expect(await notClipped(rowLong.locator('td').first())).toBe(true)

  // 말줄임 칸은 title — 이름 · 조직 · 직책
  await expect(rowShort.locator('td').first()).toHaveAttribute('title', short.name)
  await expect(rowShort.locator('td', { hasText: `E2E 배치 조직 ${tag}` })).toHaveAttribute('title', `E2E 배치 조직 ${tag} 이름이 긴 본부`)
  await expect(rowShort.locator('td', { hasText: '선임 연구원' })).toHaveAttribute('title', '선임 연구원 겸 파트 리더')

  // 퇴사 — 파기 예정일 꼬리표는 상태 글 아래 둘째 줄, 칸 안에 다 보인다. 상태 칸 title 은 둘을 함께
  const status = rowLong.locator('td.people__status')
  await expect(status).toHaveAttribute('title', '퇴사 · 파기 예정일 2999/01/01')
  const retain = status.locator('.tag')
  await expect(retain).toHaveText('파기 예정일 2999/01/01')
  await insideX(retain, status)
  expect(await notClipped(retain)).toBe(true)
  const below = await status.evaluate((td) => {
    const text = document.createRange()
    text.selectNodeContents(td.firstChild!)
    return td.querySelector('.tag')!.getBoundingClientRect().top >= text.getBoundingClientRect().bottom - 1
  })
  expect(below).toBe(true)

  expect(errors).toEqual([])
})

test('사 · 아 · 자 · 마 — 일곱 화면의 첫 요소 자리가 같고, 주 동작은 주 단추, 이름 상자는 두 글자, 로그인 아이디는 title (R-65)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const who = await post(page, '/api/directory/people', {
    email: `e2e-r65s-${tag}@example.com`, name: `E2E 틀 ${tag}`, orgId: null, jobRoleId: null,
  })
  const made = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `E2E 틀 ${tag}`, classId: null } })
  expect(made.status()).toBe(201)
  const { id: assetId } = (await made.json()) as { id: string }
  const sw = await post(page, '/api/account/software', { name: `예시 배치 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const loginId = `e2e-r65s-${tag}-a-login-id-long-enough-to-be-clipped@example.com`
  await post(page, '/api/account/accounts', {
    softwareId: sw.id, planId: null, personId: who.id, isAdmin: false, consumesSeat: false, isShared: false,
    sharedAccountResponsibleId: null, loginId,
  })

  // ── 사: 일곱 화면의 첫 요소(탭 줄 · 뒤로 링크 · 머리) 자리가 같다 — 바깥 틀은 main 의 여백 하나 ──
  const screens = [
    '/ko/assets', `/ko/assets/${assetId}`, '/ko/people', `/ko/people/${who.id}`,
    '/ko/software', `/ko/software/${sw.id}`, '/ko/accounts',
  ]
  const spots: { path: string; x: number; y: number }[] = []
  for (const path of screens) {
    await page.goto(path)
    const box = (await page.locator('main > :first-child > :first-child').boundingBox())!
    spots.push({ path, x: Math.round(box.x), y: Math.round(box.y) })
  }
  expect(spots).toEqual(spots.map((s) => ({ path: s.path, x: spots[0]!.x, y: spots[0]!.y })))

  // 임직원 상세 머리의 주 동작 "정보 수정" 은 주 단추(04-ui "주 버튼 1개")
  await page.goto(`/ko/people/${who.id}`)
  await expect(page.getByRole('link', { name: '정보 수정' })).toHaveClass(/\bbtn--primary\b/)

  // ── 아: 자산 상세 구매 정보 "저장" 은 주 단추 ──
  await page.goto(`/ko/assets/${assetId}`)
  // 입력 칸은 값 줄 끝의 "입력" · "수정" 으로 연다(13-407 ② · 리뷰 R-360)
  await page.getByRole('region', { name: '구매 정보' }).getByRole('button', { name: /^구매 정보 (입력|수정)$/ }).click()
  const purchase = page.locator('form.purchase__form')
  await expect(purchase.getByRole('button', { name: '저장' })).toHaveClass(/\bbtn\b.*\bbtn--primary\b/)

  // ── 자 · 마: 소프트웨어 상세 — 이름 상자는 두 글자, 계정 표의 로그인 아이디 칸은 title ──
  await page.goto(`/ko/software/${sw.id}`)
  await expect(page.locator('.software-detail__mark')).toHaveText('예시')
  const login = page.locator('table.accounts td.accounts__login', { hasText: `e2e-r65s-${tag}` })
  await expect(login).toHaveAttribute('title', loginId)
  await expect(page.locator('table.accounts td.accounts__who', { hasText: `E2E 틀 ${tag}` })).toHaveAttribute('title', new RegExp(`^E2E 틀 ${tag}`))

  expect(errors).toEqual([])
})
