import { expect, test } from '@playwright/test'
import { ADMIN, ensurePeople } from './helpers'

/**
 * 묶음 A(04-usage-feedback) — 직접 써 보고 나온 화면 문제를 **화면 길로** 고정한다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */

test('소프트웨어 상세의 계정 표 — 플랜별 묶음, 해제, 여러 명 해제(18 · 19 · 20)와 할당 묶음의 검색·전체 선택(15)', async ({ page }) => {
  await ensurePeople(page, 3)
  const tag = String(Date.now()).slice(-6)
  const sw = `E2E 계정 표 ${tag}`

  await page.goto('/ko/software')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  await page.fill('#sw-name', sw)
  await page.click('.inline-form button:has-text("저장")')
  await page.locator('.software__table tbody tr').filter({ hasText: sw }).locator('.software__name a').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()

  // 플랜 묶음은 개요 탭, 할당 묶음 · 계정 표는 계정 탭(처음 탭)이다(03-decisions 13-34)
  await page.goto(`${detail}?tab=overview`)
  for (const plan of ['플랜 가', '플랜 나']) {
    await page.click('.costs__block:has-text("플랜") button:has-text("추가")')
    await page.fill('#plan-name', plan)
    await page.click('.inline-form button:has-text("저장")')
    await expect(page.locator('.plans__row').filter({ hasText: plan })).toHaveCount(1)
  }

  // ── 할당 묶음: 검색으로 좁히고 "보이는 사람 전체 선택" 은 보이는 사람만 고른다 ──
  await page.goto(detail)
  await page.click('button:has-text("계정 할당")')
  const boxes = page.locator('.assign fieldset input[type=checkbox]')
  const all = await boxes.count()
  expect(all, '할당할 임직원이 화면에 없다').toBeGreaterThanOrEqual(3)
  await page.getByRole('searchbox', { name: '이름으로 찾기' }).fill('점검 대상 1')
  await expect(boxes).toHaveCount(1)
  await page.click('button:has-text("보이는 사람 전체 선택")')
  await expect(page.locator('.assign__count')).toHaveText('1건 선택됨')
  // 검색을 넓혀도 고른 사람은 그대로이고, 더 고르면 더해진다
  await page.getByRole('searchbox', { name: '이름으로 찾기' }).fill('점검 대상 2')
  await page.click('button:has-text("보이는 사람 전체 선택")')
  await expect(page.locator('.assign__count')).toHaveText('2건 선택됨')
  await page.click('button:has-text("전체 해제")')
  await expect(page.locator('.assign__count')).toHaveText('0건 선택됨')
  // 맞는 사람이 없으면 그렇다고 말한다
  await page.getByRole('searchbox', { name: '이름으로 찾기' }).fill('없는 이름 xyz')
  await expect(page.locator('.assign')).toContainText('이름이 맞는 사람이 없습니다.')

  // 가 에 둘, 나 에 하나
  await page.getByRole('searchbox', { name: '이름으로 찾기' }).fill('점검 대상')
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: '플랜 가' })
  await page.click('.assign button:has-text("계정 할당")')
  await expect(page.locator('.assign .field-done')).toContainText('2명')
  await page.goto(detail)
  await page.click('button:has-text("계정 할당")')
  await page.locator('.assign fieldset input[type=checkbox]').nth(2).check()
  await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: '플랜 나' })
  await page.click('.assign button:has-text("계정 할당")')
  await expect(page.locator('.assign .field-done')).toContainText('1명')

  // ── 플랜별 묶음과 이용자 수 — 묶음 머리에 플랜 · 수(13-34), 열은 시안 그대로(13-36) ──
  await page.goto(detail)
  const groups = page.locator('.accounts tr.accounts__group')
  await expect(groups.locator('.accounts__group-name')).toHaveText(['플랜 가', '플랜 나'])
  await expect(groups.locator('.count')).toHaveText(['2', '1'])
  // 소프트웨어 열이 없다 — 이 화면이 그 소프트웨어다
  await expect(page.locator('.accounts thead')).not.toContainText('소프트웨어')
  await expect(page.locator('.accounts thead th')).toHaveText(['선택', '사용자', '직무', '로그인 아이디', '좌석', '할당일', '처리'])

  // ── 행마다 해제 ──
  const bodyRows = page.locator('.accounts tbody tr:not(.accounts__group)')
  await expect(bodyRows).toHaveCount(3)
  await bodyRows.last().getByRole('button', { name: '해제' }).click()
  await expect(bodyRows).toHaveCount(2)
  // 계정이 없는 플랜도 묶음 머리는 남는다 — 갱신일이 사라지지 않게(13-34)
  await expect(groups.locator('.count')).toHaveText(['2', '0'])

  // ── 여러 명 해제 — 계정 관리와 같은 방식 ──
  for (let i = 0; i < 2; i++) await bodyRows.nth(i).locator('input[type=checkbox]').first().check()
  await page.getByRole('region', { name: '고른 항목 일괄 처리' }).getByRole('button', { name: '선택한 2개 해제' }).click()
  await expect(page.locator('.field-done')).toContainText('2건')
  await expect(bodyRows).toHaveCount(0)
})

test('사이드바 — 대시보드 · 자산 관리 · 조직 설정 · 기록 네 칸과 지금 위치(U-1)', async ({ page }) => {
  const here = page.locator('aside nav a[aria-current="page"]')
  const crumb = page.locator('.top__crumb')

  await page.goto('/ko/software')
  await expect(page.locator('.side__brand strong')).toHaveText('자산관리 시스템')
  // 대시보드는 머리 없이 맨 위, 나머지 세 묶음에 머리가 있다(rulebook 04-ui "사이드바 묶음").
  await expect(page.locator('aside .nav__head')).toHaveText(['자산 관리', '조직 설정', '기록'])
  await expect(page.locator('aside nav a').first()).toHaveText('대시보드')
  // 알림함과 일반 설정은 사이드바에 없다 — 종 버튼과 프로필 메뉴가 연다.
  await expect(page.locator('aside nav a', { hasText: '알림함' })).toHaveCount(0)
  await expect(page.locator('aside nav a', { hasText: '일반 설정' })).toHaveCount(0)
  await expect(here).toHaveText('소프트웨어')
  await expect(crumb).toHaveText(/자산 관리\s*›\s*소프트웨어/)

  // 상세는 그 목록의 항목
  await page.locator('.software__name a').first().click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  await expect(here).toHaveText('소프트웨어')

  // 탭으로 든 화면은 묶음의 상위 항목, 탭은 지금 탭
  await page.goto('/ko/contracts')
  await expect(here).toHaveText('비용·계약')
  await expect(page.locator('.tabs a[aria-current="page"]')).toHaveText('계약')
  await expect(page.locator('.tabs a').first()).toHaveText('월별 비용')
  await expect(crumb).toHaveText(/자산 관리\s*›\s*비용·계약\s*›\s*계약/)

  // 가장 긴 것이 이긴다 — 변경 이력은 일반 설정이 아니다
  await page.goto('/ko/settings/changes')
  await expect(here).toHaveText('변경 이력')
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
  // 최고 관리자 설정(120)은 U-3, 관리자 설정(110)은 U-6 에서 더했다 — 열 수 있는 사람에게만 보인다
  await expect(menu.locator('.pop__item')).toHaveText(['일반 설정', '관리자 설정', '최고 관리자 설정', '비밀번호 변경', '로그아웃'])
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
  const tag = String(Date.now()).slice(-4)
  // 분류 하나를 만들어 변경 이력에 한 줄을 남긴다
  const code = `Q${String.fromCharCode(65 + (Number(tag) % 26))}${String.fromCharCode(65 + (Math.floor(Number(tag) / 26) % 26))}`
  const made = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 수행자 ${tag}`, code } })
  expect([201, 409]).toContain(made.status())

  await page.goto('/ko/settings/changes')
  const row = page.locator('.changes__table tbody tr').filter({ hasText: `E2E 수행자 ${tag}` }).first()
  if (made.status() === 201) await expect(row).toContainText(`(${ADMIN.email})`)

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
