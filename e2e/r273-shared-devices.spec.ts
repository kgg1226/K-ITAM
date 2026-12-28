import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-273 — 공용 사무기기 · 분기 업무환경 보안 점검(03-flows 6 "공용 배정" · 13 비용 · 26 "업무환경 보안 점검 줄", 03-decisions 13-321, 2.4.7).
 * - 배정 창: 사용자 칸 맨 위 "공용", 고르면 "사용 조직" 칸(필수)
 * - 자산 목록: 사용자 열 "공용 · 조직"(조직은 보조색), 사용자 필터 값 "공용"
 * - 자산 상세: 사용자 카드 큰 글씨 "공용", 아래 사용 조직
 * - 비용 · 계약 하드웨어 카드 팀별: 사용 조직 줄 아래 들여 쓴 "공용"
 * - 정기 점검 분기 줄: 완료 창에 구분 × 대수(· 미수집 · 미준수) 표
 * 집계 규칙(폐기 · 연동 없음 · 기능 꺼짐 · 숨김)은 DB 테스트 `tests/app/workplace-check.db.test.ts` 가 본다.
 * 기능 "업무환경 보안 점검" 은 저장 api 로 켜고 끝에서 다시 끈다. 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r273/).
 * 미수집 · 미준수 열은 서버를 `ENDPOINT_PROVIDER` 와 함께 띄웠을 때만 있다 — 없으면 두 열 없이 본다.
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'workplace-check', on, reason: '테스트 — 업무환경 보안 점검' } })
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

test('관리자 — 공용 배정 · 목록 "공용 · 조직" · 팀별 비용 공용 줄 · 분기 업무환경 점검 완료 창 (R-273)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  const secured = Boolean(process.env.ENDPOINT_PROVIDER)
  const c = db()
  // 캡처는 이 테스트가 만든 공용 기기만 보여야 한다 — 지난 회차의 공용 기기 · 점검 기록을 먼저 치운다(이 테스트가 만든 것만)
  await c.asset.updateMany({ where: { assetNo: { startsWith: 'SD-' } }, data: { opStatus: 'DISPOSED', sharedOrgId: null } })
  await c.periodicCheck.deleteMany({ where: { task: 'WORKPLACE_REVIEW' } })
  const ids: Record<string, string> = {}
  let finance = ''
  try {
    finance = (await c.org.create({ data: { name: `재무팀 ${tag}` } })).id
    const design = (await c.org.create({ data: { name: `디자인팀 ${tag}` } })).id
    const nb = await c.classification.create({ data: { name: `노트북 ${tag}`, code: `N${letters()}`, level: 1 } })
    await c.attrDef.create({ data: { classId: nb.id, key: 'mdm', label: 'MDM 등록', type: 'boolean', order: 1 } })
    const office = await c.classification.create({ data: { name: `사무기기 ${tag}`, code: `O${letters()}`, level: 1 } })
    const mfp = await c.classification.create({ data: { name: '복합기', code: `M${letters()}`, level: 2, parentId: office.id } })
    const tv = await c.classification.create({ data: { name: '회의실 TV', code: `T${letters()}`, level: 2, parentId: office.id } })
    const rows = [
      { assetNo: `SD-${tag}-01`, name: '회의실 노트북', classId: nb.id, opStatus: 'IN_USE' as const, sharedOrgId: finance, purchasePrice: 1_450_000n },
      { assetNo: `SD-${tag}-02`, name: '교육장 노트북', classId: nb.id, opStatus: 'IN_USE' as const, sharedOrgId: finance, purchasePrice: 1_450_000n },
      { assetNo: `SD-${tag}-03`, name: '3층 복합기', classId: mfp.id, opStatus: 'IN_USE' as const, sharedOrgId: finance, purchasePrice: 2_300_000n },
      { assetNo: `SD-${tag}-04`, name: '대회의실 TV', classId: tv.id, opStatus: 'IN_USE' as const, sharedOrgId: design, purchasePrice: 980_000n },
      { assetNo: `SD-${tag}-05`, name: '접수대 노트북', classId: nb.id, purchasePrice: 1_450_000n },
    ]
    for (const r of rows) ids[r.assetNo] = (await c.asset.create({ data: r })).id
    if (secured) {
      // 미준수 1(암호화 꺼짐) · 미수집 1(값 없음)
      await c.endpointStatus.create({ data: { assetId: ids[`SD-${tag}-01`]!, provider: 'INTUNE', encrypted: false, compliant: true, collectedAt: new Date() } })
    }
  } finally {
    await c.$disconnect()
  }
  const target = ids[`SD-${tag}-05`]!

  // 배정 창 — 사용자 칸 맨 위 "공용", 고르면 사용 조직 칸이 나오고 비우면 배정 버튼이 막힌다
  await page.goto(`/ko/assets/${target}`)
  await theme(page, 'light', 1280)
  await page.getByRole('button', { name: '할당', exact: true }).first().click()
  // 받는 사람 칸은 검색형(13-362 · R-280) — 후보 맨 위 "공용"
  await page.locator('#holder').click()
  await expect(page.locator('.actions__panel [role="option"]').first()).toHaveText('공용')
  await page.locator('.actions__panel [role="option"][data-id="shared"]').click()
  const org = page.locator('select#shared-org')
  await expect(org).toBeVisible()
  const assign = page.locator('.actions__panel').getByRole('button', { name: '할당', exact: true })
  await expect(assign).toBeDisabled()
  await org.selectOption(finance)
  await expect(assign).toBeEnabled()
  await shot(page, 'assign-light-1280')
  await assign.click()
  // 상세 사용자 카드 — 큰 글씨 "공용", 아래 사용 조직
  await expect(page.locator('#kpi-holder').locator('xpath=..').locator('.asset-kpi__big')).toHaveText('공용')
  await expect(page.locator('#kpi-holder').locator('xpath=..').locator('.asset-kpi__sub')).toHaveText(`재무팀 ${tag}`)
  await shot(page, 'detail-light-1280')

  // 목록 — 사용자 필터 "공용" 은 공용 기기만, 사용자 열 "공용 · 조직"
  await page.goto(`/ko/assets?holderId=shared&q=SD-${tag}`)
  await theme(page, 'light', 1280)
  const listed = page.locator('tbody tr', { hasText: `SD-${tag}-` })
  await expect(listed).toHaveCount(5)
  await expect(page.locator('tbody tr', { hasText: `SD-${tag}-04` }).locator('.assets__shared-org')).toHaveText(`디자인팀 ${tag}`)
  await shot(page, 'list-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'list-dark-1280')

  // 비용 · 계약 하드웨어 카드 팀별 — 재무팀 줄 아래 들여 쓴 "공용"
  await page.goto('/ko/costs?tab=compare')
  await theme(page, 'light', 1280)
  const hw = page.locator('section[aria-labelledby="cost-hw-title"]')
  await hw.getByRole('tab', { name: '팀별' }).click()
  const fin = hw.locator('.cost-lines li', { hasText: `재무팀 ${tag}` })
  await expect(fin).toBeVisible()
  await expect(fin.locator('xpath=following-sibling::li[1]')).toHaveClass(/cost-lines__sub/)
  await expect(fin.locator('xpath=following-sibling::li[1]')).toContainText('공용')
  await hw.scrollIntoViewIfNeeded()
  await shot(page, 'cost-team-light-1280')

  // 정기 점검 분기 줄 — 기능을 켜야 줄이 있다
  await page.goto('/ko/settings/checks')
  await expect(page.locator('tr[data-task="WORKPLACE_REVIEW"]')).toHaveCount(0)
  await feature(page, true)
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="WORKPLACE_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('업무환경 보안 점검')
  await expect(row.getByRole('link', { name: /→/ })).toHaveCount(0)
  await shot(page, 'checks-light-1280')
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /업무환경 보안 점검 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  const table = dlg.locator('.log-review__auto-table')
  await expect(table.locator('caption')).toHaveText('공용 기기 현황(자동)')
  if (secured) {
    await expect(table.locator('thead th')).toHaveText(['구분', '대수', '보안 상태 미수집', '미준수'])
    await expect(table.locator('tbody tr')).toHaveText([/공용 PC\s*3\s*2\s*1/, /복합기\s*1\s*—\s*—/, /그 밖의 공용 기기\s*1\s*—\s*—/, /합계\s*5\s*2\s*1/])
    const fail = table.locator('tbody tr').nth(3).locator('a.is-warn')
    await expect(fail).toHaveText('1')
    await expect(fail).toHaveAttribute('target', '_blank')
    await expect(fail).toHaveAttribute('href', /holderId=shared.*security=fail|security=fail.*holderId=shared/)
  } else {
    await expect(table.locator('thead th')).toHaveText(['구분', '대수'])
    await expect(table.locator('tbody tr')).toHaveText([/공용 PC\s*3/, /복합기\s*1/, /그 밖의 공용 기기\s*1/, /합계\s*5/])
  }
  await expect(dlg.getByRole('radio', { name: '준수', exact: true })).toBeVisible()
  await expect(dlg.getByRole('radio', { name: '미준수 있음', exact: true })).toBeVisible()
  await shot(page, 'dialog-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'dialog-dark-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
  const c2 = db()
  try {
    const saved = await c2.periodicCheck.findFirstOrThrow({ where: { task: 'WORKPLACE_REVIEW' }, orderBy: { checkedAt: 'desc' } })
    expect(saved.counts).toEqual(secured
      ? { devices: 5, pcs: 3, printers: 1, others: 1, uncollected: 2, noncompliant: 1 }
      : { devices: 5, pcs: 3, printers: 1, others: 1, uncollected: null, noncompliant: null })
  } finally {
    await c2.$disconnect()
  }

  expect(errors.filter((e) => !e.includes('409'))).toEqual([])
})
