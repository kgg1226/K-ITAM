// 리뷰 R-295 — 기본 플랜만 있는 소프트웨어의 업무 도구 연동 라이선스(03-decisions 13-351 · screens "업무 도구 연동 라이선스").
// - 꺼짐: 소프트웨어 등록 창에 "연동 라이선스" 칸이 없다
// - 켜짐: 등록 창 기본 플랜 칸 아래 "연동 라이선스"(다른 플랜에 연결된 것은 비활성) → 저장하면 기본 플랜에 연결 →
//   상세 요약 줄 할당 수 옆 회색 "자동" 태그(title "Google Workspace 연동 · 시각") → 수정 창에 연결 값이 차 있음 →
//   플랜을 더하면 수정 창의 칸은 사라지고, 기본 플랜의 플랜 수정 칸에서 연결이 보인다
// 바깥 서비스는 부르지 않는다 — 연결 정보 · 수집 실행 · SKU 는 이 테스트가 DB 에 직접 넣고, 끝에 자기 줄만 지운다.
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { planNamed, softwareNamed, uniqueTag, watchErrors } from './helpers'

test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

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
  const r = await page.request.put('/api/settings/features', { data: { id: 'seat-sync', on, reason: '테스트 — 기본 플랜 연동 라이선스' } })
  expect(r.status()).toBe(200)
}

let tag = ''
let name = ''
const ids = { sw: '', def: '', other: '', otherPlan: '' }
const made = { runs: [] as string[], conn: false }
const SKU = () => `Google-Apps/e2e-${tag}-std`
const SKU2 = () => `Google-Apps/e2e-${tag}-plus`

test.beforeAll(async ({ browser }) => {
  tag = uniqueTag(5).toLowerCase()
  name = `E2E 연동 문서 ${tag}`
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  ids.other = (await softwareNamed(page, 'E2E 업무 도구 연동')).id
  ids.otherPlan = (await planNamed(page, ids.other, '고급', null)).id
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const c = db()
  try {
    await c.seatSyncSku.deleteMany({ where: { skuKey: { in: [SKU(), SKU2()] } } })
    await c.seatSyncRun.deleteMany({ where: { id: { in: made.runs } } })
    if (made.conn) await c.seatSyncConnection.deleteMany({ where: { provider: 'GOOGLE' } })
  } finally {
    await c.$disconnect()
  }
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('꺼짐 — 등록 창에 연동 라이선스 칸이 없다', async ({ page }) => {
  const errors = watchErrors(page)
  await feature(page, false)
  await page.goto('/ko/software?new=1')
  await expect(page.locator('.software__new form')).toBeVisible()
  await expect(page.locator('#sw-plan-seat-sku')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('켜짐 — 등록 창에서 연결 → 상세 "자동" 태그 · 수정 창에 값', async ({ page }) => {
  const errors = watchErrors(page)
  await feature(page, true)
  const c = db()
  try {
    if (!(await c.seatSyncConnection.findUnique({ where: { provider: 'GOOGLE' } }))) {
      await c.seatSyncConnection.create({ data: { provider: 'GOOGLE', sealed: 'e2e-not-a-real-seal', hint: 'ab12', savedAt: ago(60 * 24), missing: [] } })
      made.conn = true
    }
    made.runs.push((await c.seatSyncRun.create({
      data: { provider: 'GOOGLE', startedAt: ago(1), finishedAt: ago(1), ok: true, users: 0, assigned: 0, released: 0, kept: 0, unmatched: 0, missing: 0, over: 0 },
    })).id)
    await c.seatSyncSku.create({ data: { provider: 'GOOGLE', skuKey: SKU(), name: `Business Standard ${tag}`, assigned: 4, lastSeenAt: ago(1) } })
    await c.seatSyncSku.create({ data: { provider: 'GOOGLE', skuKey: SKU2(), name: `Business Plus ${tag}`, assigned: 1, lastSeenAt: ago(1), planId: ids.otherPlan } })
  } finally {
    await c.$disconnect()
  }

  // 등록 — 기본 플랜 칸(시트 상한 · 단가) 아래 "연동 라이선스"
  await page.goto('/ko/software?new=1')
  const form = page.locator('.software__new form')
  await form.getByLabel('이름', { exact: true }).fill(name)
  const plan = form.getByRole('group', { name: '기본 플랜 — 시트 · 단가' })
  const pick = plan.getByLabel('연동 라이선스')
  await expect(pick).toHaveValue('')
  await expect(pick.locator('option').first()).toHaveText('연결 안 함')
  const plus = pick.locator(`option[value="GOOGLE|${SKU2()}"]`)
  await expect(plus).toBeDisabled()
  await expect(plus).toHaveAttribute('title', 'E2E 업무 도구 연동 · 고급 에 연결됨')
  await pick.selectOption(`GOOGLE|${SKU()}`)
  await pick.scrollIntoViewIfNeeded()
  await both(page, 'software-new-1280')
  await form.getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.software__new')).toHaveCount(0)

  const list = (await (await page.request.get(`/api/account/software?q=${encodeURIComponent(name)}`)).json()) as { id: string; name: string; plans: { id: string; isDefault: boolean }[] }[]
  const sw = list.find((s) => s.name === name)!
  ids.sw = sw.id
  ids.def = sw.plans.find((p) => p.isDefault)!.id
  const c2 = db()
  try {
    expect((await c2.seatSyncSku.findUniqueOrThrow({ where: { provider_skuKey: { provider: 'GOOGLE', skuKey: SKU() } } })).planId).toBe(ids.def)
  } finally {
    await c2.$disconnect()
  }

  // 상세 — 요약 줄 할당 수 옆 회색 "자동" 태그
  await page.goto(`/ko/software/${ids.sw}`)
  const auto = page.locator('.software-detail__summary .sd-kpi__auto')
  await expect(auto).toHaveText('자동')
  await expect(auto).toHaveAttribute('title', /^Google Workspace 연동 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
  await both(page, 'software-detail-1280')

  // 수정 창 — 연결 값이 차 있다
  await page.goto(`/ko/software/${ids.sw}?edit=1`)
  await expect(page.locator('.software-edit #sw-plan-seat-sku')).toHaveValue(`GOOGLE|${SKU()}`)
  await page.locator('.software-edit #sw-plan-seat-sku').scrollIntoViewIfNeeded()
  await both(page, 'software-edit-1280')
  expect(errors).toEqual([])
})

test('플랜을 더하면 — 수정 창의 칸은 사라지고 기본 플랜의 플랜 수정 칸에서 보인다', async ({ page }) => {
  const errors = watchErrors(page)
  await planNamed(page, ids.sw, `추가 ${tag}`, null)
  await page.goto(`/ko/software/${ids.sw}?edit=1`)
  await expect(page.locator('.software-edit form')).toBeVisible()
  await expect(page.locator('#sw-plan-seat-sku')).toHaveCount(0)
  await page.goto(`/ko/software/${ids.sw}?do=plan-edit&pid=${ids.def}`)
  await expect(page.locator('#plan-seat-sku')).toHaveValue(`GOOGLE|${SKU()}`)
  // 상세 "자동" 태그는 그대로
  await expect(page.locator('.software-detail__summary .sd-kpi__auto')).toHaveText('자동')
  expect(errors).toEqual([])
})
