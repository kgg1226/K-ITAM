import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-191 — 네트워크 구성도(screens "네트워크 구성도", 03-flows 27, 03-decisions 13-253, 기준 그림 network-map-1217).
 * ① 최고 관리자 — 빈 상태 → 새 판 셋(PNG · draw.io · PNG) → 현재 판은 가장 큰 번호, 판 목록은 최신이 위 → 사이드바 아홉 줄 →
 *    정기 점검 "구성도 현행화" 줄 끝 링크. 판 번호가 1 부터인지 보려고 **빈 테스트 DB 에서만 돈다**(`E2E_EMPTY_DB=1`).
 * ② 최고 관리자가 아닌 사용자 — 사이드바 줄 없음, 주소 404, 올리기 · 내려받기 api 404(공용 테스트 DB 에서도 돈다).
 * 출처 IP 는 문서용 예약 대역 203.0.113.80 ~ 88(다른 테스트와 겹치지 않음). 그림 · 이름은 지어낸 것, 메일은 example.com.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage })
}

async function view(page: Page, url: string, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

/** 지어낸 구성도 그림 — 상자와 선만 있는 PNG 를 브라우저로 그린다(실제 망 · 이름 없음) */
async function diagram(browser: Browser, extra: string): Promise<Buffer> {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 420 } })
  const p = await ctx.newPage()
  const box = (title: string, items: string[]) =>
    `<div class="b"><b>${title}</b>${items.map((i) => `<span>${i}</span>`).join('')}</div>`
  await p.setContent(`<style>
    body{margin:0;font:14px sans-serif;background:#fff;display:flex;align-items:center;justify-content:center;height:420px;gap:28px;color:#242424}
    .b{border:1.5px solid #6A6A6A;border-radius:8px;padding:10px 12px;display:grid;gap:6px;min-width:120px}
    .b span{border:1px solid #c9c9c9;border-radius:4px;padding:3px 8px;font-size:12px}
    .col{display:grid;gap:16px} .l{width:28px;border-top:1.5px solid #6A6A6A}
  </style>
  ${box('외부', ['인터넷'])}<i class="l"></i>${box('방화벽', ['FW-01'])}<i class="l"></i>
  <div class="col">${box('서버망', ['APP-01', 'DB-01', ...(extra ? [extra] : [])])}${box('사무실망', ['업무 PC 64대', '프린터 3대'])}</div>`)
  const png = await p.screenshot({ type: 'png' })
  await ctx.close()
  return png
}

const DRAWIO = '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="example.com"><diagram name="망 구성"/></mxfile>\n'

async function upload(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, note: string, capture?: string) {
  await page.getByRole('button', { name: '새 버전 업로드' }).click()
  const dlg = page.getByRole('dialog', { name: '새 버전 업로드' })
  await expect(dlg).toBeVisible()
  await dlg.getByLabel('파일 (PNG · PDF · .drawio)').setInputFiles(file)
  await dlg.getByLabel('변경된 점').fill(note)
  if (capture) await shot(page, capture, false)
  await dlg.getByRole('button', { name: '업로드' }).click()
  await expect(dlg).toBeHidden()
}

const listRows = (page: Page) => page.locator('.netmap__table tbody tr')

test('최고 관리자 — 빈 상태, 새 판 셋, 현재 판 · 버전 목록 순서, 사이드바 아홉 줄, 정기 점검 링크 (R-191)', async ({ page, browser }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')
  test.setTimeout(180_000)
  const errors = watchErrors(page)

  // 사이드바 — 자산 바로 아래 "네트워크 구성도"(자산 관리 머리 안), 아홉 줄
  await view(page, '/ko', 'light', 1280)
  const side = page.getByRole('navigation', { name: '주 메뉴' })
  await expect(side.getByRole('link')).toHaveText([
    '대시보드', '자산', '네트워크 구성도', '소프트웨어', '계정', '비용·계약', '조직', '분류', '기록',
  ])
  await side.getByRole('link', { name: '네트워크 구성도' }).click()
  await expect(page).toHaveURL(/\/ko\/network-map$/)
  await expect(side.locator('a[aria-current="page"]')).toHaveText('네트워크 구성도')

  // 빈 상태 — 한 줄과 [새 판 올리기], 설명 문장 없음(13-247)
  await expect(page.getByRole('heading', { level: 1, name: '네트워크 구성도' })).toBeVisible()
  await expect(page.locator('.page-head__text p')).toHaveCount(0)
  await expect(page.locator('.netmap .empty')).toHaveText('업로드한 구성도가 없습니다.')
  await shot(page, 'r191-empty-light-1280')

  // 변경된 점 없이 · 형식이 다른 파일은 받지 않는다
  await page.getByRole('button', { name: '새 버전 업로드' }).click()
  const dlg = page.getByRole('dialog', { name: '새 버전 업로드' })
  await dlg.getByLabel('파일 (PNG · PDF · .drawio)').setInputFiles({ name: '망.png', mimeType: 'image/png', buffer: await diagram(browser, '') })
  await dlg.getByRole('button', { name: '업로드' }).click()
  await expect(dlg.getByRole('alert')).toHaveText('변경된 점을 입력해야 합니다.')
  await dlg.getByLabel('파일 (PNG · PDF · .drawio)').setInputFiles({ name: '망.png', mimeType: 'image/png', buffer: Buffer.from('<html></html>') })
  await dlg.getByLabel('변경된 점').fill('형식 다름')
  await dlg.getByRole('button', { name: '업로드' }).click()
  await expect(dlg.getByRole('alert')).toHaveText('PNG · PDF · .drawio 파일만 받습니다.')
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(listRows(page)).toHaveCount(0)
  errors.length = 0 // 형식이 다른 파일은 서버가 400 으로 거절한다 — 위에서 본 기대한 응답이라 콘솔 오류에서 뺀다

  // 새 판 셋 — PNG · draw.io · PNG
  await upload(page, { name: '망 구성 2026.png', mimeType: 'image/png', buffer: await diagram(browser, '') }, '처음 올림')
  await upload(page, { name: '망 구성 2026.drawio', mimeType: 'application/xml', buffer: Buffer.from(DRAWIO) }, '사무실망 대역 분리')
  // 두 번째까지 — 현재 판은 draw.io 라 파일 이름과 [내려받기]
  await expect(page.locator('.netmap__meta p')).toHaveText(/^버전 2 · \d{4}\/\d{2}\/\d{2} · /)
  await expect(page.locator('.netmap__drawio')).toContainText('망 구성 2026.drawio')
  await upload(page, { name: '망 구성 2026-2.png', mimeType: 'image/png', buffer: await diagram(browser, 'DB-02') }, 'DB 서버 추가', 'r191-dialog-light-1280')

  // 현재 판 — 가장 큰 번호의 PNG 를 미리보기로, 판 목록은 최신이 위(고치기 · 지우기 없음)
  await expect(page.locator('.netmap__meta p')).toHaveText(/^버전 3 · \d{4}\/\d{2}\/\d{2} · /)
  const img = page.locator('.netmap__view img')
  await expect(img).toHaveAttribute('alt', '네트워크 구성도 버전 3')
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0)
  await expect(listRows(page).locator('.netmap__ver')).toHaveText(['버전 3', '버전 2', '버전 1'])
  await expect(listRows(page).locator('.netmap__note')).toHaveText(['DB 서버 추가', '사무실망 대역 분리', '처음 올림'])
  await expect(listRows(page).getByRole('button')).toHaveCount(0)

  // 미리보기는 형식을 머리에 적어 화면 안에서, 목록의 [내려받기]는 파일로
  const src = (await img.getAttribute('src'))!
  const pv = await page.request.get(src)
  expect([pv.status(), pv.headers()['content-type'], pv.headers()['content-disposition'], pv.headers()['x-content-type-options']])
    .toEqual([200, 'image/png', 'inline', 'nosniff'])
  const dl = await page.request.get(src.replace('?view=1', ''))
  expect(dl.headers()['content-disposition']).toMatch(/^attachment;/)
  const href = (await listRows(page).nth(1).getByRole('link', { name: '다운로드' }).getAttribute('href'))!
  const drawio = await page.request.get(`${href}?view=1`) // draw.io 는 미리보기를 청해도 내려받기
  expect([drawio.headers()['content-type'], drawio.headers()['content-disposition']]).toEqual(['application/octet-stream', expect.stringMatching(/^attachment;/)])
  expect(await drawio.text()).toBe(DRAWIO)

  // 세 모습 — 390px 에서 그림이 폭에 맞는다
  for (const [theme, width] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    await view(page, '/ko/network-map', theme, width)
    await expect.poll(() => page.locator('.netmap__view img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0)
    expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
    const fits = await page.locator('.netmap__view').evaluate((box) => {
      const im = box.querySelector('img')!
      return im.getBoundingClientRect().right <= box.getBoundingClientRect().right + 0.5
    })
    expect(fits, `${theme} ${width}px 그림이 칸 밖으로 나간다`).toBe(true)
    await shot(page, `r191-map-${theme}-${width}`)
  }

  // 사이드바 아홉 줄 한 장(1280, 화면 높이만)
  await view(page, '/ko/network-map', 'light', 1280)
  await shot(page, 'r191-sidebar-light-1280', false)

  // 정기 점검 — 연 1회 "구성도 현행화" 줄 끝 링크 → 이 화면. 새 버전 저장은 올해 줄만 자동 완료하고(13-385 · 리뷰 R-317), 빈 DB 에서는
  // 지난해 줄이 기한 지남으로 먼저 보여 완료로 바뀌지 않는다(03-flows 26 "기한 지남")
  await page.goto('/ko/settings/checks')
  const row = page.locator('tr.checks__row[data-task="NETWORK_MAP_REVIEW"]')
  await expect(row.locator('.checks__task')).toHaveText('구성도 현행화')
  await expect(row.locator('.checks__state')).not.toHaveText(/^완료/)
  await row.getByRole('link', { name: '네트워크 구성도 →' }).click()
  await expect(page).toHaveURL(/\/ko\/network-map$/)

  // 변경 이력 — 새 판 셋이 "생성" · 대상 종류 "네트워크 구성도" 로 남는다
  await page.goto('/ko/settings/changes?entity=network_map_version')
  await expect(page.locator('.changes__table tbody tr')).toHaveCount(3)
  expect(errors).toEqual([])
})

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 최고 관리자가 아닌 사용자 — 기본 역할(자산 담당자 권한 그룹)으로 로그인한다 */
async function login(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r191-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 구성도 담당 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const name = `E2E 구성도 ${tag}`
  // 자산 · 기록을 모두 다루는 사람도 최고 관리자가 아니면 못 본다
  const levels = { asset: 3, change_log: 1, login_log: 1, export: 2, cost: 3 }
  const group = await post(page, '/api/admin/groups', { id: null, name, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-191' })
  const ip = `203.0.113.${80 + randomInt(9)}`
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
    await page.request.post('/api/admin/groups', { data: { id: group.id, name, description: null, levels, memberIds: [], reason: 'e2e R-191 정리' } })
    await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-191 정리' } })
  }
  return { user, cleanup }
}

test('권한 — 최고 관리자가 아니면 사이드바 줄이 없고, 주소 · 올리기 · 내려받기 모두 404 (R-191)', async ({ page, browser }) => {
  test.setTimeout(150_000)
  // 내려받을 판 하나 — 최고 관리자(테스트 계정)가 api 로 올린다
  const form = { file: { name: '망 구성.drawio', mimeType: 'application/xml', buffer: Buffer.from(DRAWIO) }, note: 'e2e R-191 권한 테스트' }
  const made = await page.request.post('/api/network-map', { multipart: form })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }

  const other = await login(browser, page, uniqueTag(5))
  try {
    const u = other.user
    await u.goto('/ko')
    const side = u.getByRole('navigation', { name: '주 메뉴' })
    await expect(side.getByRole('link', { name: '자산', exact: true })).toBeVisible()
    await expect(side.getByRole('link', { name: '네트워크 구성도' })).toHaveCount(0)
    expect((await u.goto('/ko/network-map'))?.status()).toBe(404)
    expect((await u.goto('/ko/network-map/draw'))?.status()).toBe(404)
    expect((await u.request.get(`/api/network-map/${id}`)).status()).toBe(404)
    expect((await u.request.get(`/api/network-map/${id}?view=1`)).status()).toBe(404)
    expect((await u.request.post('/api/network-map', { multipart: form })).status()).toBe(404)
    // 정기 점검에도 "구성도 현행화" 줄이 없다(최고 관리자 업무)
    await u.goto('/ko/settings/checks')
    await expect(u.locator('tr.checks__row[data-task="NETWORK_MAP_REVIEW"]')).toHaveCount(0)
  } finally {
    await other.cleanup()
  }
})
