// 리뷰 R-293 ② — 업무 도구 시트 자동 반영 화면(03-flows 41 · 03-decisions 13-349 · 보완).
// - 꺼짐: 플랜 수정 "연동 라이선스" 칸 · 외부 연동 업무 도구 줄 · "자동" 태그가 없다
// - 켜짐: 연동 라이선스 선택(다른 플랜에 연결된 것은 비활성) · 할당 줄 "자동" 태그 title · 확인 필요 "연동에 없음" · "사람 없음" 줄에서 연결 뒤
//   같은 이메일을 다시 묻지 않음 · "연결 안 된 라이선스 n개" · 외부 연동 "Google Workspace" 줄 · 변경 이력 "자동 수집 · 할당 n · 해제 m" 접힌 줄
// 바깥 서비스는 부르지 않는다 — 연결 정보 · 수집 실행 · SKU · 확인 필요 줄 · 자동 할당 · 자동 수집 이력은 이 테스트가 DB 에 직접 넣는다.
// 연결 정보의 `sealed` 는 화면이 열지 않는 자리라 지어낸 글자를 넣는다. 끝에 자기 줄만 지운다(변경 이력은 지울 수 없는 표라 남는다).
// 이메일은 example.com, 이름은 지어낸 값.
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { pickPerson, planNamed, releaseAccountsOf, softwareNamed, uniqueTag, watchErrors } from './helpers'

test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const SW = 'E2E 업무 도구 연동'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const ago = (min: number) => new Date(Date.now() - min * 60_000)

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
async function both(page: Page, name: string) {
  await shot(page, `${name}-light`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await shot(page, `${name}-dark`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
}
async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'seat-sync', on, reason: '테스트 — 업무 도구 시트 자동 반영' } })
  expect(r.status()).toBe(200)
}
async function person(page: Page, name: string, email: string): Promise<string> {
  const res = await page.request.post('/api/directory/people', { data: { email, name, orgId: null, jobRoleId: null } })
  expect([200, 201]).toContain(res.status())
  return ((await res.json()) as { id: string }).id
}

let tag = ''
const ids = { sw: '', std: '', plus: '', mina: '', hana: '', jun: '' }
const made = { accounts: [] as string[], runs: [] as string[], skus: [] as string[], unmatched: [] as string[], conn: false }
const SKU = () => `Google-Apps/e2e-${tag}-std`
const SKU2 = () => `Google-Apps/e2e-${tag}-plus`
const SKU3 = () => `Google-Apps/e2e-${tag}-free`

test.beforeAll(async ({ browser }) => {
  tag = uniqueTag(5).toLowerCase()
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  ids.sw = (await softwareNamed(page, SW)).id
  await releaseAccountsOf(page, ids.sw)
  ids.std = (await planNamed(page, ids.sw, '표준', null)).id
  ids.plus = (await planNamed(page, ids.sw, '고급', null)).id
  ids.mina = await person(page, '김미나', `mina-${tag}@example.com`)
  ids.hana = await person(page, '정하나', `hana-${tag}@example.com`)
  ids.jun = await person(page, '박준서', `jun-${tag}@example.com`)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const c = db()
  try {
    await c.seatSyncEmailLink.deleteMany({ where: { email: { contains: tag } } })
    await c.seatSyncUnmatched.deleteMany({ where: { email: { contains: tag } } })
    await c.seatSyncSku.deleteMany({ where: { skuKey: { in: [SKU(), SKU2(), SKU3()] } } })
    await c.seatSyncRun.deleteMany({ where: { id: { in: made.runs } } })
    if (made.conn) await c.seatSyncConnection.deleteMany({ where: { provider: 'GOOGLE' } })
    await c.softwareAccount.updateMany({ where: { softwareId: ids.sw }, data: { autoProvider: null, autoSyncedAt: null, autoMissingAt: null } })
  } finally {
    await c.$disconnect()
  }
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await releaseAccountsOf(page, ids.sw)
  await feature(page, false)
  await page.close()
})

test('꺼짐 — 연동 라이선스 칸 · 외부 연동 줄이 없다', async ({ page }) => {
  const errors = watchErrors(page)
  await feature(page, false)
  await page.goto(`/ko/software/${ids.sw}?do=plan-edit&pid=${ids.std}`)
  await expect(page.locator('#plan-name')).toBeVisible()
  await expect(page.locator('#plan-seat-sku')).toHaveCount(0)
  await page.goto('/ko/settings/admin/integrations')
  await expect(page.locator('#integrations')).toBeVisible()
  await expect(page.locator('#seat-google')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('켜짐 — 데이터 넣기', async ({ page }) => {
  await feature(page, true)
  const c = db()
  try {
    const existing = await c.seatSyncConnection.findUnique({ where: { provider: 'GOOGLE' } })
    if (!existing) {
      await c.seatSyncConnection.create({ data: { provider: 'GOOGLE', sealed: 'e2e-not-a-real-seal', hint: 'ab12', savedAt: ago(60 * 24), missing: [] } })
      made.conn = true
    }
    made.runs.push((await c.seatSyncRun.create({
      data: { provider: 'GOOGLE', startedAt: ago(30), finishedAt: ago(29), ok: true, users: 4, assigned: 2, released: 1, kept: 1, unmatched: 1, missing: 1, over: 0 },
    })).id)
    for (const [skuKey, name, assigned] of [[SKU(), `Business Standard ${tag}`, 3], [SKU2(), `Business Plus ${tag}`, 1], [SKU3(), `Essentials ${tag}`, 2]] as const) {
      await c.seatSyncSku.create({ data: { provider: 'GOOGLE', skuKey, name, assigned, lastSeenAt: ago(30) } })
    }
    // 고급 플랜은 Plus 에 이미 연결 — 표준 플랜 수정에서 Plus 는 비활성이어야 한다
    await c.seatSyncSku.update({ where: { provider_skuKey: { provider: 'GOOGLE', skuKey: SKU2() } }, data: { planId: ids.plus } })
    // 자동 할당(김미나) · 직접 넣었는데 공급자에 없는 할당(정하나)
    made.accounts.push((await c.softwareAccount.create({
      data: { softwareId: ids.sw, planId: ids.std, personId: ids.mina, consumesSeat: true, autoProvider: 'GOOGLE', autoSyncedAt: ago(30) },
    })).id)
    made.accounts.push((await c.softwareAccount.create({
      data: { softwareId: ids.sw, planId: ids.std, personId: ids.hana, consumesSeat: true, autoMissingAt: ago(30) },
    })).id)
    // 확인 필요 "사람 없음" — 박준서의 다른 주소
    await c.seatSyncUnmatched.create({ data: { provider: 'GOOGLE', email: `junseo.park-${tag}@example.com`, skuKey: SKU(), reason: 'NO_PERSON', firstSeenAt: ago(30) } })
    // 변경 이력 — 오늘 자동 수집 할당 둘 · 해제 하나. 화면은 최근 100건만 보이므로 시각을 지금으로 넣는다 — 지난 시각으로 넣으면 같은 묶음의
    // 앞 테스트가 계정 이력을 100건 넘게 남겼을 때 목록 밖으로 밀려난다
    const label = `${SW} · 표준 · 김미나`
    for (const [type, action] of [['ACCOUNT_ASSIGN', 'CREATE'], ['ACCOUNT_ASSIGN', 'CREATE'], ['ACCOUNT_RELEASE', 'UPDATE']] as const) {
      await c.changeLog.create({ data: { entity: 'software_account', entityId: made.accounts[0]!, type, label, action, actorId: null, source: 'collect', at: new Date() } })
    }
  } finally {
    await c.$disconnect()
  }
})

test('플랜 수정 — 연동 라이선스 선택 · 다른 플랜에 연결된 것은 비활성', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto(`/ko/software/${ids.sw}?do=plan-edit&pid=${ids.std}`)
  const pick = page.locator('#plan-seat-sku')
  await expect(page.getByLabel('연동 라이선스')).toBeVisible()
  await expect(pick).toHaveValue('')
  await expect(pick.locator('option').first()).toHaveText('연결 안 함')
  const plus = pick.locator(`option[value="GOOGLE|${SKU2()}"]`)
  await expect(plus).toBeDisabled()
  await expect(plus).toHaveAttribute('title', `${SW} · 고급 에 연결됨`)
  const std = pick.locator(`option[value="GOOGLE|${SKU()}"]`)
  await expect(std).toHaveText(`Business Standard ${tag} · 할당 3`)
  await expect(std).toHaveAttribute('title', SKU())
  await pick.selectOption(`GOOGLE|${SKU()}`)
  await pick.scrollIntoViewIfNeeded()
  await both(page, 'plan-edit-1280')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).not.toHaveURL(/do=plan-edit/)
  const c = db()
  try {
    expect((await c.seatSyncSku.findUniqueOrThrow({ where: { provider_skuKey: { provider: 'GOOGLE', skuKey: SKU() } } })).planId).toBe(ids.std)
  } finally {
    await c.$disconnect()
  }
  // 다시 열면 고른 값이 들어 있다
  await page.goto(`/ko/software/${ids.sw}?do=plan-edit&pid=${ids.std}`)
  await expect(page.locator('#plan-seat-sku')).toHaveValue(`GOOGLE|${SKU()}`)
  expect(errors).toEqual([])
})

test('계정 관리 확인 필요 — "자동" 태그 · "연동에 없음" · "사람 없음" 줄 연결 뒤 다시 묻지 않음', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto(`/ko/accounts?view=all&softwareId=${ids.sw}`)
  const auto = page.locator('tr', { hasText: '김미나' }).locator('.tag', { hasText: /^자동$/ })
  await expect(auto).toHaveAttribute('title', /^Google Workspace 연동 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)

  await page.goto('/ko/accounts')
  const missing = page.locator('tr', { hasText: '정하나' })
  await expect(missing.locator('.tag', { hasText: '연동에 없음' })).toHaveAttribute('title', /^공급자 할당에 없음 · 마지막 수집 \d{4}\/\d{2}\/\d{2}$/)
  await expect(missing.getByRole('button', { name: '해제' })).toBeVisible()
  const row = page.locator('tr.accounts__seat-row', { hasText: `junseo.park-${tag}@example.com` })
  await expect(row.locator('.tag')).toHaveText('사람 없음')
  await expect(row).toContainText(`Business Standard ${tag}`)
  await expect(page.locator('.accounts__seat-unlinked')).toHaveText(/^연결 안 된 라이선스 \d+개$/)
  await expect(page.locator('.accounts__seat-unlinked')).toHaveAttribute('title', new RegExp(`Google Workspace · Essentials ${tag}`))
  await row.scrollIntoViewIfNeeded()
  await both(page, 'accounts-check-1280')

  await pickPerson(row, row.locator('button.pick__value'), '박준서', ids.jun)
  await row.getByRole('button', { name: '연결' }).click()
  await expect(page.locator('tr.accounts__seat-row', { hasText: `junseo.park-${tag}@example.com` })).toHaveCount(0)
  const c = db()
  try {
    expect((await c.seatSyncEmailLink.findUniqueOrThrow({ where: { email: `junseo.park-${tag}@example.com` } })).personId).toBe(ids.jun)
    const acc = await c.softwareAccount.findFirstOrThrow({ where: { personId: ids.jun, planId: ids.std, status: { not: 'RELEASED' } } })
    expect(acc.autoProvider).toBe('GOOGLE')
    made.accounts.push(acc.id)
  } finally {
    await c.$disconnect()
  }
  await page.reload()
  await expect(page.locator('tr.accounts__seat-row', { hasText: `junseo.park-${tag}@example.com` })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('외부 연동 — Google Workspace 줄 · Microsoft 365 연동 안 됨 · 연결 정보 메뉴', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/settings/admin/integrations')
  const g = page.locator('#seat-google')
  await expect(g.locator('.tag', { hasText: /^····/ })).toBeVisible()
  await expect(g).toContainText(/마지막 수집 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2} · 할당 \d+ · 해제 \d+/)
  await expect(page.locator('#seat-microsoft .tag')).toHaveText('연동 안 됨')
  await g.scrollIntoViewIfNeeded()
  await both(page, 'integrations-1280')
  await page.locator('#seat-microsoft').getByRole('button', { name: /연결 정보 메뉴/ }).click()
  const add = page.locator('#seat-microsoft').getByRole('button', { name: '연결 정보 입력' })
  // 서버에 암호화 키가 없으면 입력 메뉴는 비활성 · 이유는 title(서버를 DATA_ENCRYPTION_KEY 와 함께 띄우고 E2E_SEAL=1 이면 입력 창까지)
  if (process.env.E2E_SEAL !== '1') {
    await expect(add).toBeDisabled()
    expect(errors).toEqual([])
    return
  }
  // Microsoft 입력 창 — 칸 셋과 변경 사유, 암호는 가린 입력
  await add.click()
  const dlg = page.getByRole('dialog', { name: 'Microsoft 연결 정보 입력' })
  await expect(dlg.getByLabel('테넌트 ID')).toBeVisible()
  await expect(dlg.getByLabel('클라이언트 ID')).toBeVisible()
  await expect(dlg.getByLabel('클라이언트 암호', { exact: true })).toHaveAttribute('type', 'password')
  await both(page, 'conn-dialog-1280')
  // 사유 없이 저장하면 막힌다
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg.getByRole('alert')).toHaveText('변경 사유를 입력하십시오.')
  await dlg.getByRole('button', { name: '취소' }).click()
  expect(errors).toEqual([])
})

test('변경 이력 — 자동 수집 할당 · 해제는 하루 한 줄로 접힌다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/settings/changes?entity=software_account')
  const fold = page.locator('tr.changes__fold').first()
  await expect(fold.locator('summary')).toHaveText(/^자동 수집 · 할당 \d+ · 해제 \d+$/)
  await expect(fold.locator('.changes__fold-table')).toBeHidden()
  await fold.scrollIntoViewIfNeeded()
  await both(page, 'changes-fold-1280')
  await fold.locator('summary').click()
  await expect(fold.locator('.changes__fold-table tbody tr', { hasText: `${SW} · 표준 · 김미나` }).first()).toBeVisible()
  await both(page, 'changes-fold-open-1280')
  expect(errors).toEqual([])
})
