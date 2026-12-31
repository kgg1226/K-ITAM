// 리뷰 R-316 — 외부 연동 "Microsoft" 줄 하나(03-decisions 13-383 ③, screens 관리자 설정 › 외부 연동, 결정 보드 Q98 1안 그림).
// Microsoft 연결 정보 하나를 넣으면 갈래 넷(PC 관리 · 시트 · 임직원 · 등록되지 않은 앱)이 같은 연결로 각자 "마지막 수집" 을 보인다.
// 바깥 서비스는 부르지 않는다(가짜 Graph 대신 기존 e2e 방식) — 연결 정보 · 각 작업의 성공 실행 기록은 이 테스트가 DB 에 직접 넣는다.
// 연결 정보의 `sealed` 는 화면이 쓰지 않는 자리라 지어낸 글자를 넣는다(서버가 열지 못하면 로그 한 줄 뒤 "다른 앱 등록 없음"으로 본다).
// PC 관리 갈래는 서버를 `ENDPOINT_PROVIDER=intune`(INTUNE_* 는 비움)으로 띄우고 E2E_ENDPOINT=1 일 때만 — 아니면 따로 있던 줄을 그대로 본다.
// 끝에 자기 줄만 지우고 기능을 되돌린다(변경 이력은 지울 수 없는 표라 남는다).
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, watchErrors } from './helpers'

test.describe.configure({ mode: 'serial' })

const intune = process.env.E2E_ENDPOINT === '1'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const ago = (min: number) => new Date(Date.now() - min * 60_000)
const made = { seat: [] as string[], people: [] as string[], unlisted: [] as string[], endpoint: [] as string[], conn: false }

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
async function feature(page: Page, id: string, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id, on, reason: '테스트 — Microsoft 줄 하나' } })
  return r.status()
}

test.beforeAll(async ({ browser }) => {
  const c = db()
  try {
    // 이미 Microsoft 연결 정보가 있는 DB 면 건드리지 않는다 — 넣은 것만 지운다
    if (!(await c.seatSyncConnection.findUnique({ where: { provider: 'MICROSOFT' } }))) {
      await c.seatSyncConnection.create({ data: { provider: 'MICROSOFT', sealed: 'e2e-not-a-real-seal', hint: 'ab12', savedAt: ago(60), savedBy: null, missing: [] } })
      made.conn = true
    }
    made.seat.push((await c.seatSyncRun.create({ data: { provider: 'MICROSOFT', startedAt: ago(30), finishedAt: ago(30), ok: true, users: 40, assigned: 4, released: 1 } })).id)
    made.people.push((await c.peopleSyncRun.create({ data: { provider: 'MICROSOFT', startedAt: ago(35), finishedAt: ago(35), ok: true, users: 40, created: 2 } })).id)
    made.unlisted.push((await c.unlistedAppRun.create({ data: { provider: 'MICROSOFT', at: ago(25), ok: true, apps: 3 } })).id)
    if (intune) made.endpoint.push((await c.endpointCollectRun.create({ data: { provider: 'INTUNE', startedAt: ago(20), ok: true, devices: 5, matched: 5 } })).id)
    await c.appSetting.update({ where: { id: 1 }, data: { peopleSyncConfirmedAt: new Date() } })
  } finally {
    await c.$disconnect()
  }
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  expect(await feature(page, 'seat-sync', true)).toBe(200)
  expect(await feature(page, 'people-sync', true)).toBe(200)
  expect(await feature(page, 'unlisted-apps', true)).toBe(200)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, 'unlisted-apps', false)
  await feature(page, 'people-sync', false)
  await feature(page, 'seat-sync', false)
  await page.close()
  const c = db()
  try {
    await c.seatSyncRun.deleteMany({ where: { id: { in: made.seat } } })
    await c.peopleSyncRun.deleteMany({ where: { id: { in: made.people } } })
    await c.unlistedAppRun.deleteMany({ where: { id: { in: made.unlisted } } })
    await c.endpointCollectRun.deleteMany({ where: { id: { in: made.endpoint } } })
    if (made.conn) await c.seatSyncConnection.deleteMany({ where: { provider: 'MICROSOFT' } })
  } finally {
    await c.$disconnect()
  }
})

test('Microsoft 줄 하나 — 연결 정보 한 번, 갈래가 함께 "마지막 수집"(R-316)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/settings/admin/integrations')
  const ms = page.locator('#seat-microsoft')
  await expect(ms.locator('.settings__label')).toHaveText('Microsoft')
  await expect(ms).toContainText('Intune · Microsoft 365')
  await expect(ms.locator('.tag', { hasText: '····ab12' })).toBeVisible()
  // 머리 줄에는 상태 태그가 없다(연결됨) — 수집 결과는 갈래가 보인다
  await expect(ms.locator('.integration-row .tag', { hasText: '연동 안 됨' })).toHaveCount(0)

  const when = String.raw`\d{4}/\d{2}/\d{2} \d{2}:\d{2}`
  const branches = ms.locator('.integration-branches')
  await expect(branches.locator('#ms-seat')).toHaveText(new RegExp(`^시트 · 마지막 수집 ${when} · 할당 4 · 해제 1$`))
  await expect(branches.locator('#people-sync')).toHaveText(new RegExp(`^임직원 · 마지막 수집 ${when} · 등록 2`))
  await expect(branches.locator('#ms-unlisted')).toHaveText(new RegExp(`^등록되지 않은 앱 · 마지막 수집 ${when}$`))
  // 주황은 오류에만 — 모두 성공이라 주황 갈래가 없다
  await expect(branches.locator('.is-warn')).toHaveCount(0)
  // 줄 순서 — Microsoft → Google Workspace, 업무 도구 줄 아래 "임직원 수집" 한 줄은 없다(Microsoft 갈래로 들어감)
  const ids = await page.locator('#integrations .settings__row[id]').evaluateAll((xs) => xs.map((x) => x.id))
  expect(ids.indexOf('seat-microsoft')).toBeLessThan(ids.indexOf('seat-google'))
  await expect(page.locator('#integrations > #people-sync')).toHaveCount(0)

  if (intune) {
    // PC 관리는 이 줄의 갈래 — 따로 있던 "PC 관리 프로그램" 줄은 없다
    await expect(branches.locator('#ms-pc')).toHaveText(new RegExp(`^PC 관리 · 마지막 수집 ${when}$`))
    // 다른 앱 등록 사용 여부는 갈래에 보이지 않는다 — ⋯ 항목 이름으로만(13-383 ③ 보충)
    await expect(branches.locator('#ms-pc')).not.toContainText('다른 앱 등록')
    await expect(page.locator('#integrations .settings__label', { hasText: 'PC 관리 프로그램' })).toHaveCount(0)
  } else {
    await expect(branches.locator('#ms-pc')).toHaveCount(0)
    await expect(page.locator('#integrations .settings__label', { hasText: 'PC 관리 프로그램' })).toHaveCount(1)
  }
  await ms.scrollIntoViewIfNeeded()
  await shot(page, 'integrations-1280')

  // ⋯ — 연결 정보 변경 · 삭제, Intune 이 이 값을 쓰면 [Intune 다른 앱 등록]
  await ms.getByRole('button', { name: 'Microsoft 연결 정보 메뉴' }).click()
  await expect(ms.getByRole('button', { name: '연결 정보 변경' })).toBeVisible()
  await expect(ms.getByRole('button', { name: '연결 정보 삭제' })).toBeVisible()
  // 삭제 창 한 줄 — Intune 이 화면 값을 쓰면 PC 관리 수집도 멈춘다(13-383 ③ 보충). 열어 보고 [취소]
  await ms.getByRole('button', { name: '연결 정보 삭제' }).click()
  const del = page.getByRole('dialog', { name: 'Microsoft 연결 정보 삭제' })
  await expect(del.locator('.field-warn')).toHaveText(intune ? /^자동 반영 · PC 관리 수집이 멈춤( · Intune 다른 앱 등록도 삭제)?$/ : '자동 반영이 멈춤')
  await del.getByRole('button', { name: '취소' }).click()
  await ms.getByRole('button', { name: 'Microsoft 연결 정보 메뉴' }).click()
  const other = ms.getByRole('button', { name: 'Intune 다른 앱 등록' })
  if (!intune) {
    await expect(other).toHaveCount(0)
  } else if (await other.isEnabled()) {
    // 같은 창 조각 — 칸 셋과 변경 사유, 암호는 가린 입력. 사유 없이 저장하면 막힌다
    await other.click()
    const dlg = page.getByRole('dialog', { name: 'Intune 다른 앱 등록 입력' })
    await expect(dlg.getByLabel('테넌트 ID')).toBeVisible()
    await expect(dlg.getByLabel('클라이언트 암호', { exact: true })).toHaveAttribute('type', 'password')
    await shot(page, 'intune-dialog-1280')
    await dlg.getByRole('button', { name: '저장' }).click()
    await expect(dlg.getByRole('alert')).toHaveText('변경 사유를 입력하십시오.')
    await dlg.getByRole('button', { name: '취소' }).click()
  }
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('갈래 실패 — 이어진 날수, 2일 넘으면 주황(R-316)', async ({ page }) => {
  const c = db()
  try {
    // 등록되지 않은 앱 수집이 사흘째 실패 — 첫 실패부터 센다
    // 앞 테스트의 성공 기록(30분 전)은 지우고 닷새 전 성공 하나를 둔다
    await c.unlistedAppRun.deleteMany({ where: { id: made.unlisted[0] } })
    for (const d of [3, 1]) made.unlisted.push((await c.unlistedAppRun.create({ data: { provider: 'MICROSOFT', at: ago(d * 1440 + 5), ok: false, failReason: 'AUTH' } })).id)
    made.unlisted.push((await c.unlistedAppRun.create({ data: { provider: 'MICROSOFT', at: ago(5 * 1440), ok: true } })).id)
  } finally {
    await c.$disconnect()
  }
  await page.goto('/ko/settings/admin/integrations')
  const branch = page.locator('#seat-microsoft #ms-unlisted')
  await expect(branch).toHaveText(/^등록되지 않은 앱 · 수집 실패 · 3일$/)
  await expect(branch.locator('.is-warn')).toHaveCount(1)
  await expect(branch.locator('.is-warn')).toHaveAttribute('title', /^마지막 수집 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
})
