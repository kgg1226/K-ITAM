import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, shownDay, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-192 — 구매 정보 가져오기(03-flows 14-2, 03-decisions 13-254, 기준 그림 purchase-import-1216).
 * - 비용·계약 더 보기(⋯) → "구매 정보 가져오기" → 예시 파일 다운로드(이 테스트의 빈 자산이 자산번호 · 이름으로 들어 있다) → 고쳐 올리기 →
 *   미리보기(변경 · 그대로 · 계약 연동 · 오류 네 가지) → 적용 → 결과 줄(같은 항목 · 순서) → 자산 상세 구매 정보.
 *   이 테스트가 만든 자산만 파일에 넣으므로 공용 테스트 DB 에서도 건수가 같다. 캡처는 빈 DB 로 찍는다(예시 파일 대수가 이 테스트 몫만 보이게).
 * - 권한 그룹 없는 사용자 — 화면 · api · 예시 파일 모두 404, ⋯ 에 없다.
 * 출처 IP 는 문서용 예약 대역 203.0.113.90 ~ 92(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function send<T = { id: string }>(page: Page, method: 'post' | 'put', url: string, data: unknown): Promise<T> {
  const res = await page.request[method](url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

/** 엑셀이 저장하는 꼴 — BOM · CRLF */
const csv = (rows: string[][]) => '\u{FEFF}' + [['자산번호', '이름', '구매가', '취득일'], ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'

const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function newAsset(page: Page, name: string): Promise<{ id: string; assetNo: string }> {
  const { id } = await send(page, 'post', '/api/lifecycle/assets', { ...blank, name })
  const a = await (await page.request.get(`/api/lifecycle/assets/${id}`)).json() as { assetNo: string }
  return { id, assetNo: a.assetNo }
}

test('관리자 — ⋯ 에서 열어 예시 파일을 고쳐 올리고, 네 가지 판정을 본 뒤 적용하면 자산 상세 구매 정보가 바뀐다 (R-192)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const names = ['업무 노트북', '디자인 모니터', '회의실 노트북', '개발 서버', '예비 노트북'].map((n) => `E2E ${n} ${tag}`)
  const [nb, mon, room, srv, spare] = await Promise.all(names.map((n) => newAsset(page, n)))
  // 계약 연동 — 일회성 구매 계약이 회의실 노트북을 덮는다
  await send(page, 'post', '/api/cost/contracts', {
    name: `E2E 노트북 구매 ${tag}`, vendor: null, cycle: 'ONETIME', amount: '1800000', currency: 'KRW',
    startDate: '2026-02-03', endDate: '2029-02-02', renewDate: null, autoRenew: false, assetIds: [room!.id],
  })
  // 그대로 — 예비 노트북에는 이미 같은 값이 있다
  const spareNow = await (await page.request.get(`/api/lifecycle/assets/${spare!.id}`)).json() as { version: number }
  await send(page, 'put', `/api/cost/assets/${spare!.id}/purchase`, { version: spareNow.version, purchasePrice: '950000', purchasedAt: '2025-08-01' })

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/costs')
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('menuitem', { name: '구매 정보 가져오기' }).or(page.getByRole('link', { name: '구매 정보 가져오기' })).first().click()
  await page.waitForURL(/\/ko\/import\?kind=purchase$/)
  await expect(page.getByRole('heading', { level: 1, name: 'CSV 가져오기' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '가져올 종류' }).locator('[aria-current="page"]')).toHaveText('구매 정보')
  const steps = page.getByRole('list', { name: '진행 단계' })
  await expect(steps.locator('[aria-current="step"]')).toContainText('예시 파일 다운로드')

  // 예시 파일 — 구매가 · 취득일이 둘 다 빈 자산의 자산번호 · 이름. 계약 연동 · 값 있는 자산은 없다
  const t = await page.request.get('/api/cost/purchase-import/template')
  expect(t.status()).toBe(200)
  expect(t.headers()['content-disposition']).toContain(encodeURIComponent('구매 정보 가져오기 예시_'))
  const lines = (await t.text()).replace(/^\u{FEFF}/u, '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('"자산번호","이름","구매가","취득일"')
  for (const a of [nb, mon, srv]) expect(lines.some((l) => l.startsWith(`"${a!.assetNo}",`))).toBe(true)
  for (const a of [room, spare]) expect(lines.some((l) => l.startsWith(`"${a!.assetNo}",`))).toBe(false)
  await shot(page, 'r192-start-light-1280')

  const future = kstDay({ days: 3 })
  const rows = [
    [nb!.assetNo, names[0]!, '1,450,000', '2026-03-02'], //     2행 변경
    [mon!.assetNo, names[1]!, '320000', ''], //                 3행 변경(취득일 빈칸은 그대로)
    [room!.assetNo, names[2]!, '900000', '2026-02-03'], //       4행 계약 연동
    [spare!.assetNo, names[4]!, '950,000', '2025-08-01'], //     5행 그대로
    [`없는-${tag}`, '', '1000', ''], //                          6행 오류 — 자산번호 없음
    [srv!.assetNo, names[3]!, '12만', future], //                7행 오류 — 금액 · 오늘 뒤
  ]
  await page.setInputFiles('#purchase-import-file', { name: `purchase-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(rows)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  const preview = page.getByRole('region', { name: '미리보기' })
  await expect(preview).toBeVisible()
  await expect(steps.locator('[aria-current="step"]')).toHaveText('3미리보기')
  await expect(page.getByRole('heading', { name: '미리보기' })).toBeFocused()
  const counts = preview.locator('.purchase-import__counts')
  await expect(counts).toHaveText(/변경\s*2\s*그대로\s*1\s*계약 연결\s*1\s*오류\s*2/)
  // 오류만 붉은색 — 계약 연동은 무채색
  await expect(counts.locator('.is-error')).toHaveText(/오류\s*2/)
  const red = await counts.locator('.is-error').evaluate((e) => getComputedStyle(e).color)
  const grey = await counts.locator('span').nth(2).evaluate((e) => getComputedStyle(e).color)
  expect(red).not.toBe(grey)
  const errs = preview.locator('.purchase-import__errors li')
  await expect(errs).toHaveCount(2)
  await expect(errs.nth(0)).toContainText('6행')
  await expect(errs.nth(0)).toContainText(`자산번호를 찾을 수 없습니다: "없는-${tag}"`)
  await expect(errs.nth(1)).toContainText('7행')
  await expect(errs.nth(1)).toContainText('구매가는 0 이상의 원 단위 정수로 입력하십시오.')
  await expect(errs.nth(1)).toContainText('취득일 — 미래 날짜 불가')
  const apply = preview.getByRole('button', { name: '오류 2행을 빼고 2대 적용' })
  await expect(apply).toBeEnabled()

  for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate((th) => { document.documentElement.dataset.theme = th }, theme)
    if (theme === 'dark') await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    await shot(page, `r192-preview-${theme}-${width}`)
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await page.setViewportSize({ width: 1280, height: 1000 })

  await apply.click()
  const done = page.getByRole('region', { name: '적용' })
  await expect(done.locator('.purchase-import__counts')).toHaveText(/변경\s*2\s*그대로\s*1\s*계약 연결\s*1\s*오류\s*2/)
  await expect(steps.locator('[aria-current="step"]')).toContainText('적용')
  await shot(page, 'r192-done-light-1280')

  // 같은 파일을 다시 올리면 바뀐 두 줄도 그대로 — 적용할 줄이 없다
  await page.setInputFiles('#purchase-import-file', { name: `purchase-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv(rows)) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(preview.locator('.purchase-import__counts')).toHaveText(/변경\s*0\s*그대로\s*3\s*계약 연결\s*1\s*오류\s*2/)
  await expect(preview.getByRole('button', { name: '적용', exact: true })).toBeDisabled()

  // 자산 상세 구매 정보 — 개별 입력 칸에 가져온 값
  await page.goto(`/ko/assets/${nb!.id}`)
  const box = page.getByRole('region', { name: '구매 정보' })
  await expect(box.locator('.purchase__value')).toHaveText('2026/03/02 · ₩1,450,000')
  await box.getByRole('button', { name: '구매 정보 수정' }).click()
  await expect(box.getByLabel('구매가(원)')).toHaveValue('1450000')
  await expect(box.getByRole('textbox', { name: '취득일' })).toHaveValue(shownDay('2026-03-02'))
  await shot(page, 'r192-asset-after-light-1280')
  await page.goto(`/ko/assets/${room!.id}`)
  await expect(page.getByRole('region', { name: '구매 정보' }).locator('.tag')).toHaveText('계약 연결')

  await page.setViewportSize({ width: 390, height: 1000 })
  await page.goto('/ko/costs/purchase-import')
  expect(await overflowsX(page), '390px 가져오기 첫 화면 가로 넘침').toBe(false)
  expect(errors).toEqual([])
})

async function loginPlain(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r192-user-${tag}@example.com`
  const person = await send(page, 'post', '/api/directory/people', { email, name: `E2E 구매 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await send<{ userId: string; tempPassword: string | null }>(page, 'post', '/api/admin/accounts', { personId: person.id })
  const ip = `203.0.113.${90 + randomInt(3)}`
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
  return { user, close: () => ctx.close() }
}

test('권한 — cost 수정이 없으면 화면 · api · 예시 파일 모두 404 (R-192)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const { user, close } = await loginPlain(browser, page, uniqueTag(5))
  try {
    expect((await user.goto('/ko/costs/purchase-import'))?.status()).toBe(404)
    expect((await user.request.get('/api/cost/purchase-import/template')).status()).toBe(404)
    const res = await user.request.post('/api/cost/purchase-import', {
      multipart: { file: { name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv([['NB-1', '', '1', '']])) } },
    })
    expect(res.status()).toBe(404)
  } finally {
    await close()
  }
})
