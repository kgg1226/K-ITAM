import { expect, test, type Page } from '@playwright/test'
import { softwareNamed, watchErrors, uniqueTag } from './helpers'

/**
 * 리뷰 R-85 — 계약 상세 머리(03-decisions 13-174 ③ · ④, screens "계약 상세의 머리").
 *
 * - 가: "보관" 은 확인 칸을 연다 — "취소" 면 보관되지 않고, 칸의 "보관" 이면 보관된다. 보관 해제는 확인 없이 한 번에.
 *   칸이 열리면 초점은 칸의 첫 단추, 닫히면 연 단추로.
 * - 나: 확인 칸은 머리 아래 본문 폭으로 열린다 — 1280 · 390px 에서 "해지 처리" 를 누르기 전과 뒤의 제목 너비 · "수정" 단추 x 가 같다.
 * - 다: 해지한 계약은 사실 구획에 "해지 yyyy/mm/dd", 갱신일 칸은 "—". 월 환산 칸의 메모는 yyyy/mm/dd 로 보인다. 계약 목록 갱신일 칸도 "—".
 * - 라: 삭제 칸만 초기 초점이 "취소"(13-175, 리뷰 122) — "취소" 면 닫히고 초점은 머리 "삭제", 계약은 그대로.
 *
 * 이 테스트가 만든 계약은 끝에 지운다(결제가 없어 지워진다). 이름은 지어낸 것이다(03-decisions 13-150).
 */
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}

async function makeContract(page: Page, name: string): Promise<string> {
  // 대상 소프트웨어는 하나를 이름으로 찾아 다시 쓴다 — 계약마다 새로 만들면 쌓인다(리뷰 R-104)
  const sw = await softwareNamed(page, 'E2E 계약 머리 대상 고정')
  const c = await post(page, '/api/cost/contracts', {
    name, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })
  return c.id
}

async function archivedAt(page: Page, id: string): Promise<string | null> {
  const res = await page.request.get(`/api/cost/contracts/${id}`)
  expect(res.status()).toBe(200)
  return ((await res.json()) as { archivedAt: string | null }).archivedAt
}

async function drop(page: Page, id: string) {
  expect((await page.request.delete(`/api/cost/contracts/${id}`)).status()).toBeLessThan(300)
}

test('가 — 보관은 확인 칸을 열고, 취소면 그대로 · 보관이면 보관 · 보관 해제는 한 번에', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const id = await makeContract(page, `E2E 보관 확인 ${tag}`)

  await page.goto(`/ko/contracts/${id}`)
  const tools = page.locator('.contract__tools')
  const confirm = page.locator('.contract__confirm')

  // 연다 — 문장 · 초점은 칸의 첫 단추("보관")
  await tools.getByRole('button', { name: '보관', exact: true }).click()
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('보관하면 갱신 목록 · 만료 알림에서 빠집니다. 비용은 그대로 계산합니다.')
  await expect(confirm.getByRole('button', { name: '보관', exact: true })).toBeFocused()

  // 취소 — 칸이 닫히고 초점은 연 단추로, 보관되지 않았다
  await confirm.getByRole('button', { name: '취소' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(tools.getByRole('button', { name: '보관', exact: true })).toBeFocused()
  expect(await archivedAt(page, id)).toBeNull()

  // 다시 열어 보관 — 제목에 "보관" 꼬리표, 머리 단추는 "보관 해제"(초점은 그 단추)
  await tools.getByRole('button', { name: '보관', exact: true }).click()
  await confirm.getByRole('button', { name: '보관', exact: true }).click()
  await expect(page.locator('.page-head h1 .tag', { hasText: '보관' })).toBeVisible()
  await expect(tools.getByRole('button', { name: '보관 해제' })).toBeFocused()
  expect(await archivedAt(page, id)).not.toBeNull()

  // 보관 해제는 확인 없이
  await tools.getByRole('button', { name: '보관 해제' }).click()
  await expect(tools.getByRole('button', { name: '보관', exact: true })).toBeVisible()
  await expect(confirm).toHaveCount(0)
  await expect(page.locator('.page-head h1 .tag', { hasText: '보관' })).toHaveCount(0)
  expect(await archivedAt(page, id)).toBeNull()

  await drop(page, id)
  expect(errors).toEqual([])
})

for (const width of [1280, 390]) {
  test(`나 — 확인 칸은 머리 아래 본문 폭, 열어도 제목 너비 · "수정" 자리가 그대로(${width}px)`, async ({ page }) => {
    const tag = uniqueTag(6)
    const id = await makeContract(page, `E2E 머리 자리 ${width} ${tag}`)
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/contracts/${id}`)

    const h1 = page.locator('.page-head h1')
    const edit = page.locator('.contract__tools').getByRole('link', { name: '수정' })
    // 화면 기준이 아니라 문서 기준 자리 — 칸의 첫 단추가 초점을 받으며 390px 에서 화면이 내려갈 수 있다(해지 막대로 칸이 높아짐, 리뷰 R-305)
    const at = async () => {
      const y = await page.evaluate(() => window.scrollY)
      const [a, b] = [(await h1.boundingBox())!, (await edit.boundingBox())!]
      return { h1: a, edit: { ...b, y: b.y + y } }
    }
    const before = await at()

    await page.locator('.contract__tools').getByRole('button', { name: '해지 처리' }).click()
    const confirm = page.locator('.contract__confirm')
    await expect(confirm).toBeVisible()

    const after = await at()
    expect(after.h1.width).toBe(before.h1.width)
    expect(after.edit.x).toBe(before.edit.x)
    expect(after.edit.y).toBe(before.edit.y)

    // 머리 아래에, 머리와 같은 폭으로
    const head = (await page.locator('.page-head').boundingBox())!
    const box = (await confirm.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(head.y + head.height)
    expect(Math.abs(box.width - head.width)).toBeLessThan(1)

    // 칸의 첫 단추가 초점을 받는다(날짜 칸의 달력 단추가 아니라 "해지 처리")
    await expect(confirm.getByRole('button', { name: '해지 처리' })).toBeFocused()

    await confirm.getByRole('button', { name: '취소' }).click()
    await expect(page.locator('.contract__tools').getByRole('button', { name: '해지 처리' })).toBeFocused()
    await page.setViewportSize({ width: 1280, height: 900 })
    await drop(page, id)
  })
}

test('다 — 해지한 계약은 "해지 yyyy/mm/dd" · 갱신일 "—" · 메모의 날짜도 yyyy/mm/dd, 목록 갱신일 칸 "—"', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const name = `E2E 해지 머리 ${tag}`
  const id = await makeContract(page, name)

  await page.goto(`/ko/contracts/${id}`)
  // 해지하기 전에는 갱신일이 보인다
  const renewCell = page.locator('.contract__facts > div', { has: page.locator('dt', { hasText: /^갱신일$/ }) }).locator('dd')
  await expect(renewCell).toContainText('2026/12/31')

  // 화면에서 해지 — 연 단추가 사라지므로 초점은 결과 문장으로
  await page.locator('.contract__tools').getByRole('button', { name: '해지 처리' }).click()
  await page.fill('#termOn', '2026/06/30')
  await page.locator('.contract__confirm').getByRole('button', { name: '해지 처리' }).click()
  const done = page.locator('.contract__ask .field-done')
  await expect(done).toHaveText('6개월이 0 으로 변경되었습니다.')
  await expect(done).toBeFocused()
  await expect(page.locator('.contract__tools').getByRole('button', { name: '해지 처리' })).toHaveCount(0)

  // 사실 구획 — 기간 옆 "해지 2026/06/30", 갱신일 · 남은 날은 "—"
  const period = page.locator('.contract__facts > div', { has: page.locator('dt', { hasText: /^기간$/ }) }).locator('dd')
  await expect(period.locator('.tag--warn')).toHaveText('해지 2026/06/30')
  await expect(renewCell).toHaveText('—')

  // 월 환산 칸의 메모 — 보일 때만 yyyy/mm/dd(저장값은 ISO 그대로)
  const notes = page.locator('.accruals__note')
  await expect(notes).toHaveCount(6)
  await expect(notes.first()).toHaveText('중도 해지 (2026/06/30)')
  await expect(page.locator('.accruals')).not.toContainText('2026-06-30')

  // 계약 목록 갱신일 칸도 "—"
  await page.goto(`/ko/contracts?q=${encodeURIComponent(name)}`)
  const row = page.locator('tbody tr', { hasText: name })
  await expect(row).toHaveCount(1)
  await expect(row.locator('td.nowrap').nth(1)).toHaveText('—')

  await drop(page, id)
  expect(errors).toEqual([])
})

test('라 — 삭제 칸은 머리 아래에 열리고 초점이 "취소", 취소면 닫히고 초점은 머리 "삭제" · 계약은 그대로', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const id = await makeContract(page, `E2E 삭제 초점 ${tag}`)

  await page.goto(`/ko/contracts/${id}`)
  const tools = page.locator('.contract__tools')
  const confirm = page.locator('.contract__confirm')

  // 결제가 없는 계약이라 머리에 "삭제" 가 있다 — 누르면 칸이 머리 아래에, 초점은 칸의 "취소"(삭제가 아니라)
  await tools.getByRole('button', { name: '삭제' }).click()
  await expect(confirm).toBeVisible()
  const head = (await page.locator('.page-head').boundingBox())!
  expect((await confirm.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height)
  await expect(confirm.getByRole('button', { name: '취소' })).toBeFocused()
  await expect(confirm.getByRole('button', { name: '취소' })).toHaveAttribute('aria-describedby', 'deleteHelp')

  // 취소 — 칸이 닫히고 초점은 머리 "삭제", 계약은 그대로
  await confirm.getByRole('button', { name: '취소' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(tools.getByRole('button', { name: '삭제' })).toBeFocused()
  expect((await page.request.get(`/api/cost/contracts/${id}`)).status()).toBe(200)

  await drop(page, id)
  expect(errors).toEqual([])
})
