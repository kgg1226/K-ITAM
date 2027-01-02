import { expect, test, type Locator, type Page } from '@playwright/test'
import { softwareNamed, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-407(03-decisions 13-442 · rulebook 04-ui "저장하지 않은 입력") — 입력한 값이 처음 값과 다른 상태에서 메뉴를 클릭하면
 * 확인 창("저장하지 않은 변경이 있습니다")이 열리고, [계속 수정] 뒤에는 화면과 입력한 값이 그대로다. 뒤로 가기도 같은 창을 연다.
 * 바꾸지 않았거나 처음 값으로 되돌린 경우, [취소] · × 를 클릭한 경우, 저장에 성공한 경우에는 창이 없다.
 * 대상 화면은 docs/design/mockup/leave-guard-0102/README.md 2절. 지어낸 이름만 쓴다.
 */
test.describe.configure({ mode: 'serial' })

const tag = uniqueTag(6)
const ids = { asset: '', contract: '', software: '', person: '', role: '', klass: '', attr: '', feedback: '' }

async function made(page: Page, url: string, data: unknown): Promise<string> {
  const r = await page.request.post(url, { headers: { origin: 'http://localhost:3000' }, data })
  expect(r.status(), `${url} ${await r.text()}`).toBe(201)
  return ((await r.json()) as { id: string }).id
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  ids.software = (await softwareNamed(page, `E2E 이동 확인 ${tag}`)).id
  ids.asset = await made(page, '/api/lifecycle/assets', {
    name: `E2E 이동 확인 ${tag}`, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  ids.contract = await made(page, '/api/cost/contracts', {
    softwareIds: [ids.software], name: `E2E 이동 확인 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
  })
  ids.person = await made(page, '/api/directory/people', { email: `r407-${tag.toLowerCase()}@example.com`, name: '여도윤', orgId: null, jobRoleId: null, title: null, employment: 'EMPLOYEE' })
  expect((await page.request.post('/api/directory/job-roles', { data: { name: `E2E 이동 확인 ${tag}`, cia: { c: 2, i: 2, a: 2 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  ids.role = roles.find((r) => r.name === `E2E 이동 확인 ${tag}`)!.id
  ids.klass = await made(page, '/api/classification/classes', { parentId: null, name: `E2E 이동 확인 ${tag}`, code: await unusedClassCode(page, 'L') })
  ids.attr = await made(page, '/api/classification/attr-defs', { classId: ids.klass, key: 'e2e_leave', label: '이동 확인 메모', type: 'text', required: false, options: null })
  ids.feedback = await made(page, '/api/feedback', {
    kind: 'BUG', title: `E2E 이동 확인 ${tag}`, happened: '입력한 값이 사라집니다.', expected: '이동 전에 확인해야 합니다.', screenPath: '/ko/assets',
  })
  await page.close()
})

/** 뒤로 가기 — 취소되면 Playwright 의 goBack 은 이동을 기다리다 멈추므로 문서에서 부른다 */
async function back(page: Page) {
  // 값 비교는 입력 다음 프레임에 끝난다 — 확인이 켜진 뒤에 부른다
  await expect(page.locator('html[data-leave-guard="on"]')).toHaveCount(1)
  await page.evaluate(() => { history.back() })
}
const dialog = (page: Page) => page.locator('dialog.leave-dialog')
/** 지금 화면이 아닌 왼쪽 메뉴 하나 */
const menu = (page: Page) => page.locator('.side__nav a.nav__item:not(.nav__on)').first()

async function expectAsked(page: Page) {
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page).getByRole('heading')).toHaveText('저장하지 않은 변경이 있습니다')
  await expect(dialog(page)).toContainText('다른 화면으로 이동하면')
  // 처음 포커스는 [계속 수정](rulebook 04-ui)
  await expect(dialog(page).getByRole('button', { name: '계속 수정' })).toBeFocused()
}

async function stay(page: Page) {
  await dialog(page).getByRole('button', { name: '계속 수정' }).click()
  await expect(dialog(page)).toBeHidden()
}

type Case = {
  name: string
  url: () => string
  /** 입력 칸이 나오기까지 누를 것 */
  open?: (page: Page) => Promise<void>
  /** 값을 바꿀 칸 — 글자 칸이면 `fill`, 아니면 `change` */
  field: (page: Page) => Locator
  change?: (page: Page) => Promise<void>
  value?: string
}

const CASES: Case[] = [
  { name: '자산 등록', url: () => '/ko/assets/new', field: (p) => p.locator('#name') },
  { name: '자산 수정', url: () => `/ko/assets/${ids.asset}/edit`, field: (p) => p.locator('#model') },
  { name: '계약 등록', url: () => '/ko/contracts/new', field: (p) => p.locator('.contract-form #name') },
  { name: '계약 수정', url: () => `/ko/contracts/${ids.contract}/edit`, field: (p) => p.locator('.contract-form #vendor') },
  {
    name: '결제 추가', url: () => `/ko/contracts/${ids.contract}`,
    open: async (p) => { await p.locator('.contract__block h2', { hasText: '결제' }).getByRole('button', { name: '추가' }).click() },
    field: (p) => p.locator('#payNote'),
  },
  { name: '소프트웨어 등록', url: () => '/ko/software?new=1', field: (p) => p.locator('#sw-name') },
  { name: '소프트웨어 수정', url: () => `/ko/software/${ids.software}?edit=1`, field: (p) => p.locator('#sw-name') },
  { name: '플랜 추가', url: () => `/ko/software/${ids.software}?do=plan`, field: (p) => p.locator('#plan-name') },
  { name: '공용 계정 등록', url: () => '/ko/accounts/shared?new=1', field: (p) => p.locator('.shared-new input:not([type=hidden]):not([type=search]):not([type=checkbox])').first() },
  { name: '임직원 추가', url: () => '/ko/people?new=1', field: (p) => p.locator('.people__form #name') },
  { name: '임직원 수정', url: () => `/ko/people/${ids.person}?edit=1`, field: (p) => p.locator('#person-edit-name') },
  { name: '직무 추가', url: () => '/ko/settings/job-roles?new=1', field: (p) => p.locator('#role-name') },
  { name: '직무 수정', url: () => `/ko/settings/job-roles?role=${ids.role}`, field: (p) => p.locator('#role-edit-name') },
  {
    name: '보안 등급 기준', url: () => '/ko/settings/job-roles',
    open: async (p) => { await p.getByRole('button', { name: '기준 수정' }).click() },
    field: (p) => p.locator('#role-criteria textarea').first(),
  },
  { name: '분류 추가', url: () => '/ko/settings/classification?new=1', field: (p) => p.locator('#class-new-name') },
  { name: '분류 수정', url: () => `/ko/settings/classification?class=${ids.klass}`, field: (p) => p.locator('#class-edit-name') },
  { name: '속성 추가', url: () => `/ko/settings/attributes?classId=${ids.klass}&new=1`, field: (p) => p.locator('.attr-def__form input:not([type=checkbox])').nth(1) },
  { name: '속성 수정', url: () => `/ko/settings/attributes?classId=${ids.klass}&edit=${ids.attr}`, field: (p) => p.locator('#attr-edit-label') },
  {
    name: '의견 상세', url: () => `/ko/feedback?id=${ids.feedback}`,
    open: async (p) => { await p.locator('.fb-detail').getByRole('button', { name: '반려', exact: true }).click() },
    field: (p) => p.locator('.fb-detail__reject textarea'),
  },
  { name: '권한 그룹', url: () => '/ko/admin/groups?group=new', field: (p) => p.locator('.admin__pair input').first() },
  {
    name: '정보 공개 범위', url: () => '/ko/admin/visibility',
    field: (p) => p.locator('.vis-table [role="switch"], .vis-table button[aria-pressed], .vis-table input[type=checkbox]').first(),
    change: async (p) => { await p.locator('.vis-table [role="switch"], .vis-table button[aria-pressed], .vis-table input[type=checkbox]').first().click() },
  },
]

for (const c of CASES) {
  test(`${c.name} — 값을 바꾸고 메뉴를 클릭하면 확인 창, [계속 수정] 뒤 값이 남는다`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.goto(c.url())
    if (c.open) await c.open(page)
    const field = c.field(page)
    await expect(field).toBeVisible()
    const at = page.url()

    // 값을 바꾸지 않았으면 묻지 않는다 — 메뉴를 클릭해 바로 이동했다가 돌아온다
    if (!c.change) {
      const before = await field.inputValue()
      await field.fill(`${before}1234`)
      await field.fill(before)
      await menu(page).click()
      await expect(page).not.toHaveURL(at)
      await expect(dialog(page)).toHaveCount(0)
      await page.goto(c.url())
      if (c.open) await c.open(page)
    }

    const f = c.field(page)
    let typed = ''
    if (c.change) await c.change(page)
    else {
      typed = `${await f.inputValue()} 이동 확인`
      await f.fill(typed)
    }
    await menu(page).click()
    await expectAsked(page)
    await stay(page)
    await expect(page).toHaveURL(at)
    if (!c.change) await expect(c.field(page)).toHaveValue(typed)
    expect(errors).toEqual([])
  })
}

test('자산 등록 — 뒤로 가기도 묻고, [저장하지 않고 이동] 은 고른 화면으로 간다', async ({ page }) => {
  await page.goto('/ko/assets')
  await page.locator('.side__nav a.nav__item[href="/ko/assets"]').waitFor()
  // 앱 안의 이동으로 도착해야 뒤로 가기를 취소할 수 있다(README leave-guard-0102 4절)
  await page.evaluate(() => { (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push('/ko/assets/new') })
  await expect(page).toHaveURL(/\/ko\/assets\/new$/)
  // 사용자가 입력한 직후여야 브라우저가 뒤로 가기의 취소를 허용한다(history-action activation) — 키 입력으로 넣는다
  await page.locator('#name').pressSequentially('이동 확인 노트북')
  await back(page)
  await expectAsked(page)
  await stay(page)
  await expect(page).toHaveURL(/\/ko\/assets\/new$/)
  await expect(page.locator('#name')).toHaveValue('이동 확인 노트북')

  // 같은 문서에서 두 번째 뒤로 가기의 취소는 브라우저 판마다 허용이 달라(CI 에서 거절됨) — 화면을 새로 열어 확인한다
  await page.locator('#name').fill('') // 처음 값으로 되돌려 나가기 확인 없이 연다
  await expect(page.locator('html[data-leave-guard="on"]')).toHaveCount(0)
  await page.goto('/ko/assets')
  await page.locator('.side__nav a.nav__item[href="/ko/assets"]').waitFor()
  await page.evaluate(() => { (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push('/ko/assets/new') })
  await expect(page).toHaveURL(/\/ko\/assets\/new$/)
  await page.locator('#name').pressSequentially('이동 확인 노트북')
  await back(page)
  await expectAsked(page)
  await dialog(page).getByRole('button', { name: '저장하지 않고 이동' }).click()
  await expect(page).toHaveURL(/\/ko\/assets$/)

  // 메뉴 클릭의 [저장하지 않고 이동]
  await page.goto('/ko/assets/new')
  await page.locator('#name').fill('이동 확인 노트북')
  await menu(page).click()
  await expectAsked(page)
  await dialog(page).getByRole('button', { name: '저장하지 않고 이동' }).click()
  await expect(page).not.toHaveURL(/\/ko\/assets\/new$/)
})

test('자산 등록 — 겹친 시리얼의 [기존 자산으로 이동] 은 묻지 않는다(리뷰 541)', async ({ page }) => {
  const serial = `SN-E2E-R407-${tag}`
  const first = await made(page, '/api/lifecycle/assets', {
    name: `E2E 이동 확인 먼저 ${tag}`, serial, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await page.goto('/ko/assets/new')
  await page.locator('#name').fill(`E2E 이동 확인 나중 ${tag}`)
  await page.locator('#serial').fill(serial)
  await page.locator('.asset-form').getByRole('button', { name: '저장', exact: true }).click()
  await page.getByRole('button', { name: '분류 없이 등록' }).click()
  const go = page.getByRole('link', { name: /^기존 자산으로 이동/ })
  await expect(go).toBeVisible()
  await go.click()
  await page.waitForURL(`**/ko/assets/${first}`)
  await expect(dialog(page)).toHaveCount(0)
})

test('자산 등록 — [취소] 는 묻지 않고, 저장에 성공한 뒤에도 묻지 않는다', async ({ page }) => {
  await page.goto('/ko/assets/new')
  await page.locator('#name').fill('이동 확인 취소')
  await page.locator('.asset-form').getByRole('button', { name: '취소' }).click()
  await expect(page).toHaveURL(/\/ko\/assets$/)
  await expect(dialog(page)).toHaveCount(0)

  await page.goto('/ko/assets/new')
  await page.locator('#name').fill(`E2E 이동 확인 저장 ${tag}`)
  await page.locator('.asset-form').getByRole('button', { name: /^(저장|등록)$/ }).click()
  // 분류 없이 저장하면 한 번 더 묻는다(13-396 ③) — 바뀐 버튼을 누른다
  await page.locator('.asset-form').getByRole('button', { name: '분류 없이 등록' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  await menu(page).click()
  await expect(dialog(page)).toHaveCount(0)
})

test('저장에 실패하면 값과 확인이 남는다 — 직무 이름을 비워 저장', async ({ page }) => {
  await page.goto(`/ko/settings/job-roles?role=${ids.role}`)
  const name = page.locator('#role-edit-name')
  await name.fill('   ')
  await page.locator('.role__edit-card').getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.role__edit-card [role=alert], .role__edit-card .field-error')).toBeVisible()
  await menu(page).click()
  await expectAsked(page)
  await stay(page)
  await expect(name).toHaveValue('   ')
})

test('화면에 남는 저장(직무 수정)은 성공 뒤 묻지 않는다, × 도 묻지 않는다', async ({ page }) => {
  await page.goto(`/ko/settings/job-roles?role=${ids.role}`)
  await page.locator('#role-edit-name').fill(`E2E 이동 확인 ${tag} 변경`)
  await page.locator('.role__edit-card').getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('link', { name: `E2E 이동 확인 ${tag} 변경` }).first()).toBeVisible()
  await menu(page).click()
  await expect(dialog(page)).toHaveCount(0)

  await page.goto(`/ko/settings/job-roles?role=${ids.role}`)
  await page.locator('#role-edit-name').fill('닫기 확인')
  await page.locator('.role__edit-card .side-card__close').click()
  await expect(page).toHaveURL(/job-roles$/)
  await expect(dialog(page)).toHaveCount(0)
})

test('알림 수신 계정 — 뒤로 가기도 묻는다', async ({ page }) => {
  await page.goto('/ko/settings/admin')
  await page.evaluate(() => { (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push('/ko/settings/admin/notify') })
  await expect(page).toHaveURL(/\/notify$/)
  const box = page.locator('.receivers__table tbody:not(.receivers__fixed) [role=switch]:not([disabled])').first()
  await box.click()
  await expect(page.locator('.receivers__dirty')).toHaveText('저장하지 않은 변경 1건')
  await back(page)
  await expectAsked(page)
  await stay(page)
  await expect(page).toHaveURL(/\/notify$/)
  await box.click() // 처음 값으로 되돌리면 묻지 않는다
  await expect(page.locator('html[data-leave-guard="on"]')).toHaveCount(0)
  await page.evaluate(() => { history.back() })
  await expect(page).not.toHaveURL(/\/notify$/)
  await expect(dialog(page)).toHaveCount(0)
})

test('입력 상자가 열린 목록 — 페이지당 건수를 바꾸면 묻는다(임직원 추가)', async ({ page }) => {
  await page.goto('/ko/people?new=1')
  await page.locator('.people__form #name').fill('여서진')
  const size = page.locator('.pager__size')
  test.skip((await size.count()) === 0, '임직원이 한 쪽보다 적어 페이지 이동 줄이 없다')
  // 값 비교는 입력 다음 프레임에 끝난다 — 확인이 켜진 뒤에 바꾼다(CI 에서 켜지기 전에 바뀌어 실패)
  await expect(page.locator('html[data-leave-guard="on"]')).toHaveCount(1)
  await size.selectOption({ index: 1 })
  await expectAsked(page)
  await stay(page)
  await expect(page.locator('.people__form #name')).toHaveValue('여서진')
})
