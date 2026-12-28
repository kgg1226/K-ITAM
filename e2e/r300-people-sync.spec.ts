// 리뷰 R-300 — 임직원 자동 반영 화면(03-flows 14-3 · 03-decisions 13-357 · screens 임직원 · 관리자 설정 기능 · 외부 연동).
// - 꺼짐: 상태 선택 칸에 "확인 필요" 값이 없고, 자동으로 들어온 사람에게도 "자동" 태그가 없다
// - 처음 켤 때: 기능 탭에서 "임직원 자동 반영" 을 누르면 등록 예정 확인 창 — 연결 정보가 없으면 주황 한 줄 · [등록] 꺼짐
// - 켜짐: "확인 필요" 값 · 이유 태그 셋 · [대상 아님](확인 창 없이 지움 · 결과 한 줄) · 외부 연동 "대상 아님 n개" 창 [복원] ·
//   상세 "자동" 태그 title · 변경 이력 "자동 수집 · 입사 n명" 접힌 줄
// 바깥 서비스는 부르지 않는다 — 자동 등록한 사람 · 확인 필요 줄 · 실행 기록 · 자동 수집 이력은 이 테스트가 DB 에 직접 넣는다.
// 확인 창의 등록 예정 목록(캡처용)은 미리보기 응답을 테스트가 흉내 낸다. 이메일은 example.com, 이름은 지어낸 값.
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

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
async function feature(page: Page, id: string, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id, on, reason: '테스트 — 임직원 자동 반영' } })
  return r.status()
}
async function confirmed(at: Date | null) {
  const c = db()
  try { await c.appSetting.update({ where: { id: 1 }, data: { peopleSyncConfirmedAt: at } }) } finally { await c.$disconnect() }
}

let tag = ''
const ids = { org: '', jiwoo: '', serin: '', seojun: '', harin: '' }
const made = { people: [] as string[], runs: [] as string[] }
const email = (n: string) => `${n}-${tag}@example.com`

test.beforeAll(async () => {
  tag = uniqueTag(5).toLowerCase()
  const c = db()
  try {
    const now = new Date()
    // 조직도 스스로 만든다 — 시드만 넣은 DB 에는 조직이 없다(리뷰 R-311)
    ids.org = (await c.org.create({ data: { name: `예시 연동팀 ${tag}` } })).id
    const mk = async (name: string, e: string, data: Record<string, unknown>) => {
      const p = await c.person.create({ data: { name, email: e, ...data } })
      made.people.push(p.id)
      return p.id
    }
    ids.jiwoo = await mk('한지우', email('jiwoo'), { syncCreatedAt: now, orgId: ids.org, title: '선임' })
    ids.serin = await mk('오세린', email('serin'), { syncCreatedAt: now })
    ids.seojun = await mk('문서준', email('seojun'), { status: 'LEFT', retainUntil: new Date('2027-12-01') })
    ids.harin = await mk('강하린', email('harin'), { syncCreatedAt: now, orgId: ids.org })
    await c.peopleSyncCheck.create({ data: { personId: ids.jiwoo, reason: 'SUSPENDED', provider: 'GOOGLE', since: now } })
    await c.peopleSyncCheck.create({ data: { personId: ids.seojun, reason: 'LEFT_ACTIVE', provider: 'GOOGLE', since: now } })
    made.runs.push((await c.peopleSyncRun.create({ data: { provider: 'GOOGLE', startedAt: now, finishedAt: now, ok: true, users: 42, created: 3, flagged: 2 } })).id)
    for (const id of [ids.jiwoo, ids.serin, ids.harin]) {
      const p = await c.person.findUniqueOrThrow({ where: { id } })
      await c.changeLog.create({
        data: { entity: 'person', entityId: id, type: 'PERSON_CREATE', label: `${p.name} <${p.email}>`, action: 'CREATE', after: { name: p.name, via: 'sync' }, actorId: null, source: 'collect' },
      })
    }
  } finally {
    await c.$disconnect()
  }
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, 'people-sync', false)
  await feature(page, 'seat-sync', false)
  await page.close()
  const c = db()
  try {
    await c.peopleSyncExcluded.deleteMany({ where: { email: { contains: tag } } })
    await c.peopleSyncCheck.deleteMany({ where: { personId: { in: made.people } } })
    await c.peopleSyncRun.deleteMany({ where: { id: { in: made.runs } } })
    await c.person.deleteMany({ where: { id: { in: made.people } } })
    await c.org.deleteMany({ where: { id: ids.org } })
    await c.appSetting.update({ where: { id: 1 }, data: { peopleSyncConfirmedAt: null } })
  } finally {
    await c.$disconnect()
  }
})

test('꺼짐 — "확인 필요" 값 · "자동" 태그가 없다', async ({ page }) => {
  const errors = watchErrors(page)
  await feature(page, 'people-sync', false)
  await page.goto('/ko/people')
  await expect(page.locator('#status option[value="CHECK"]')).toHaveCount(0)
  await page.goto(`/ko/people/${ids.serin}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('오세린')
  await expect(page.locator('.page-head').getByText('자동', { exact: true })).toHaveCount(0)
  // 기능 주소는 404
  expect((await page.request.post('/api/directory/people-sync/exclude', { data: { id: ids.serin } })).status()).toBe(404)
  expect(errors).toEqual([])
})

test('처음 켤 때 — 등록 예정 확인 창, 연결 정보가 없으면 [등록] 꺼짐 · 바로 켜기는 400', async ({ page }) => {
  const errors = watchErrors(page)
  await confirmed(null)
  expect(await feature(page, 'seat-sync', true)).toBe(200)
  expect(await feature(page, 'people-sync', true)).toBe(400)
  await page.goto('/ko/settings/admin/features')
  await page.getByRole('checkbox', { name: '임직원 자동 반영' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading')).toHaveText('임직원 자동 반영을 켭니다')
  await expect(dialog.getByText('업무 도구 연결 정보가 없어 켤 수 없습니다.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '등록' })).toBeDisabled()
  await dialog.getByRole('button', { name: '취소' }).click()

  // 캡처 — 등록 예정 목록이 있는 모습(미리보기 응답만 흉내 낸다. 저장은 하지 않는다)
  await page.route('**/api/directory/people-sync-setup', (r) => r.request().method() === 'GET'
    ? r.fulfill({ json: { state: 'OK', create: 42, noOrg: 3, names: [
      { name: '김나래', orgName: '영업팀' }, { name: '류하늘', orgName: '개발팀' }, { name: '서지안', orgName: null },
      { name: '윤태오', orgName: '개발팀' }, { name: '장예린', orgName: '경영지원팀' },
    ], more: 37 } })
    : r.continue())
  await page.getByRole('checkbox', { name: '임직원 자동 반영' }).click()
  await expect(dialog.getByText('등록 예정 42명 · 조직 없음 3명')).toBeVisible()
  await expect(dialog.getByText('외 37명')).toBeVisible()
  await expect(dialog.getByRole('link', { name: '목록 다운로드' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '등록' })).toBeEnabled()
  await dialog.getByLabel('변경 사유').fill('입사자 자동 등록')
  await both(page, 'first-enable')
  await dialog.getByRole('button', { name: '취소' }).click()
  expect(errors).toEqual([])
})

test('켜짐 — 확인 필요 값 · 이유 태그 · [대상 아님] · 자동 태그 · 외부 연동 줄 · 접힌 이력', async ({ page }) => {
  const errors = watchErrors(page)
  await confirmed(new Date())
  expect(await feature(page, 'people-sync', true)).toBe(200)

  await page.goto('/ko/people?status=CHECK')
  await expect(page.locator('#status')).toHaveValue('CHECK')
  const row = (name: string) => page.locator('tbody tr').filter({ has: page.getByRole('link', { name, exact: true }) })
  await expect(row('한지우').getByText('공급자에서 정지')).toBeVisible()
  await expect(row('한지우').getByRole('link', { name: '퇴사 처리' })).toHaveAttribute('href', new RegExp(`/people/${ids.jiwoo}\\?do=leave$`))
  await expect(row('오세린').getByText('조직 없음')).toBeVisible()
  await expect(row('문서준').getByText('퇴사자 계정 활성')).toBeVisible()
  await expect(row('강하린')).toHaveCount(0)
  await expect(row('오세린').locator('td').first()).toHaveAttribute('title', /회사 계정 연결 · 처음 등록 \d{4}\/\d{2}\/\d{2}/)
  // 줄 끝 버튼은 최대 둘(13-357 ⑧) — 처리 버튼 하나 + [대상 아님], [휴직] 은 줄 ⋯ 메뉴. 버튼 칸은 오른쪽 고정
  await expect(row('한지우').getByRole('button', { name: '대상 아님' })).toBeVisible()
  await expect(row('한지우').getByRole('button', { name: '휴직' })).toHaveCount(0)
  await expect(row('문서준').getByRole('link', { name: '퇴사 처리' })).toHaveCount(0)
  await expect(row('문서준').getByRole('button', { name: '대상 아님' })).toBeVisible()
  await expect(row('오세린').locator('td.people__actions--check')).toHaveCSS('position', 'sticky')
  await row('오세린').getByRole('button', { name: '오세린 임직원 더 보기' }).click()
  await expect(row('오세린').getByRole('button', { name: '휴직' })).toBeVisible()
  await row('오세린').getByRole('button', { name: '오세린 임직원 더 보기' }).click()
  await row('한지우').scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, -200))
  await both(page, 'people-check')
  // 390px — 버튼 둘과 ⋯ 가 모두 보인다(표는 가로로 넘기고 버튼 칸은 고정)
  await page.setViewportSize({ width: 390, height: 844 })
  await row('한지우').scrollIntoViewIfNeeded()
  for (const b of [row('한지우').getByRole('link', { name: '퇴사 처리' }), row('한지우').getByRole('button', { name: '대상 아님' }), row('한지우').getByRole('button', { name: '한지우 임직원 더 보기' })]) {
    await expect(b).toBeInViewport()
  }
  await both(page, 'people-check-390')
  await page.setViewportSize({ width: 1280, height: 720 })

  // [대상 아님] — 자동 등록 · 기록 없는 사람은 확인 창 없이 지우고 결과 한 줄(13-357 ⑦)
  await row('오세린').getByRole('button', { name: '대상 아님' }).click()
  await expect(page.getByText('대상 아님으로 두었습니다.')).toBeVisible()
  await expect(row('오세린')).toHaveCount(0)
  // 직접 등록한 퇴사자 — 사람은 남고 그 확인 줄만 숨긴다
  await row('문서준').getByRole('button', { name: '대상 아님' }).click()
  await expect(row('문서준')).toHaveCount(0)
  await page.goto(`/ko/people/${ids.seojun}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('문서준')

  // 상세 "자동" 태그 — title 에 처음 등록한 날. ⋯ 메뉴의 [대상 아님] 도 같은 동작(확인 필요 줄이 있는 사람만)
  await page.goto(`/ko/people/${ids.harin}`)
  await page.locator('.page-head').getByRole('button', { name: '더 보기' }).click()
  await expect(page.locator('.page-head').getByRole('button', { name: '대상 아님' })).toHaveCount(0)
  await page.goto(`/ko/people/${ids.jiwoo}`)
  const auto = page.locator('.page-head').getByText('자동', { exact: true })
  await expect(auto).toBeVisible()
  await expect(auto).toHaveAttribute('title', /^회사 계정 연결 · 처음 등록 \d{4}\/\d{2}\/\d{2}$/)
  await both(page, 'detail-auto')
  await page.locator('.page-head').getByRole('button', { name: '더 보기' }).click()
  await page.locator('.page-head').getByRole('button', { name: '대상 아님' }).click()
  await expect(page).toHaveURL(/\/ko\/people\?status=CHECK$/)
  await expect(row('한지우')).toHaveCount(0)

  // 외부 연동 — 업무 도구 줄 아래 한 줄 · "대상 아님 3개"(지운 둘 · 숨긴 하나) 창 [복원]
  await page.goto('/ko/settings/admin/integrations')
  const line = page.locator('#people-sync')
  await expect(line).toContainText(/임직원 수집 · 마지막 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2} · 등록 3/)
  await line.getByRole('button', { name: '대상 아님 3개' }).click()
  const dlg = page.getByRole('dialog', { name: '대상 아님' })
  await expect(dlg.getByRole('cell', { name: '오세린' })).toBeVisible()
  await expect(dlg.getByRole('cell', { name: '문서준' })).toBeVisible()
  await expect(dlg.getByRole('cell', { name: email('serin') })).toHaveCount(0)
  await line.scrollIntoViewIfNeeded()
  await both(page, 'excluded-dialog')
  await dlg.locator('tr').filter({ hasText: '문서준' }).getByRole('button', { name: '복원' }).click()
  await expect(line.getByRole('button', { name: '대상 아님 2개' })).toBeVisible()
  await expect(dlg.getByRole('cell', { name: '문서준' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // 변경 이력 — 자동 수집 등록은 하루 한 줄
  await page.goto('/ko/settings/changes')
  const fold = page.locator('.changes__fold summary').filter({ hasText: /자동 수집 · 입사 \d+명/ })
  await expect(fold.first()).toBeVisible()
  await fold.first().click()
  await fold.first().scrollIntoViewIfNeeded()
  await both(page, 'changes-fold')
  expect(errors).toEqual([])
})
