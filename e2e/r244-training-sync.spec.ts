// 리뷰 R-244 — 보안 교육 · 서약 자동 수집(03-flows 34 · 03-decisions 13-290).
// - 일반 설정 › 외부 연동 넷째 · 다섯째 줄 "보안 교육 이수" · "보안 서약" — 마지막 수집 · 수집 실패 n일(2일 넘으면 주황) · "등록되지 않은 이메일 n" 창
// - 정기 점검 "로그 점검" 줄 상태 뒤 "등록되지 않은 이메일 n"(처음 보인 지 30일 넘은 것만)
// - 임직원 상세 서약일 title "자동 수집 · Docusign · …", 정보 수정의 보안 서약 줄은 입력 칸 대신 날짜 글자
// 바깥 서비스는 부르지 않는다 — 실행 기록 · 등록되지 않은 이메일 · 자동 수집 서약 줄은 이 테스트가 DB 에 직접 넣고 끝에 지운다(자기 줄만).
// 서버를 `TRAINING_PROVIDER=xapi PLEDGE_PROVIDER=docusign` 로 띄우고 `E2E_SYNC_PROVIDERS=1` 일 때만 돈다(자격 값은 필요 없다 — 줄 표시만 본다).
// 기능 "보안 교육 · 서약 자동 수집" 은 저장 api 로 켜고 끝에서 다시 끈다. 이메일은 example.com, 이름은 지어낸 값.
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

test.skip(process.env.E2E_SYNC_PROVIDERS !== '1', '서버를 TRAINING_PROVIDER · PLEDGE_PROVIDER 로 띄웠을 때만(E2E_SYNC_PROVIDERS=1)')
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const DIR = 'docs/review/captures/r244'
const DAY = 86_400_000

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'training-sync', on, reason: '테스트 — 보안 교육 · 서약 자동 수집' } })
  expect(r.status()).toBe(200)
}

let tag = ''
let personId = ''
const made = { runs: [] as string[], unknown: [] as string[], pledges: [] as string[] }

test.beforeAll(async ({ browser }) => {
  tag = uniqueTag(5).toLowerCase()
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, true)
  const res = await page.request.post('/api/directory/people', { data: { email: `r244-${tag}@example.com`, name: '정다온', orgId: null, jobRoleId: null } })
  expect([200, 201]).toContain(res.status())
  personId = ((await res.json()) as { id: string }).id
  await page.close()

  const p = db()
  try {
    const now = Date.now()
    // 교육: 오늘 05:40 성공 · 등록되지 않은 이메일 둘(하나는 40일 전 처음 보임)
    // 서약: 4일 전 성공 뒤 3일 전부터 실패
    const runs = [
      { kind: 'TRAINING' as const, provider: 'XAPI' as const, startedAt: new Date(now - 60_000), ok: true, received: 12, matched: 10, added: 3, unknown: 2 },
      { kind: 'PLEDGE' as const, provider: 'DOCUSIGN' as const, startedAt: new Date(now - 4 * DAY), ok: true, received: 5, matched: 5, added: 1, unknown: 0 },
      { kind: 'PLEDGE' as const, provider: 'DOCUSIGN' as const, startedAt: new Date(now - 3 * DAY), ok: false, failReason: 'AUTH' },
      { kind: 'PLEDGE' as const, provider: 'DOCUSIGN' as const, startedAt: new Date(now - 2 * DAY), ok: false, failReason: 'AUTH' },
      { kind: 'PLEDGE' as const, provider: 'DOCUSIGN' as const, startedAt: new Date(now - 60_000), ok: false, failReason: 'AUTH' },
    ]
    for (const r of runs) made.runs.push((await p.trainingSyncRun.create({ data: r })).id)
    for (const [email, first, count] of [[`old-${tag}@example.com`, now - 40 * DAY, 3], [`new-${tag}@example.com`, now - 2 * DAY, 1]] as const) {
      made.unknown.push((await p.trainingSyncUnknown.create({ data: { kind: 'TRAINING', email, firstSeenAt: new Date(first), count } })).id)
    }
    made.pledges.push((await p.securityPledge.create({
      data: {
        personId, signedOn: new Date(`${new Date(now + 9 * 3600_000).toISOString().slice(0, 10)}T00:00:00Z`),
        source: 'SYNC', provider: 'DOCUSIGN', externalId: `env-${tag}:1`, createdBy: 'system', createdAt: new Date(now - 60_000),
      },
    })).id)
  } finally {
    await p.$disconnect()
  }
})

test.afterAll(async ({ browser }) => {
  const p = db()
  try {
    await p.trainingSyncRun.deleteMany({ where: { id: { in: made.runs } } })
    await p.trainingSyncUnknown.deleteMany({ where: { id: { in: made.unknown } } })
    await p.securityPledge.deleteMany({ where: { id: { in: made.pledges } } })
  } finally {
    await p.$disconnect()
  }
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

for (const [w, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light']] as const) {
  test(`r244 외부 연동 두 줄 · 등록되지 않은 이메일 창 ${w} ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: w, height: 900 })
    const errs = watchErrors(page)
    await page.goto('/ko/settings/admin/integrations')
    const training = page.locator('#sync-training')
    const pledge = page.locator('#sync-pledge')
    await expect(training).toContainText('보안 교육 이수')
    await expect(training).toContainText('xAPI')
    await expect(training).toContainText(/마지막 수집 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/)
    await expect(pledge).toContainText('Docusign')
    const fail = pledge.locator('.tag', { hasText: '수집 실패 · 3일' })
    await expect(fail).toHaveClass(/tag--late/)
    const open = training.getByRole('button', { name: /등록되지 않은 이메일/ })
    // 이 테스트가 넣은 둘 — 다른 테스트가 남긴 줄이 있으면 더 많을 수 있다
    expect(Number(await open.locator('.sync-unknown__count').textContent())).toBeGreaterThanOrEqual(2)
    expect(await open.locator('.sync-unknown__count').evaluate((e) => getComputedStyle(e).color)).not.toBe(await open.evaluate((e) => getComputedStyle(e).color))
    // 테마는 쿠키로 정한다 — 어두운 캡처는 화면을 다 그린 뒤 문서의 테마 값을 바꿔 찍는다(r288 과 같다)
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    }
    await page.locator('#integrations').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${DIR}/integrations-${w}-${theme}.png`, fullPage: true })

    await open.click()
    const dlg = page.getByRole('dialog', { name: '보안 교육 이수 · 등록되지 않은 이메일' })
    await expect(dlg).toBeVisible()
    const cell = dlg.locator(`td[title="old-${tag}@example.com"]`)
    await expect(cell).toBeVisible()
    await expect(cell).not.toContainText(`old-${tag}`)
    await page.screenshot({ path: `${DIR}/unknown-${w}-${theme}.png` })
    await dlg.getByRole('button', { name: '닫기' }).click()
    await expect(dlg).toBeHidden()
    await expect(open).toBeFocused()
    expect(errs).toEqual([])
  })
}

test('r244 정기 점검 로그 점검 줄 — 30일 넘은 등록되지 않은 이메일 수', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const errs = watchErrors(page)
  await page.goto('/ko/settings/checks')
  const row = page.locator('tr[data-task="LOG_REVIEW"]')
  await expect(row).toContainText('등록되지 않은 이메일')
  const n = row.locator('.checks__counts-warn')
  expect(Number(await n.textContent())).toBeGreaterThanOrEqual(1)
  await row.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${DIR}/checks-1280-light.png` })
  expect(errs).toEqual([])
})

test('r244 임직원 상세 — 서약일 출처 title, 정보 수정은 입력 칸 대신 날짜 글자', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const errs = watchErrors(page)
  await page.goto(`/ko/people/${personId}`)
  const sec = page.locator('.person__meta .person__sec').nth(0)
  await expect(sec.locator('[title^="자동 수집 · Docusign · "]')).toBeVisible()
  await page.getByRole('link', { name: '정보 수정' }).click()
  await expect(page.locator('#person-edit-pledge-day')).toHaveCount(0)
  await expect(page.locator('.person-action__synced')).toHaveAttribute('title', /^자동 수집 · Docusign · /)
  await page.screenshot({ path: `${DIR}/person-edit-1280-light.png`, fullPage: true })
  expect(errs).toEqual([])
})
