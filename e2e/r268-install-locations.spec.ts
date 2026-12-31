import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-268 — 설치 위치 목록 · 연 1회 설치 위치 현행화(03-flows 26 "설치 위치 목록 · 설치 위치 현행화 줄", 03-decisions 13-316).
 * - 설정 "설치 위치" 탭: 이름 · 보호구역 · 자산 수(누르면 거른 자산 목록), 추가 · 수정 · 삭제(자산이 남으면 잠김)
 * - 자산 수정 칸: 설치 위치가 목록 선택 칸
 * - 자산 목록 필터 줄 끝: "설치 위치" 선택 칸(위치 · 위치 미지정)
 * - 정기 점검 연 1회 줄: 완료 창에 위치별 대수 표(자동)
 * 저장 규칙(이름 변경 전파 · 합침 · 목록 밖 값 거절)은 DB 테스트 `tests/app/install-location.db.test.ts` 가 본다.
 * 기능 "설치 위치 현행화" 는 저장 api 로 켜고 끝에서 다시 끈다. 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r268/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const KEY = 'install_location'

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'location-review', on, reason: '테스트 — 설치 위치' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  if (t === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('관리자 — 설치 위치 목록 · 자산 칸 · 목록 필터 · 연 1회 현행화 (R-268)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const main = `본사 전산실 ${tag}`
  const branch = `물류센터 통신실 ${tag}`
  const c = db()
  // 캡처는 이 테스트가 만든 줄만 보여야 한다 — 지난 회차의 점검 기록을 먼저 지운다(이 업무만)
  await c.periodicCheck.deleteMany({ where: { task: 'INSTALL_LOCATION_REVIEW' } })
  let srvId = ''
  try {
    const srv = await c.classification.create({ data: { name: `서버 ${tag}`, code: `S${letters()}`, level: 1 } })
    srvId = srv.id
    await c.attrDef.create({ data: { classId: srv.id, key: KEY, label: '설치 위치', type: 'text' } })
  } finally {
    await c.$disconnect()
  }

  // 위치 추가 — 머리 주 버튼 → 칸
  await page.goto('/ko/settings/locations')
  await theme(page, 'light', 1280)
  await page.getByRole('link', { name: '위치 추가' }).click()
  await expect(page).toHaveURL(/\?new=1/)
  const add = page.getByRole('form', { name: '위치 추가' })
  await add.getByLabel('이름').fill(main)
  await add.getByRole('checkbox', { name: '보호구역' }).check()
  await add.getByRole('button', { name: '저장' }).click()
  await expect(page.locator(`tr[data-location="${main}"]`)).toBeVisible()
  await page.getByRole('link', { name: '위치 추가' }).click()
  await page.getByRole('form', { name: '위치 추가' }).getByLabel('이름').fill(branch)
  await page.getByRole('form', { name: '위치 추가' }).getByRole('button', { name: '저장' }).click()
  await expect(page.locator(`tr[data-location="${branch}"]`)).toBeVisible()

  // 자산 — 이 테스트가 만든 분류에. 둘은 본사, 하나는 빈 값(위치 미지정)
  const c2 = db()
  const ids: string[] = []
  try {
    for (const [no, name, v] of [['01', '웹 서버', main], ['02', 'DB 서버', main], ['03', '백업 서버', '']] as const) {
      const a = await c2.asset.create({ data: { assetNo: `SRV-${tag}-${no}`, name, classId: srvId, attrs: v ? { [KEY]: v } : {} } })
      ids.push(a.id)
    }
  } finally {
    await c2.$disconnect()
  }

  await page.goto('/ko/settings/locations')
  const mainRow = page.locator(`tr[data-location="${main}"]`)
  await expect(page.getByRole('tab', { name: '설치 위치' }).or(page.getByRole('link', { name: '설치 위치', exact: true }))).toBeVisible()
  await expect(page.locator('.locations__table thead th').first()).toHaveText('이름')
  await expect(mainRow.locator('td').nth(1)).toHaveText('보호구역')
  await expect(mainRow.locator('td.num a')).toHaveText('2')
  // 자산이 남은 위치는 지울 수 없다
  const del = mainRow.getByRole('button', { name: '삭제' })
  await expect(del).toBeDisabled()
  await expect(del).toHaveAttribute('title', '자산이 남아 있어 삭제할 수 없습니다')
  await shot(page, 'list-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'list-dark-1280')

  // 수정 — 줄 아래 칸. 이름을 바꾸면 자산 값도 바뀐다
  await page.goto('/ko/settings/locations')
  await theme(page, 'light', 1280)
  await mainRow.getByRole('link', { name: '수정' }).click()
  const edit = page.getByRole('form', { name: `${main} 수정` })
  await expect(edit).toBeVisible()
  await shot(page, 'edit-light-1280')
  const renamed = `본사 서버실 ${tag}`
  await edit.getByLabel('이름').fill(renamed)
  await edit.getByRole('button', { name: '저장' }).click()
  await expect(page.locator(`tr[data-location="${renamed}"] td.num a`)).toHaveText('2')

  // 자산 수정 칸 — 설치 위치는 선택 칸
  await page.goto(`/ko/assets/${ids[2]}/edit`)
  const sel = page.getByRole('combobox', { name: '설치 위치' })
  await expect(sel).toBeVisible()
  await expect(sel.locator('option', { hasText: renamed })).toHaveCount(1)
  await shot(page, 'asset-edit-light-1280')

  // 자산 목록 — 필터 줄 끝 선택 칸, 자산 수 링크가 거른 목록
  await page.goto('/ko/settings/locations')
  await page.locator(`tr[data-location="${renamed}"] td.num a`).click()
  await expect(page).toHaveURL(/location=/)
  const filter = page.getByRole('combobox', { name: '설치 위치' })
  await expect(filter.locator('option:checked')).toHaveText(renamed)
  await expect(filter.locator('option').last()).toHaveText('위치 미지정')
  await expect(page.getByRole('row', { name: new RegExp(`SRV-${tag}-0[12]`) })).toHaveCount(2)
  await shot(page, 'asset-filter-light-1280')
  await page.goto('/ko/assets?location=none')
  await expect(page.getByRole('row', { name: new RegExp(`SRV-${tag}-03`) })).toHaveCount(1)
  await expect(page.getByRole('row', { name: new RegExp(`SRV-${tag}-01`) })).toHaveCount(0)

  // 정기 점검 연 1회 줄 — 기능이 꺼지면 없고, 켜면 완료 창에 위치별 대수 표
  await page.goto('/ko/settings/checks')
  await expect(page.locator('tr[data-task="INSTALL_LOCATION_REVIEW"]')).toHaveCount(0)
  await feature(page, true)
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="INSTALL_LOCATION_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('설치 위치 현행화')
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /설치 위치 현행화 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  const table = dlg.locator('.log-review__auto-table')
  await expect(table.locator('thead th')).toHaveText(['설치 위치', '보호구역', '대수'])
  await expect(table.locator('tbody tr', { hasText: renamed }).locator('td').nth(2)).toHaveText('2')
  await expect(table.locator('tbody tr').last().locator('td').first()).toHaveText('위치 미지정')
  // 위치 미지정 n ≥ 1 이면 거른 자산 목록 링크(03-flows 26)
  await expect(table.locator('tbody tr').last().getByRole('link', { name: '위치 미지정' })).toHaveAttribute('href', /\/ko\/assets\?location=none$/)
  await shot(page, 'check-dialog-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'check-dialog-dark-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
  await expect(row).toContainText(/위치 \d+ · 위치 미지정 \d+/)
  await theme(page, 'light', 1280)
  await shot(page, 'check-done-light-1280')

  expect(errors).toEqual([])
})
