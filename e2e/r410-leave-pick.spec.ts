import { expect, test, type Page } from '@playwright/test'
import { ensureAdminPerson, pickChip, pickPerson, softwareNamed, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-410(03-decisions 13-442 · rulebook 04-ui "저장하지 않은 입력") — 버튼으로 선택하는 값(사람 · 자산 선택, 점수, 선택지의 순서)도
 * 이동 확인이 비교한다. 달력을 열고 닫거나 접힌 칸을 펼치기만 한 것은 변경이 아니다. 로그아웃은 확인 창을 먼저 표시하고
 * [저장하지 않고 이동] 뒤에 요청한다. 경우는 docs/design/mockup/leave-guard-0102/README.md 6절. 지어낸 이름만 쓴다.
 */
test.describe.configure({ mode: 'serial' })

const tag = uniqueTag(6)
const personName = `남궁소율${tag}`
const assetName = `E2E-R410 ${tag}`
/** 관리 책임자 후보 — 로그인 계정이 있는 사람만 후보가 된다 */
let managerName = ''
const ids = { asset: '', contract: '', linked: '', role: '', klass: '', attr: '', person: '' }

async function made(page: Page, url: string, data: unknown): Promise<string> {
  const r = await page.request.post(url, { headers: { origin: 'http://localhost:3000' }, data })
  expect(r.status(), `${url} ${await r.text()}`).toBe(201)
  return ((await r.json()) as { id: string }).id
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  const software = (await softwareNamed(page, `E2E 선택 확인 ${tag}`)).id
  const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  ids.asset = await made(page, '/api/lifecycle/assets', { ...blank, name: assetName, warrantyUntil: '2027-06-30' })
  const term = { vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'KRW', startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false }
  ids.contract = await made(page, '/api/cost/contracts', { ...term, softwareIds: [software], name: `E2E 선택 확인 ${tag}` })
  ids.linked = await made(page, '/api/cost/contracts', { ...term, softwareIds: [software], assetIds: [ids.asset], name: `E2E 자산 연결 ${tag}` })
  ids.person = await made(page, '/api/directory/people', { email: `r410-${tag.toLowerCase()}@example.com`, name: personName, orgId: null, jobRoleId: null, title: null, employment: 'EMPLOYEE' })
  expect((await page.request.post('/api/directory/job-roles', { data: { name: `E2E 선택 확인 ${tag}`, cia: { c: 2, i: 2, a: 2 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  ids.role = roles.find((r) => r.name === `E2E 선택 확인 ${tag}`)!.id
  ids.klass = await made(page, '/api/classification/classes', { parentId: null, name: `E2E 선택 확인 ${tag}`, code: await unusedClassCode(page, 'L') })
  ids.attr = await made(page, '/api/classification/attr-defs', {
    classId: ids.klass, key: 'e2e_pick', label: '메모리', type: 'select', required: false, options: ['8 GB', '16 GB', '32 GB'],
  })
  managerName = await ensureAdminPerson(page)
  await page.close()
})

const dialog = (page: Page) => page.locator('dialog.leave-dialog')
const guardOn = (page: Page) => page.locator('html[data-leave-guard="on"]')
/** 지금 화면이 아닌 왼쪽 메뉴 하나 */
const menu = (page: Page) => page.locator('.side__nav a.nav__item:not(.nav__on)').first()

/** 메뉴를 클릭하면 확인 창이 열리고, [계속 수정] 뒤 같은 화면에 남는다 */
async function expectAsked(page: Page) {
  await expect(guardOn(page)).toHaveCount(1)
  const at = page.url()
  await menu(page).click()
  await expect(dialog(page)).toBeVisible()
  await dialog(page).getByRole('button', { name: '계속 수정' }).click()
  await expect(dialog(page)).toBeHidden()
  expect(page.url()).toBe(at)
}

/** 값 비교가 끝날 때까지(다음 프레임) 기다린 뒤, 확인 없이 메뉴로 이동한다 */
async function expectFree(page: Page) {
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
  await expect(guardOn(page)).toHaveCount(0)
  const at = page.url()
  await menu(page).click()
  await expect(page).not.toHaveURL(at)
  await expect(dialog(page)).toHaveCount(0)
}

type Case = { name: string; url: () => string; change: (page: Page) => Promise<void> }

/** 한 사람 선택 칸 하나 — 같은 화면의 다른 선택 칸 검색어와 섞이지 않게 그 칸 안에서 고른다 */
const pickOne = (page: Page, id: string) => pickPerson(page.locator('.pick--one').filter({ has: page.locator(`#${id}`) }), page.locator(`#${id}`), managerName)
const score = (page: Page, scope: string) => page.locator(`${scope} .lv-seg`).first().locator('button[aria-pressed="false"]').first()

const CASES: Case[] = [
  { name: '직무 추가 · 점수', url: () => '/ko/settings/job-roles?new=1', change: (p) => score(p, 'form').click() },
  { name: '직무 수정 · 점수', url: () => `/ko/settings/job-roles?role=${ids.role}`, change: (p) => score(p, '.role__edit-card').click() },
  {
    name: '속성 수정 · 선택지 순서', url: () => `/ko/settings/attributes?classId=${ids.klass}&edit=${ids.attr}`,
    change: (p) => p.locator('.attr-edit__icon', { hasText: '↓' }).first().click(),
  },
  {
    name: '속성 수정 · 선택지 추가', url: () => `/ko/settings/attributes?classId=${ids.klass}&edit=${ids.attr}`,
    change: async (p) => { await p.locator('#attr-edit-new-option').fill('64 GB'); await p.locator('.attr-edit__option-add button').click() },
  },
  {
    name: '속성 수정 · 선택지 삭제', url: () => `/ko/settings/attributes?classId=${ids.klass}&edit=${ids.attr}`,
    change: (p) => p.locator('.attr-edit__icon', { hasText: '×' }).first().click(),
  },
  { name: '공용 계정 등록 · 관리 책임자', url: () => '/ko/accounts/shared?new=1', change: (p) => pickOne(p, 'shared-responsible') },
  {
    name: '공용 계정 등록 · 접근 가능자', url: () => '/ko/accounts/shared?new=1',
    change: (p) => pickChip(p.locator('.shared-new .pick--many'), personName),
  },
  { name: '자산 등록 · 관리 책임자', url: () => '/ko/assets/new', change: (p) => pickOne(p, 'manager') },
  { name: '자산 수정 · 관리 책임자', url: () => `/ko/assets/${ids.asset}/edit`, change: (p) => pickOne(p, 'manager') },
  {
    name: '계약 등록 · 자산 연결', url: () => '/ko/contracts/new',
    change: async (p) => { await p.locator('.contract-form__assets-open').click(); await pickChip(p.locator('.contract-form__assets'), assetName) },
  },
  { name: '계약 수정 · 연결한 자산 제외', url: () => `/ko/contracts/${ids.linked}/edit`, change: (p) => p.locator('.contract-form__assets .pick__chip button').first().click() },
  { name: '계약 등록 · 소프트웨어 선택', url: () => '/ko/contracts/new', change: (p) => p.locator('.contract-form input[type=checkbox]').first().click() },
]

for (const c of CASES) {
  test(`${c.name} — 버튼으로 바꾼 값도 메뉴를 클릭하면 확인 창`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.goto(c.url())
    await c.change(page)
    await expectAsked(page)
    expect(errors).toEqual([])
  })
}

test('직무 수정 · 점수를 처음 값으로 다시 선택하면 묻지 않는다', async ({ page }) => {
  await page.goto(`/ko/settings/job-roles?role=${ids.role}`)
  const seg = page.locator('.role__edit-card .lv-seg').first()
  const was = (await seg.locator('button[aria-pressed="true"]').innerText()).trim()
  await seg.locator('button[aria-pressed="false"]').first().click()
  await expect(guardOn(page)).toHaveCount(1)
  await seg.getByRole('button', { name: was, exact: true }).click()
  await expectFree(page)
})

test('직무 수정 · 점수를 바꿔 저장에 성공하면 묻지 않는다', async ({ page }) => {
  await page.goto(`/ko/settings/job-roles?role=${ids.role}`)
  await score(page, '.role__edit-card').click()
  await expect(guardOn(page)).toHaveCount(1)
  await page.locator('.role__edit-card button[type=submit]').click()
  await expectFree(page)
})

for (const [name, url] of [['자산 수정', () => `/ko/assets/${ids.asset}/edit`], ['계약 수정', () => `/ko/contracts/${ids.contract}/edit`]] as const) {
  test(`${name} — 값이 있는 날짜 칸의 달력을 열고 닫기만 하면 묻지 않는다`, async ({ page }) => {
    await page.goto(url())
    const field = page.locator('.date-field').filter({ has: page.locator('input:not([type=hidden]):not([value=""])') }).first()
    await field.locator('button').first().click()
    await page.keyboard.press('Escape')
    await expectFree(page)
  })
}

test('계약 등록 — "+ 자산 연결" 을 펼치기만 하면 묻지 않는다', async ({ page }) => {
  await page.goto('/ko/contracts/new')
  await page.locator('.contract-form__assets-open').click()
  await expect(page.locator('.contract-form__assets input.pick__search')).toBeVisible()
  await expectFree(page)
})

test('로그아웃 — 확인 창을 먼저 표시하고, [저장하지 않고 이동] 뒤에 로그아웃을 요청한다', async ({ page }) => {
  // 공용 로그인 상태를 지우지 않게 로그아웃 요청은 가로채 응답만 돌려준다
  const events: string[] = []
  await page.route('**/api/auth/sign-out', (r) => { events.push('sign-out'); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }) })
  page.on('dialog', (d) => { events.push(`browser:${d.type()}`); void d.dismiss() })
  await page.goto('/ko/assets/new')
  await page.locator('#name').fill('테스트 노트북')
  await expect(guardOn(page)).toHaveCount(1)
  const logout = async () => {
    await page.locator('.top__me').click()
    await page.getByRole('button', { name: '로그아웃' }).click()
  }
  await logout()
  await expect(dialog(page)).toBeVisible()
  expect(events).toEqual([])
  await dialog(page).getByRole('button', { name: '계속 수정' }).click()
  await expect(page.locator('#name')).toHaveValue('테스트 노트북')
  expect(events).toEqual([])
  await logout()
  await dialog(page).getByRole('button', { name: '저장하지 않고 이동' }).click()
  await expect(page).toHaveURL(/\/ko\/login/)
  expect(events).toEqual(['sign-out'])
})
