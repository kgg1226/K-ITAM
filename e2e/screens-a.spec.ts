import { randomInt } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { ADMIN, ensurePeople, uniqueTag, unusedClassCode } from './helpers'

/**
 * 묶음 A(04-usage-feedback) — 직접 써 보고 나온 화면 문제를 **화면 길로** 고정한다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */

test('소프트웨어 상세의 계정 탭 — 플랜 요약 표 · 플랜 칩, 해제, 여러 명 해제(18 · 19 · 20)와 할당 묶음의 검색·전체 선택(15)', async ({ page }) => {
  await ensurePeople(page, 3)
  const tag = uniqueTag(6)
  const sw = `E2E 계정 표 ${tag}`

  await page.goto('/ko/software?view=table')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  await page.fill('#sw-name', sw)
  await page.click('.inline-form button:has-text("저장")')
  await page.locator('.software__table tbody tr').filter({ hasText: sw }).locator('.software__open').click()
  // 이름은 할당 영역을 여닫는 버튼 — 상세는 영역 머리의 "상세 보기 →"(13-251, 리뷰 R-189)
  await page.locator('#assign-panel .software__panel-detail').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()

  // 개요 탭은 없다 — 예전 주소 `?tab=overview` 는 계정 탭으로 연다(03-decisions 13-54)
  await page.goto(`${detail}?tab=overview`)
  await expect(page.locator('.tabs a')).toHaveText([/^계정/, /^계약/, '변경 이력'])
  await expect(page.locator('.tabs a[aria-current="page"]')).toHaveText(/^계정/)
  // 플랜 추가는 계정 탭의 단추 줄 — 오른쪽 영역에 칸이 열리고, 만들면 닫히며 요약 표에 줄이 생긴다(13-64)
  const summary = page.locator('.plan-summary tbody tr')
  for (const plan of ['플랜 가', '플랜 나']) {
    await page.getByRole('link', { name: '플랜 추가' }).click()
    await expect(page).toHaveURL(/do=plan/)
    await page.fill('#plan-name', plan)
    await page.click('.plan-form button:has-text("플랜 추가")')
    await expect(page).not.toHaveURL(/do=plan/)
    await expect(summary.filter({ hasText: plan })).toHaveCount(1)
  }

  // ── 할당 묶음: 검색형 여러 사람 칸(13-367 ⑤) — "전체 선택" 은 검색어가 있을 때만, 검색 결과만 더한다 ──
  await page.goto(detail)
  await page.getByRole('link', { name: '계정 할당' }).click()
  // "계정 할당" 은 주소를 바꾸는 링크다 — 오른쪽 영역이 열린 뒤에 본다
  await expect(page).toHaveURL(/do=assign/)
  const field = page.locator('.assign fieldset .pick--many')
  const search = field.locator('input.pick__search')
  const count = page.locator('.assign__count')
  // 검색어 없이는 재직자 전원을 넣지 못한다
  await search.click()
  await expect(page.getByRole('button', { name: '전체 선택' })).toBeDisabled()
  // 검색 결과만 더한다 — 이름 중간 글자로도 찾으므로("점검 대상 1" → 10 · 11 …) 수는 화면의 후보 수로 본다
  const opts = field.getByRole('listbox').getByRole('option')
  await search.fill('점검 대상 1')
  await expect(opts.first()).toBeVisible()
  const k = await opts.count()
  await page.getByRole('button', { name: `검색 결과 ${k}명 추가` }).click()
  await expect(count).toHaveText(`${k}명 선택`)
  // 검색을 바꿔도 고른 사람은 그대로이고, 더 고르면 더해진다
  await search.fill('점검 대상 2')
  await expect(opts.first()).toBeVisible()
  // 이미 고른 사람(예: "점검 대상 12")은 다시 세지 않는다 — 버튼 글의 수만 더해진다
  const more = page.getByRole('button', { name: /^검색 결과 \d+명 추가$/ })
  const m = Number((await more.textContent())!.match(/\d+/)![0])
  await more.click()
  await expect(count).toHaveText(`${k + m}명 선택`)
  await page.getByRole('button', { name: '전체 해제' }).click()
  await expect(count).toHaveText('0명 선택')
  // 맞는 사람이 없으면 그렇다고 말한다
  await search.fill('없는 이름 xyz')
  await expect(field.locator('.pick__empty')).toBeVisible()

  // 가 에 둘, 나 에 하나
  await search.fill('점검 대상')
  await field.getByRole('listbox').getByRole('option').nth(0).click()
  await field.getByRole('listbox').getByRole('option').nth(1).click()
  await search.press('Escape')
  await expect(count).toHaveText('2명 선택')
  await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: '플랜 가' })
  await page.click('.assign button:has-text("계정 할당")')
  await expect(page.locator('.assign .field-done')).toContainText('2명')
  await page.goto(detail)
  await page.getByRole('link', { name: '계정 할당' }).click()
  {
    const f = page.locator('.assign fieldset .pick--many')
    await f.locator('input.pick__search').fill('점검 대상')
    await f.getByRole('listbox').getByRole('option').nth(2).click()
    await f.locator('input.pick__search').press('Escape')
  }
  await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: '플랜 나' })
  await page.click('.assign button:has-text("계정 할당")')
  await expect(page.locator('.assign .field-done')).toContainText('1명')

  // ── 플랜 요약 표와 칩 — 플랜마다 한 줄, 칩은 전체 · 플랜별 건수(13-64). 계정 표는 목록 하나이고 플랜이 열이다(13-36) ──
  await page.goto(detail)
  await expect(summary.locator('th[scope=row] a')).toHaveText(['플랜 가', '플랜 나'])
  const chips = page.getByRole('list', { name: '플랜 필터' }).getByRole('link')
  await expect(chips).toHaveText([/^전체\s*3$/, /^플랜 가\s*2$/, /^플랜 나\s*1$/])
  await expect(chips.first()).toHaveAttribute('aria-current', 'true')
  // 소프트웨어 열이 없다 — 이 화면이 그 소프트웨어다
  await expect(page.locator('.accounts thead')).not.toContainText('소프트웨어')
  await expect(page.locator('.accounts thead th')).toHaveText(['선택', '사용자', '직무', '로그인 아이디', '플랜', '시트', '할당일', '작업'])
  const bodyRows = page.locator('.accounts tbody tr')
  await expect(bodyRows).toHaveCount(3)

  // 요약 표의 플랜 이름을 누르면 그 플랜 칩이 켜지고 목록이 걸러진다 — 주소에 남는다
  await summary.filter({ hasText: '플랜 나' }).getByRole('link', { name: '플랜 나' }).click()
  await expect(page).toHaveURL(/plan=[0-9a-f-]{36}/)
  await expect(chips.nth(2)).toHaveAttribute('aria-current', 'true')
  await expect(summary.filter({ hasText: '플랜 나' })).toHaveClass(/is-on/)
  await expect(bodyRows).toHaveCount(1)
  await expect(bodyRows.first().locator('td').nth(4)).toHaveText('플랜 나')
  // 검색 — 이름으로 좁히면 칩과 함께 걸린다(플랜 나 에는 "점검 대상 1" 이 없을 수 있다 — 전체에서 찾는다)
  await chips.first().click()
  await expect(page).not.toHaveURL(/plan=/)
  // 검색 단추는 없다 — 필터 줄의 검색 칸에서 Enter 로 거른다(S-1, 리뷰 R-65 타)
  const accountSearch = page.getByRole('form', { name: '이름 · 로그인 아이디 검색' }).getByRole('searchbox')
  await accountSearch.fill('없는 이름 xyz')
  await accountSearch.press('Enter')
  await expect(page).toHaveURL(/q=/)
  await expect(page.locator('.software-detail__accounts')).toContainText('조건에 맞는 계정이 없습니다.')
  // 칩의 건수는 검색과 관계없이 전체다
  await expect(chips.first()).toHaveText(/^전체\s*3$/)
  await page.goto(detail)

  // ── 행마다 해제 ──
  await expect(bodyRows).toHaveCount(3)
  await bodyRows.filter({ hasText: '플랜 나' }).getByRole('button', { name: '해제' }).click()
  await expect(bodyRows).toHaveCount(2)
  // 계정이 없는 플랜도 요약 표에 줄이 남는다 — 플랜별 갱신일이 사라지지 않게(13-34 → 13-64)
  await expect(summary.locator('th[scope=row] a')).toHaveText(['플랜 가', '플랜 나'])
  await expect(chips).toHaveText([/^전체\s*2$/, /^플랜 가\s*2$/, /^플랜 나\s*0$/])

  // ── 여러 명 해제 — 계정 관리와 같은 방식 ──
  for (let i = 0; i < 2; i++) await bodyRows.nth(i).locator('input[type=checkbox]').first().check()
  await page.getByRole('region', { name: '선택한 항목 일괄 처리' }).getByRole('button', { name: '선택한 2개 해제' }).click()
  await expect(page.locator('.field-done')).toContainText('2건')
  await expect(bodyRows).toHaveCount(0)
})

// 2026-12-01 리뷰 R-50(03-decisions 13-73) — 네 칸 13줄을 여덟 줄로 줄여 머리가 "자산 관리" 하나가 되었다. 기댓값을 그에 맞췄다
test('사이드바 — 아홉 줄(머리는 자산 관리 하나)과 지금 위치(U-1 · R-50 · R-191)', async ({ page }) => {
  const here = page.locator('aside nav a[aria-current="page"]')
  const crumb = page.locator('.top__crumb')

  await page.goto('/ko/software?view=table')
  // 제품 이름 K-ITAM(03-decisions 13-132 · 리뷰 R-56) — 왼쪽 위 이름과 탭 제목
  await expect(page.locator('.side__brand strong')).toHaveText('K-ITAM')
  // 로고 칸 글자는 K(13-142) — 예전 "자산" 은 "자산관리 시스템" 의 줄임이었다
  await expect(page.locator('.side__logo')).toHaveText('K')
  // 탭 제목은 "화면 이름 · K-ITAM"(13-404 · 리뷰 R-357)
  await expect(page).toHaveTitle('소프트웨어 · K-ITAM')
  // 대시보드는 머리 없이 맨 위, 자산 관리에만 머리가 있고 조직 · 분류 · 기록은 머리 없이 아래 칸(rulebook 04-ui "사이드바 묶음")
  await expect(page.locator('aside .nav__head')).toHaveText(['자산 관리'])
  await expect(page.locator('aside nav a')).toHaveText(['대시보드', '자산', '네트워크 구성도', '소프트웨어', '계정', '비용·계약', '조직', '분류', '기록'])
  // 알림함과 일반 설정은 사이드바에 없다 — 종 버튼과 프로필 메뉴가 연다.
  await expect(page.locator('aside nav a', { hasText: '알림함' })).toHaveCount(0)
  await expect(page.locator('aside nav a', { hasText: '일반 설정' })).toHaveCount(0)
  await expect(here).toHaveText('소프트웨어')
  await expect(crumb).toHaveText(/자산 관리\s*›\s*소프트웨어/)

  // 상세는 그 목록의 항목
  await page.locator('.software__open').first().click()
  // 이름은 할당 영역을 여닫는 버튼 — 상세는 영역 머리의 "상세 보기 →"(13-251, 리뷰 R-189)
  await page.locator('#assign-panel .software__panel-detail').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  await expect(here).toHaveText('소프트웨어')

  // 탭으로 든 화면은 묶음의 상위 항목, 탭은 지금 탭
  await page.goto('/ko/contracts')
  await expect(here).toHaveText('비용·계약')
  await expect(page.locator('.tabs a[aria-current="page"]')).toHaveText('계약')
  await expect(page.locator('.tabs a').first()).toHaveText('월별 비용')
  await expect(crumb).toHaveText(/자산 관리\s*›\s*비용·계약\s*›\s*계약/)

  // 가장 긴 것이 이긴다 — 변경 이력은 일반 설정이 아니다. 변경 이력은 묶음 메뉴 "기록" 의 탭이다(R-50)
  await page.goto('/ko/settings/changes')
  await expect(here).toHaveText('기록')
  await expect(crumb).toHaveText(/기록\s*›\s*변경 이력/)
  // 프로필 메뉴의 화면은 사이드바에 표시하지 않고 상단 경로로 위치를 보인다.
  await page.goto('/ko/settings')
  await expect(here).toHaveCount(0)
  await expect(crumb).toHaveText('일반 설정')

  // 대시보드는 첫 화면에서만
  await page.goto('/ko')
  await expect(here).toHaveText('대시보드')
  await expect(here).toHaveCount(1)
})

test('상단 — 프로필 메뉴는 누르면 열리고 다시 누르면 닫히며, 종 팝업을 열면 닫힌다(U-1)', async ({ page }) => {
  await page.goto('/ko')
  const me = page.locator('.top__me')
  const menu = page.locator('.pop--me')
  const bell = page.locator('.top__icon')
  const pop = page.locator('.pop--bell')

  await expect(menu).toBeHidden()
  await me.click()
  await expect(menu).toBeVisible()
  await expect(me).toHaveAttribute('aria-expanded', 'true')
  // 이름 · 이메일, 100 이상의 메뉴, 비밀번호 변경, 로그아웃 순서(rulebook 04-ui)
  await expect(menu.locator('.pop__who')).toContainText(ADMIN.email)
  // 최고 관리자 설정(120)은 U-3, 관리자 설정(110)은 U-6, 의견함(115)은 리뷰 R-46 에서 더했다 — 열 수 있는 사람에게만 보인다
  await expect(menu.locator('.pop__item')).toHaveText(['일반 설정', '관리자 설정', '의견함', '최고 관리자 설정', '업무 안내', '비밀번호 변경', '로그아웃'])
  await me.click()
  await expect(menu).toBeHidden()

  // 하나를 열면 다른 하나는 닫힌다
  await me.click()
  await expect(menu).toBeVisible()
  await bell.click()
  await expect(pop).toBeVisible()
  await expect(menu).toBeHidden()
  await expect(pop.locator('.pop__all')).toHaveText('알림함에서 전체 보기 →')
  await bell.click()
  await expect(pop).toBeHidden()

  // 프로필 메뉴에서 일반 설정으로
  await me.click()
  await menu.getByRole('link', { name: '일반 설정' }).click()
  await page.waitForURL(/\/ko\/settings$/)
  await expect(page.locator('h1')).toHaveText('일반 설정')
})

test('수행자는 "이름 (이메일)" 이다 — 변경 이력과 자산 상세(1 · 9)', async ({ page }) => {
  const tag = uniqueTag(4)
  // 분류 하나를 만들어 변경 이력에 한 줄을 남긴다
  // 분류 코드는 지금 트리에 없는 것(리뷰 R-107 가) — 예전에는 꼬리표로 셈한 두 글자라 겹치면 409 를 받아들였다
  const code = await unusedClassCode(page, 'Q')
  const made = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 수행자 ${tag}`, code } })
  expect(made.status()).toBe(201)

  await page.goto('/ko/settings/changes')
  const row = page.locator('.changes__table tbody tr').filter({ hasText: `E2E 수행자 ${tag}` }).first()
  await expect(row).toContainText(`(${ADMIN.email})`)

  const asset = await page.request.post('/api/lifecycle/assets', {
    data: {
      name: `E2E 수행자 자산 ${tag}`, serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    },
  })
  expect(asset.status()).toBe(201)
  const { id } = await asset.json()
  await page.goto(`/ko/assets/${id}`)
  await expect(page.locator('.asset-history li').first()).toContainText(`(${ADMIN.email})`)
  await expect(page.locator('aside nav a[aria-current="page"]')).toHaveText('자산')
})

test('로그인 화면 — 제목과 탭 제목이 제품 이름 K-ITAM(03-decisions 13-132 · 리뷰 R-56)', async ({ browser }, testInfo) => {
  // 로그인하지 않은 새 창으로 본다
  const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL, storageState: { cookies: [], origins: [] } })
  const page = await ctx.newPage()
  await page.goto('/ko/login')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('K-ITAM')
  await expect(page).toHaveTitle('로그인 · K-ITAM')
  await ctx.close()
})

test('로그인 화면 — 가운데 카드 하나, 이름표가 칸 위, 390px 가로 넘침 없음(03-decisions 13-143 · 리뷰 R-58)', async ({ browser }, testInfo) => {
  const ctx = await browser.newContext({ baseURL: testInfo.project.use.baseURL, storageState: { cookies: [], origins: [] } })
  const page = await ctx.newPage()
  await page.goto('/ko/login')
  const card = page.locator('main.login')
  // 이름표 아래 끝 ≤ 칸 위 끝 — 예전에는 한 줄에 붙어 있었다(PR #202 캡처)
  // 이름표 "아이디" 는 R-108(13-191)에서 "이메일" 로
  for (const [label, id] of [['이메일', '#email'], ['비밀번호', '#password']] as const) {
    const l = (await page.locator(`label[for="${id.slice(1)}"]`, { hasText: label }).boundingBox())!
    const i = (await page.locator(id).boundingBox())!
    expect(l.y + l.height, label).toBeLessThanOrEqual(i.y + 0.5)
  }
  // 배치만 바꿨다 — 자동완성 속성은 그대로
  await expect(page.locator('#email')).toHaveAttribute('autocomplete', 'username')
  await expect(page.locator('#password')).toHaveAttribute('autocomplete', 'current-password')
  // 카드는 최대 폭 400px(R-108 에서 380px) 로 가운데, 주 단추는 카드 안 폭 전체
  const box = (await card.boundingBox())!
  const vw = page.viewportSize()!.width
  expect(box.width).toBeLessThanOrEqual(400)
  expect(Math.abs(box.x - (vw - box.x - box.width))).toBeLessThanOrEqual(1)
  const form = (await card.locator('form').boundingBox())!
  const button = (await page.getByRole('button', { name: '로그인' }).boundingBox())!
  expect(Math.abs(button.width - form.width)).toBeLessThanOrEqual(1)

  // 390px — 좌우 16px 를 남기고 가로로 넘치지 않는다(design-system "폰 너비")
  await page.setViewportSize({ width: 390, height: 844 })
  const narrow = (await card.boundingBox())!
  expect(narrow.x).toBeGreaterThanOrEqual(16)
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(390 - 16)
  expect(await page.evaluate(() => { window.scrollTo(9999, 0); return window.scrollX })).toBe(0)
  await ctx.close()
})

test('비밀번호 변경 화면 — 주요 영역(main)이 하나, 카드는 틀의 본문 안에서 가로 가운데(리뷰 R-59)', async ({ page, browser }, testInfo) => {
  const base = testInfo.project.use.baseURL!
  const tag = uniqueTag(6)
  const email = `e2e-r59-${tag}@example.com`
  // 임시 비밀번호로 처음 들어오는 계정 — 비밀번호 변경 화면으로 간다(바꾸지 않고 보기만 한다)
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 주요 영역 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status(), await person.text()).toBe(201)
  const granted = await page.request.post('/api/admin/accounts', { data: { personId: (await person.json()).id } })
  // 응답 본문에 임시 비밀번호가 있다 — 실패 메시지에 싣지 않는다(테스트 기록에 남는다)
  expect(granted.ok(), `계정 부여 ${granted.status()}`).toBe(true)
  const { tempPassword } = (await granted.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()

  const ctx = await browser.newContext({ baseURL: base, storageState: { cookies: [], origins: [] } })
  const user = await ctx.newPage()
  // 다른 테스트와 겹치지 않는 문서용 주소 — 로그인 속도 제한(10초 1회)은 IP 마다다
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': `192.0.2.${200 + randomInt(50)}`, origin: base, 'content-type': 'application/json' },
    data: { email, password: tempPassword },
  })
  expect(signIn.status()).toBe(200)
  await user.goto('/ko/password')
  await expect(user.locator('#cur')).toBeVisible()

  // 틀이 본문을 <main> 으로 감싸고 화면은 <div> — 보이는 main 은 하나
  await expect(user.getByRole('main')).toHaveCount(1)
  const card = user.locator('.pw')
  await expect(card).toHaveJSProperty('tagName', 'DIV')
  // 카드는 최대 400px, 틀의 본문(main) 안에서 가로 가운데 · 위에서 시작
  const box = (await card.boundingBox())!
  const main = (await user.getByRole('main').boundingBox())!
  expect(box.width).toBeLessThanOrEqual(400)
  expect(Math.abs((box.x - main.x) - (main.x + main.width - box.x - box.width))).toBeLessThanOrEqual(1)
  expect(box.y - main.y).toBeLessThan(40)
  // 배치만 바꿨다 — 자동완성 속성은 그대로
  await expect(user.locator('#cur')).toHaveAttribute('autocomplete', 'current-password')
  await expect(user.locator('#new')).toHaveAttribute('autocomplete', 'new-password')
  await expect(user.locator('#again')).toHaveAttribute('autocomplete', 'new-password')
  await ctx.close()
})
