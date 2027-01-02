import { expect, test, type Page } from '@playwright/test'
import { ADMIN, ensureAdminPerson, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-228 — 보안 지원 종료 · 폐기 · 계정 관리 · 공용계정에 남은 설명 · 안내 문장(03-decisions 13-247,
 * design-system v3.9 "화면 글", QA 2026-12-20 #1).
 * - 네 화면 모두 머리 설명이 없다.
 * - 보안 지원 종료: 모델별 설치 가능한 최신 OS 구획 설명은 제목의 `title` 로만, 빈 상태는 첫 줄만.
 * - 공용계정 만들기 칸의 접근 가능자 안내는 조작 칸 옆 조건 안내라 그대로 둔다(PR 에 판단으로 적음).
 * 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r228/).
 */

const GONE = [
  // 보안 지원 종료
  '업그레이드로 해결되는 것과 기기를 바꿔야 하는 것을', '공개 API 가 없어', '등록하면 판정 보류가 풀립니다',
  '자산 등록 화면에서 OS 제품과 릴리스를 적으면',
  // 폐기
  '폐기한 자산만 최근 순으로 모았습니다', '폐기 확인서는 자산 상세의 첨부에서 올립니다',
  // 계정 관리
  '소프트웨어별 사용자 계정을 관리합니다', '내게 할당된 계정입니다', '이 목록은 조회 전용입니다',
]
const HW_TITLE = '이 모델에 설치할 수 있는 가장 최신 OS입니다. 새 OS가 발표되어도 자동으로 변경되지 않습니다.'
const ACCESS_NEEDED = '책임자가 변경될 때는 이관받는 사람이 이관 확인에서 접근 가능자 명단을 함께 적어야 합니다.'

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function noHelp(page: Page, heading: string) {
  await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible()
  await expect(page.locator('main .page-head p')).toHaveCount(0)
  for (const text of GONE) await expect(page.locator('main').getByText(text, { exact: false }), text).toHaveCount(0)
}

async function light(page: Page, url: string) {
  await page.goto(url)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
}

/** 공용 계정 하나 — 책임자는 테스트 계정과 이어진 임직원(R-30) */
async function sharedAccount(page: Page, tag: string) {
  await ensureAdminPerson(page)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const me = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())!.id
  const sw = await page.request.post('/api/account/software', { data: { name: `예시 협업 도구 R228 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const softwareId = ((await sw.json()) as { id: string }).id
  const p = await page.request.post('/api/directory/people', {
    data: { email: `r228-${tag}@example.com`, name: `예시 한결 ${tag}`, orgId: null, jobRoleId: null },
  })
  expect(p.status()).toBe(201)
  const a = ((await p.json()) as { id: string }).id
  const acc = await page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: me, loginId: `r228-${tag}`, access: [a],
    },
  })
  expect(acc.ok()).toBe(true)
}

test('네 화면 — 머리 설명 · 안내 문장이 없고 정의는 제목 title 로만 (R-228)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const model = `예시 모델 R228 ${tag}`
  await sharedAccount(page, tag)
  await page.setViewportSize({ width: 1280, height: 900 })

  // 보안 지원 종료 — 모델별 설치 가능한 최신 OS 한 줄을 넣어 값이 있는 구획을 본다
  await light(page, '/ko/eol')
  await noHelp(page, '보안 지원 종료')
  await expect(page.locator('.eol__hw header h2')).toHaveAttribute('title', HW_TITLE)
  await expect(page.locator('.eol__hw header p')).toHaveCount(0)
  await page.click('.eol__hw button:has-text("등록")')
  await page.fill('#hw-model', model)
  // 설치 가능한 최신 OS 는 목록에서 선택한다(13-450 · 리뷰 R-420). 선택지가 없으면 두 칸을 직접 입력한다
  if (await page.locator('select#hw-os').count()) {
    await page.selectOption('#hw-os', 'windows')
    await page.selectOption('#hw-os-release', { index: 1 })
  } else {
    await page.fill('#hw-os', 'windows')
    await page.fill('#hw-os-release', '11-24h2')
  }
  await page.click('.inline-form button:has-text("저장")')
  const row = page.locator('.hw tbody tr').filter({ hasText: model })
  await expect(row).toHaveCount(1)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r228-eol-light-1280')
  await row.locator('button:has-text("삭제")').click()
  await expect(row).toHaveCount(0)

  await light(page, '/ko/disposed')
  await noHelp(page, '폐기')
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r228-disposed-light-1280')

  await light(page, '/ko/accounts?view=all')
  await noHelp(page, '소프트웨어 계정')
  await expect(page.locator('.accounts__note')).toHaveCount(0)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r228-accounts-light-1280')

  await light(page, '/ko/accounts/shared')
  await noHelp(page, '공용 계정')
  await expect(page.locator('main').getByText(ACCESS_NEEDED)).toHaveCount(0)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r228-shared-light-1280')
  expect(errors).toEqual([])
})

test('보안 지원 종료 — OS 가 적힌 자산이 없을 때 빈 상태는 첫 줄만 (R-228, 빈 DB)', async ({ page }) => {
  test.skip(!process.env.E2E_EMPTY_DB, '빈 테스트 DB(E2E_EMPTY_DB=1)에서만')
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await light(page, '/ko/eol')
  await noHelp(page, '보안 지원 종료')
  await expect(page.locator('.eol__empty').first()).toHaveText('OS 가 입력된 자산이 없습니다.')
  await expect(page.locator('.eol__hw .eol__empty')).toHaveText('등록된 모델이 없습니다.')
  await shot(page, 'r228-eol-empty-light-1280')
  expect(errors).toEqual([])
})
