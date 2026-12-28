import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-153 — 자산 상세 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/AssetDetailInfo.png`).
 * - 테스트 계정(최고 관리자) — 예시 자산 하나(분류 · 모델 · 시리얼 · OS · 무상 수리 390일 뒤 · 내용연수 4년 뒤 · 사용자 할당)를 만들어
 *   요약 카드 넷 · 라이프사이클 시간축(R-190 — 예전 끝나는 날 타임라인과 세 칸) · 기본 정보 · 가로 변경 이력을 본다. 밝은 · 어두운 × 1280 · 390px 에서 가로 넘침 없음.
 * - 값이 적을 때 — 날짜가 없는 새 자산은 타임라인을 빼고 세 칸만, 무상 수리 카드는 "—", 이력은 한 건.
 * - 권한 그룹 없는 사용자 — 같은 자산을 보되 수정 · 관리 책임자 지정 버튼이 없다(07-permissions).
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 둔다(r152 와 같은 길). 출처 IP 는 문서용 예약 대역
 * 203.0.113.150 ~ 199(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com 이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

/** 예시 자산 — 노트북 분류, 사용자 할당, 무상 수리 390일 뒤 · 내용연수 4년 뒤 */
async function seed(page: Page, tag: string) {
  const nb = await post<{ id: string }>(page, '/api/classification/classes', { parentId: null, name: `E2E 노트북 ${tag}`, code: await unusedClassCode(page, 'N') })
  const person = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r153-${tag}@example.com`, name: `한지우 ${tag}`, orgId: null, jobRoleId: null })
  const a = await post<{ id: string }>(page, '/api/lifecycle/assets', {
    ...blank, name: `개발용 노트북 14인치 ${tag}`, classId: nb.id, serial: `SN-QA-${tag}`, model: 'Model X1',
    osProduct: 'windows', osRelease: '11-24h2', warrantyUntil: kstDay({ days: 390 }), eolUntil: kstDay({ months: 48 }),
  })
  await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'ASSIGN', holderId: person.id })
  return { id: a.id, person: `한지우 ${tag}` }
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r153-user-${tag}@example.com`
  const { id } = await post<{ id: string }>(page, '/api/directory/people', { email, name: `E2E 상세 보기 ${tag}`, orgId: null, jobRoleId: null })
  const { tempPassword } = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: id })
  expect(tempPassword).toBeTruthy()
  const ip = `203.0.113.${150 + randomInt(50)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user }
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('자산 상세 — 요약 카드 넷 · 라이프사이클 · 가로 변경 이력, 밝은 · 어두운 × 1280 · 390px (R-153)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const { id, person } = await seed(page, tag)
  const url = `/ko/assets/${id}`

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  const kpis = page.getByRole('region', { name: '자산 요약' })
  await expect(kpis.locator('.asset-kpi')).toHaveCount(4)
  await expect(region(page, '사용자').getByRole('link', { name: person })).toBeVisible()
  // 관리 책임자가 없으면 "없음"(주황) + 지정 버튼(최고 관리자)
  const mgr = region(page, '관리 책임자')
  await expect(mgr.locator('.mgr-head__big')).toHaveText('없음')
  await expect(mgr.locator('.mgr-head__big .is-warn')).toHaveCount(1)
  await expect(mgr.getByRole('button', { name: '관리 책임자 지정' })).toBeVisible()
  // 보안 등급 — 큰 글자와 막대, 막대는 같은 값을 글자로도
  const grade = region(page, '보안 등급')
  await expect(grade.locator('.asset-kpi__big')).toHaveText(/^[123]등급$/)
  const g = Number((await grade.locator('.asset-kpi__big').textContent())!.slice(0, 1))
  await expect(grade.getByRole('img')).toHaveAttribute('aria-label', `보안 등급 ${g}등급, 3단계 가운데 1등급이 가장 높음`)
  // 게이지 8px(13-251) — 채움 = (4 − 등급) ÷ 3
  const fill = await grade.locator('.asset-kpi__grade > span').evaluate((el) => (el as HTMLElement).style.width)
  expect(Number.parseFloat(fill)).toBeCloseTo(((4 - g) / 3) * 100, 1)
  // 무상 수리 만료 — 날짜와 남은 날
  const warranty = region(page, '무상 수리(보증) 만료')
  await expect(warranty.locator('.asset-kpi__big')).toHaveText(kstDay({ days: 390 }).replaceAll('-', '/'))
  await expect(warranty.locator('.dday [aria-hidden="true"]')).toHaveText('390일 전')

  // 라이프사이클(13-252 · 리뷰 R-190 — 예전 "끝나는 날" 타임라인과 세 칸) — 오늘 선, 무상 수리 · 내용연수 ◆, 해마다 눈금
  const ends = region(page, '라이프사이클')
  const y = Number(kstDay().slice(0, 4))
  await expect(ends.locator('.asset-life__today')).toHaveCount(1)
  await expect(ends.locator('.asset-life__mark-name').filter({ hasText: /^(무상 수리 만료|내용연수 만료)$/ })).toHaveText(['무상 수리 만료', '내용연수 만료'])
  await expect(ends.locator('.asset-life__tick span').first()).toHaveText(String(y + 1))
  await expect(ends.locator('.asset-life__tick span').last()).toHaveText(String(y + 4))
  // 기본 정보 — 분류 · 모델명 · 시리얼 · OS
  const basic = region(page, '기본 정보')
  await expect(basic.locator('dt')).toHaveText(['분류', '모델명', '시리얼', 'OS'])
  await expect(basic).toContainText(`SN-QA-${tag}`)
  // 변경 이력 — 가로로 두 칸(할당 · 생성), 최근 순
  const history = region(page, '변경 이력')
  await expect(history.locator('.asset-history li')).toHaveCount(2)
  const [h0, h1] = await Promise.all([0, 1].map(async (i) => (await history.locator('.asset-history li').nth(i).boundingBox())!))
  expect(Math.abs(h0!.y - h1!.y)).toBeLessThan(2)
  expect(h1!.x).toBeGreaterThan(h0!.x)
  await shot(page, 'r153-detail-light-1280')

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (!(theme === 'light' && width === 1280)) await shot(page, `r153-detail-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('값이 적을 때 — 날짜가 없으면 ◆ 없는 라이프사이클 띠, 무상 수리 카드는 "—"(R-153)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const a = await post<{ id: string }>(page, '/api/lifecycle/assets', { ...blank, name: `E2E 빈 상세 ${tag}`, classId: null })
  for (const [theme, width] of [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`/ko/assets/${a.id}`)
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    // 라이프사이클 — 끝나는 날이 없으면 ◆ 가 없고 띠(재고)와 오늘 선만, 머리는 등록일과 "… 없음"(13-252 · 리뷰 R-190)
    const ends = region(page, '라이프사이클')
    await expect(ends.locator('.asset-life__diamond')).toHaveCount(0)
    await expect(ends.locator('.asset-life__span')).toHaveCount(1)
    await expect(ends.locator('.asset-life__meta')).toContainText('등록 ')
    await expect(ends.locator('.asset-life__missing').first()).toHaveText('없음') // 13-263 ② · 리뷰 R-205
    await expect(region(page, '무상 수리(보증) 만료').locator('.asset-kpi__big')).toHaveText('—')
    await expect(region(page, '사용자').locator('.asset-kpi__big')).toHaveText('—')
    await expect(region(page, '변경 이력').locator('.asset-history li')).toHaveCount(1)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r153-detail-sparse-${theme}-${width}`)
  }
  expect(errors).toEqual([])
})

test('권한 그룹 없는 사용자 — 같은 카드, 수정 · 관리 책임자 지정 버튼은 없다(R-153)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  const { id } = await seed(page, tag)
  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    await user.goto(`/ko/assets/${id}`)
    await expect(user.locator('.page-head h1')).toBeVisible()
    await expect(region(user, '라이프사이클')).toBeVisible()
    await expect(region(user, '보안 등급')).toBeVisible()
    await expect(user.getByRole('button', { name: '관리 책임자 지정' })).toHaveCount(0)
    await expect(user.getByRole('link', { name: '수정', exact: true })).toHaveCount(0)
    // 관리 책임자 카드는 공개 범위로 볼 수 있을 때만 — 있으면 "없음" 만
    if (await region(user, '관리 책임자').count()) await expect(region(user, '관리 책임자').locator('.mgr-head__big')).toHaveText('없음')
  } finally {
    await ctx.close()
  }
})
