import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-255 — 주요 직무자 필터 · 연 1회 재검토(03-flows 6 · 26, 13-301).
 * - 임직원 목록 "보안 등급" 선택 칸(1등급 = 주요 직무자) · 직무 값 뒤 "· n등급"(회색)
 * - 정기 점검 연 1회 "주요 직무자 재검토" 줄 — 링크는 임직원 목록(퇴사 제외 + 1등급), 완료 창에 명단 다운로드 링크
 * - 명단 CSV(/api/directory/key-roles) — 이메일 없음
 * 기능 "주요 직무자" 는 저장 api 로 켜고 끝에서 다시 끈다. 이 테스트가 만든 직무 · 사람만 본다(목록은 직무 필터를 함께 건다).
 * 메일은 example.com, 이름은 지어낸 값.
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'key-roles', on, reason: '테스트 — 주요 직무자' } })
  expect(r.status()).toBe(200)
}

async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('관리자 — 보안 등급 필터 · 정기 점검 줄 · 명단 다운로드 (R-255)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)

  // 기능이 꺼져 있으면 칸도 줄도 api 도 없다
  await feature(page, false)
  await page.goto('/ko/people')
  await expect(page.locator('#grade')).toHaveCount(0)
  expect((await page.request.get('/api/directory/key-roles')).status()).toBe(404)

  await feature(page, true)
  const role = `서버 운영 ${tag}`
  expect((await page.request.post('/api/directory/job-roles', { data: { name: role, cia: { c: 3, i: 3, a: 1 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id
  const names = ['김하늘', '이서준', '박지우'].map((n) => `${n} ${tag}`)
  for (const [i, name] of names.entries()) {
    const res = await page.request.post('/api/directory/people', {
      data: { email: `e2e-r255-${tag.toLowerCase()}-${i}@example.com`, name, orgId: null, jobRoleId, title: i === 0 ? '선임' : null },
    })
    expect([200, 201]).toContain(res.status())
  }

  const url = `/ko/people?status=CURRENT&grade=1&jobRoleId=${jobRoleId}`
  await view(page, url, 'light', 1280)
  await expect(page.locator('#grade')).toHaveValue('1')
  await expect(page.locator('#grade option')).toHaveText(['전체', '주요 직무자(1등급)', '2등급', '3등급'])
  await expect(page.locator('tbody tr')).toHaveCount(3)
  const grade = page.locator('tbody tr').first().locator('.people__grade')
  await expect(grade).toHaveText('1등급')
  await expect(page.locator('tbody tr').first().locator('td', { has: page.locator('.people__grade') })).toHaveAttribute('title', `${role} · 1등급`)
  await shot(page, 'r255-people-light-1280')
  await view(page, url, 'dark', 1280)
  await shot(page, 'r255-people-dark-1280')
  await view(page, url, 'light', 390)
  expect(await overflowsX(page), '목록 390px 가로 넘침').toBe(false)
  await shot(page, 'r255-people-light-390')
  // 2등급으로 거르면 이 직무 사람은 없다
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/people?grade=2&jobRoleId=${jobRoleId}`)
  await expect(page.locator('tbody tr')).toHaveCount(0)

  // 정기 점검 — 연 1회 구획의 줄, 링크는 퇴사 제외 + 1등급
  await view(page, '/ko/settings/checks', 'light', 1280)
  const row = page.locator('.checks__row[data-task="KEY_ROLE_REVIEW"]')
  await expect(row.locator('.checks__task')).toHaveText('주요 직무자 재검토')
  await expect(row.getByRole('link', { name: '임직원 목록 →' })).toHaveAttribute('href', '/ko/people?status=CURRENT&grade=1')
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dialog = page.getByRole('dialog')
  const file = dialog.getByRole('link', { name: '주요 직무자 명단 다운로드' })
  await expect(file).toHaveAttribute('href', '/api/directory/key-roles')
  await shot(page, 'r255-check-dialog-light-1280')
  await page.keyboard.press('Escape')

  // 명단 — 이 테스트의 세 사람이 있고 이메일은 없다
  const res = await page.request.get('/api/directory/key-roles')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toContain('text/csv')
  expect(decodeURIComponent(res.headers()['content-disposition'] ?? '')).toContain('주요 직무자 명단_')
  const body = await res.text()
  for (const n of names) expect(body).toContain(n)
  expect(body).toContain(`"${names[0]}","","선임","${role}","1등급","재직"`)
  expect(body).not.toContain('@example.com')
  expect(errors).toEqual([])
})
