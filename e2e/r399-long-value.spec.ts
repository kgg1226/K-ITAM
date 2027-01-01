import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-399(rulebook 04-ui "폰 너비", 그림 docs/design/mockup/long-value-0101) — 값이 길거나 칸이 좁아도 링크가 잘리지 않고 화면이 옆으로 밀리지 않는다.
 * - 계약 목록: 90일 안에 갱신되는 자동 갱신 계약의 [갱신] 이 갱신일 칸의 글자 영역 안에 있다.
 * - CSV 가져오기 숫자 태그: 360 · 390px 에서 열어도 가로 넘침이 없고, Esc · 상자 밖 클릭 · 다른 태그 클릭으로 닫히며 Esc 뒤 포커스가 태그로 돌아간다.
 * - 입력 상한까지 긴 이름(띄어쓰기가 있는 값 · 없는 값)을 넣은 자료에서 계약 목록 · 계약 수정 · 월별 비용 · 소프트웨어 목록 · 자산 상세 · 자산 수정 ·
 *   임직원 추가 · CSV 가져오기(자산)가 밀리지 않는다. 실사 회차 이름(내보내기) · 근무지 도시(접속 위치) · 확인 필요 줄(소프트웨어 상세)은
 *   자료를 만들려면 실사 회차 · 위치 DB · 요청이 필요해 이 파일에서 보지 않는다.
 * 지어낸 이름만 쓴다.
 */
const ORIGIN = { origin: 'http://localhost:3000' }

/** 상한 길이의 이름 — 띄어쓴 한국어(spaced) · 붙여 쓴 영문 숫자(solid). 끝에 실행마다 다른 꼬리를 붙여 중복을 피한다 */
function longName(kind: 'spaced' | 'solid', len: number, tag: string): string {
  const body = kind === 'spaced'
    ? '예시 정보보호 본부 서울 본사 통합 관리 업무용 공동 사용 '.repeat(12)
    : 'ExampleWorkspaceProductivity2026'.repeat(12)
  return body.slice(0, len - tag.length - 1).trimEnd() + ' ' + tag
}

type Made = { contractIds: string[]; assetIds: string[] }
const made: Made = { contractIds: [], assetIds: [] }
let renewContract = ''

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  const post = async <T = { id: string; version: number },>(url: string, data: unknown): Promise<T> => {
    const res = await page.request.post(url, { headers: ORIGIN, data })
    const text = await res.text()
    expect([200, 201], `${url} ${res.status()} ${text.slice(0, 300)}`).toContain(res.status())
    return (text ? JSON.parse(text) : null) as T
  }
  const renewOn = kstDay({ days: 30 })
  const start = kstDay({ months: -11 })
  for (const kind of ['spaced', 'solid'] as const) {
    const tag = uniqueTag(5)
    // 소프트웨어 · 플랜 · 자동 갱신 계약(90일 안 갱신) — 계약 목록 카드 · 계약 수정 · 월별 비용 · 소프트웨어 목록 갱신 카드
    const sw = await post('/api/account/software', { name: longName(kind, 120, tag), vendor: longName(kind, 120, tag), type: 'SAAS', note: null })
    await post('/api/account/plans', { softwareId: sw.id, name: longName(kind, 60, tag), seatTotal: null, unitPrice: null, currency: null })
    const c = await post('/api/cost/contracts', {
      name: longName(kind, 120, tag), vendor: longName(kind, 120, tag), cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: start, endDate: renewOn, renewDate: renewOn, autoRenew: true, softwareIds: [sw.id],
    })
    made.contractIds.push(c.id)
    if (!renewContract) renewContract = c.id
    // 분류 · 속성 · 자산 — 자산 상세 · 자산 수정 · CSV 가져오기(자산)의 분류 선택 링크
    const cls = await post('/api/classification/classes', { parentId: null, name: longName(kind, 60, tag), code: await unusedClassCode(page, 'V') })
    const key = `lv_${tag.replace(/[^a-z0-9]/gi, '').toLowerCase()}`
    await post('/api/classification/attr-defs', { classId: cls.id, key, label: longName(kind, 60, tag), type: 'text', required: false, options: null })
    const a = await post('/api/lifecycle/assets', {
      name: longName(kind, 120, tag), classId: cls.id, serial: null, attrs: { [key]: longName(kind, 60, tag) }, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    made.assetIds.push(a.id)
    // 조직 · 직무 — 임직원 추가의 선택 칸
    await post('/api/directory/orgs', { parentId: null, name: longName(kind, 60, tag) })
    await post('/api/directory/job-roles', { name: longName(kind, 60, tag), cia: { c: 3, i: 3, a: 3 } })
  }
  await page.close()
})

test('1280px — 자동 갱신 계약의 [갱신] 이 갱신일 칸 안에 보인다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/contracts')
  const link = page.locator(`#row-${renewContract}-renew`)
  await expect(link).toBeVisible()
  const r = await link.evaluate((el) => {
    const td = el.closest('td')!
    const s = getComputedStyle(td)
    const right = td.getBoundingClientRect().right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth)
    return { link: el.getBoundingClientRect().right, right, clipped: td.scrollWidth > td.clientWidth }
  })
  expect(r.link).toBeLessThanOrEqual(r.right + 0.5)
  expect(r.clipped).toBe(false)
  expect(errors).toEqual([])
})

async function openEachTag(page: Page, kind: string, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`/ko/import?kind=${kind}`)
  const tags = page.locator('.import-guide__tags')
  const summaries = tags.locator('summary')
  const n = await summaries.count()
  expect(n, `${kind} 숫자 태그`).toBeGreaterThan(0)
  for (let i = 0; i < n; i++) {
    const s = summaries.nth(i)
    const box = tags.locator('details').nth(i).locator(':scope > ul')
    await s.click()
    await expect(box).toBeVisible()
    expect(await overflowsX(page), `${kind} ${width}px ${i + 1}번째 태그`).toBe(false)
    // 상자는 화면 안 — 좌우 16px 여백
    const b = (await box.boundingBox())!
    expect(b.x).toBeGreaterThanOrEqual(15.5)
    expect(b.x + b.width).toBeLessThanOrEqual(width - 15.5)
    // Esc 로 닫고 포커스는 그 태그로
    await page.keyboard.press('Escape')
    await expect(box).toBeHidden()
    await expect(s).toBeFocused()
    // 상자 밖 클릭으로도 닫힌다
    await s.click()
    await expect(box).toBeVisible()
    await page.locator('main h1').first().click()
    await expect(box).toBeHidden()
  }
  // 다른 태그를 누르면 앞 상자가 닫힌다(같은 줄에 둘 이상일 때)
  if (n > 1) {
    await summaries.nth(0).click()
    await summaries.nth(1).click()
    await expect(tags.locator('details').nth(0).locator(':scope > ul')).toBeHidden()
    await expect(tags.locator('details').nth(1).locator(':scope > ul')).toBeVisible()
  }
}

for (const width of [360, 390]) {
  test(`${width}px — CSV 가져오기 숫자 태그를 열어도 화면이 밀리지 않고 Esc · 밖 클릭으로 닫힌다`, async ({ page }) => {
    test.setTimeout(90_000)
    const errors = watchErrors(page)
    for (const kind of ['asset', 'people', 'training']) await openEachTag(page, kind, width)
    expect(errors).toEqual([])
  })
}

test('상한까지 긴 이름 — 화면이 옆으로 밀리지 않는다(1280 · 390px)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const pages: [string, number[]][] = [
    ['/ko/contracts', [1280, 390]],
    ...made.contractIds.map((id) => [`/ko/contracts/${id}/edit`, [1280, 390]] as [string, number[]]),
    ['/ko/costs', [390]],
    ['/ko/software', [1280, 390]],
    ...made.assetIds.flatMap((id) => [[`/ko/assets/${id}`, [1280, 390]], [`/ko/assets/${id}/edit`, [1280, 390]]] as [string, number[]][]),
    ['/ko/people?new=1', [1280, 390]],
    ['/ko/import?kind=asset', [1280, 390]],
  ]
  const bad: string[] = []
  for (const [path, widths] of pages) {
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 900 })
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      // 스트리밍으로 늦게 붙는 구획까지 그린 뒤의 모양을 본다. 넘치면 어느 요소인지 남긴다(CI 에서 원인을 바로 읽게)
      const wide = await page.evaluate(() => {
        const W = document.documentElement.clientWidth
        if (document.documentElement.scrollWidth <= W) return null
        return [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > W + 0.5 })
          .slice(-3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(el.getBoundingClientRect().right)}px`).join(', ')
      })
      if (wide) bad.push(`${w}px ${path} — ${wide}`)
    }
  }
  expect(bad).toEqual([])
  expect(errors).toEqual([])
})
