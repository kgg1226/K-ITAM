import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-288 ② — 클라우드 사용료 화면(03-flows 38 · 03-decisions 13-342 · 13-344, 기준 그림 cloud-bill-1222).
 * ① 연동하지 않은 서버(기본): 계약 등록에 "연동 계정" 칸이 없다.
 * ② `E2E_CLOUD=1`(서버를 `CLOUD_PROVIDER=aws` · `DATA_ENCRYPTION_KEY` 와 함께 띄웠을 때만): 수집 결과를 DB 에 넣고
 *    계약 상세 "자동 반영" · "자동" · "추정" 태그, 연동 계정 칸, 목록 "연결할 계약 없음", 외부 연동 "AWS 읽기 연결" 줄과 접근 키 창을 본다.
 *    AWS 응답 · 반영 판정 · 암호화는 DB 테스트 `tests/app/cloud-bill.db.test.ts` 가 본다. 이 컨테이너는 AWS 로 나갈 수 없어
 *    키 저장은 "연결을 확인하지 못함" 길만 화면으로 보고, 저장된 상태는 DB 에 넣어 본다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r288/). 계정 번호 · 별칭 · 키는 지어낸 값이다.
 */

const configured = process.env.E2E_CLOUD === '1'
const ACC = '111122223333'
const ACC2 = '444455556666'

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
async function both(page: Page, name: string) {
  await shot(page, name)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await shot(page, `${name}-dark`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
}

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const ago = (h: number) => new Date(Date.now() - h * 3_600_000)
/** 이번 달 · 지난달 YYYY-MM(KST) */
function periods(): { now: string; last: string } {
  const k = new Date(Date.now() + 9 * 3_600_000)
  const y = k.getUTCFullYear()
  const m = k.getUTCMonth() + 1
  const p = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}`
  return { now: p(y, m), last: m === 1 ? p(y - 1, 12) : p(y, m - 1) }
}

test('연동하지 않은 설치처 — 계약 등록에 "연동 계정" 칸이 없다(리뷰 R-288)', async ({ page }) => {
  test.skip(configured, '연동한 서버에서는 ② 가 본다')
  await page.goto('/ko/contracts/new')
  await page.locator('#cycle').selectOption('MONTHLY')
  await expect(page.locator('#cloudAccount')).toHaveCount(0)
})

test('연동한 설치처 — 계약 자동 반영 · 연동 계정 칸 · 연결할 계약 없음 · AWS 읽기 연결 줄 · 접근 키 창(리뷰 R-288)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws · DATA_ENCRYPTION_KEY 일 때만')
  test.setTimeout(180_000)
  const errs = watchErrors(page)
  const { now, last } = periods()
  const year = now.slice(0, 4)
  const c = db()
  let contractId = ''
  try {
    // 앞 실행이 남긴 연결 · 자격을 푼다(다시 돌려도 같은 상태에서 시작)
    await c.contract.updateMany({ where: { cloudAccountId: { in: [ACC, ACC2] } }, data: { cloudAccountId: null } })
    await c.cloudCredential.deleteMany({})
    await c.cloudSyncRun.deleteMany({ where: { kind: 'BILL' } })
    await c.cloudAccount.deleteMany({ where: { accountId: { in: [ACC, ACC2] } } })
    await c.cloudAccount.createMany({ data: [
      { provider: 'AWS', accountId: ACC, alias: 'Example Prod', firstSeenAt: ago(48), lastSeenAt: ago(3) },
      { provider: 'AWS', accountId: ACC2, alias: null, firstSeenAt: ago(48), lastSeenAt: ago(3) },
    ] })
    await c.cloudSyncRun.createMany({ data: [
      { provider: 'AWS', kind: 'RESOURCES', ok: true, startedAt: ago(4) },
      { provider: 'AWS', kind: 'BILL', ok: true, startedAt: ago(3) },
    ] })

    // 월간 계약(USD) — 화면이 쓰는 API 로 만든다. 대상은 자산 하나
    const asset = await c.asset.create({ data: { assetNo: `CB-E2E-${uniqueTag(6)}`, name: '예시 클라우드 계정' } })
    const res = await page.request.post('/api/cost/contracts', { data: {
      name: `클라우드 사용료 ${uniqueTag(4)}`, vendor: 'Example Cloud', cycle: 'MONTHLY', amount: '1000', currency: 'USD',
      fxAuto: false, fxRate: '1400', startDate: `${year}-01-01`, endDate: `${year}-12-31`, renewDate: null, autoRenew: false,
      cloudAccountId: ACC, assetIds: [asset.id],
    } })
    expect(res.status(), await res.text()).toBe(201)
    contractId = ((await res.json()) as { id: string }).id
    // 수집이 넣은 지난달(자동) · 이번 달 추정
    await c.costAccrual.updateMany({ where: { contractId, period: last }, data: { amountKrw: 1_798_300, autoAt: ago(3) } })
    await c.cloudBill.deleteMany({ where: { accountId: ACC } })
    await c.cloudBill.createMany({ data: [
      { provider: 'AWS', accountId: ACC, period: last, amount: '1284.50', currency: 'USD', estimated: false, fetchedAt: ago(3) },
      { provider: 'AWS', accountId: ACC, period: now, amount: '903.22', currency: 'USD', estimated: true, fetchedAt: ago(3) },
    ] })
  } finally {
    await c.$disconnect()
  }

  // 계약 상세 — 머리 아래 "자동 반영 · AWS …3333", 지난달 칸 "자동", 이번 달 칸 "$903.22 추정"
  await page.goto(`/ko/contracts/${contractId}`)
  await expect(page.locator('.contract__auto .tag--quiet')).toHaveText('자동 반영 · AWS …3333')
  await expect(page.locator('.contract__auto .tag')).toHaveAttribute('title', /^마지막 수집 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
  const lastCell = page.locator('.accruals__cell', { hasText: `${last.replace('-', '/')}` }).first()
  await expect(lastCell.locator('.tag--quiet')).toHaveText('자동')
  const nowCell = page.locator('.accruals__cell', { hasText: `${now.replace('-', '/')}` }).first()
  await expect(nowCell.locator('.accruals__estimate')).toContainText('903.22')
  await expect(nowCell.locator('.accruals__estimate .tag--quiet')).toHaveText('추정')
  await page.locator('.accruals__estimate').scrollIntoViewIfNeeded()
  await both(page, 'contract-detail-1280')

  // 대시보드 월간 비용 카드 — 큰 숫자는 그대로, 보조 줄 아래 "클라우드 사용료 $903.22 [추정]"(누르면 월간 계약)
  await page.goto('/ko')
  const est = page.locator('.info-month__cloud')
  await expect(est.locator('a')).toContainText('클라우드 사용료 $903.22')
  await expect(est.locator('a')).toHaveAttribute('href', '/ko/contracts?cycle=MONTHLY')
  await expect(est.locator('.tag--quiet')).toHaveText('추정')
  await page.locator('.info-card--month').scrollIntoViewIfNeeded()
  await both(page, 'dashboard-1280')

  // 수정 — "연동 계정" 칸: 자기 계정은 고를 수 있고, 별칭 없는 계정은 "AWS …6666"
  await page.goto(`/ko/contracts/${contractId}/edit`)
  const pick = page.locator('#cloudAccount')
  await expect(pick).toHaveValue(ACC)
  await expect(pick.locator('option')).toHaveText(['연결 안 함', 'Example Prod · …3333', 'AWS …6666'])
  await expect(pick.locator(`option[value="${ACC2}"]`)).toHaveAttribute('title', ACC2)
  // 월간이 아니면 칸이 사라진다
  await page.locator('#cycle').selectOption('ANNUAL')
  await expect(pick).toHaveCount(0)
  await page.locator('#cycle').selectOption('MONTHLY')
  await expect(page.locator('#cloudAccount')).toBeVisible()
  await page.locator('#cloudAccount').scrollIntoViewIfNeeded()
  await both(page, 'contract-edit-1280')

  // 새 계약 — 이미 연결된 계정은 비활성 · 이유는 title
  await page.goto('/ko/contracts/new')
  await page.locator('#cycle').selectOption('MONTHLY')
  const taken = page.locator(`#cloudAccount option[value="${ACC}"]`)
  await expect(taken).toBeDisabled()
  await expect(taken).toHaveAttribute('title', new RegExp(`^${ACC} · 클라우드 사용료 .+에 연결됨$`))

  // 목록 — 필터 줄 오른쪽 "연결할 계약 없음 · 계정 1개", 누르면 월간 필터
  await page.goto('/ko/contracts')
  const unlinked = page.locator('.filter-bar__end a')
  await expect(unlinked).toHaveText('연결할 계약 없음 · 계정 1개')
  await shot(page, 'contract-list-1280')
  await unlinked.click()
  await expect(page).toHaveURL(/\/ko\/contracts\?cycle=MONTHLY$/)

  // 외부 연동 — "AWS 읽기 연결" · 작은 글자 두 갈래 · 같은 줄 아래 "연결할 계약 없음"
  await page.goto('/ko/settings/admin/integrations')
  const row = page.locator('#integrations .settings__row', { hasText: 'AWS 읽기 연결' })
  await expect(row.locator('.integration-sub').first()).toContainText(/자원 대조 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/)
  await expect(row.locator('.integration-sub').first()).toContainText(/청구액 수집 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/)
  await expect(row).toContainText('연결할 계약 없음 · 계정 1개')
  await expect(row.locator('.integration-sub__part.is-warn')).toHaveCount(0)
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await both(page, 'integration-nokey-1280')

  // ⋯ [접근 키 입력] — 가린 입력 · 입력하는 동안만 보기 버튼 · 연결 확인 실패면 저장하지 않고 붉은 한 줄
  await row.getByRole('button', { name: '접근 키 메뉴' }).click()
  await row.getByRole('button', { name: '접근 키 입력' }).click()
  const dlg = page.getByRole('dialog', { name: 'AWS 접근 키 입력' })
  await expect(dlg).toBeVisible()
  const secret = dlg.locator('input[autocomplete="new-password"]')
  await expect(secret).toHaveAttribute('type', 'password')
  await expect(dlg.getByRole('button', { name: '비밀 접근 키 보기' })).toHaveCount(0)
  await dlg.getByLabel('접근 키 ID').fill('AKIAEXAMPLEKEY0AB12')
  await secret.fill('exampleSecretNotReal/abcdefghijklmnop0123')
  const eye = dlg.getByRole('button', { name: '비밀 접근 키 보기' })
  await expect(eye).toHaveAttribute('aria-pressed', 'false')
  await eye.click()
  await expect(secret).toHaveAttribute('type', 'text')
  await eye.click()
  await expect(secret).toHaveAttribute('type', 'password')
  await dlg.getByLabel('변경 사유').fill('사내 서버 설치처 연결')
  await both(page, 'key-input-1280')
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg.locator('.field-error')).toHaveText('연결을 확인하지 못했습니다. 접근 키와 권한을 확인하십시오.', { timeout: 60_000 })
  await both(page, 'key-input-fail-1280')
  await dlg.getByRole('button', { name: '취소' }).click()
  const c2 = db()
  try {
    expect(await c2.cloudCredential.count()).toBe(0)
    // 저장된 상태(일부 권한 없음) — 연결 확인이 되는 키는 이 환경에 없어 DB 에 넣는다. 암호문은 열지 않는 자리 값
    const me = await c2.user.findFirst({ where: { role: 'SUPERADMIN' }, select: { id: true } })
    await c2.cloudCredential.create({ data: {
      provider: 'AWS', sealed: 'v1.placeholder', keyIdTail: 'AB12', savedAt: ago(1), savedBy: me?.id ?? null, missing: ['ce:GetCostAndUsage'],
    } })
  } finally {
    await c2.$disconnect()
  }

  // 저장 뒤 — 회색 "접근 키 ····AB12"(title 저장 날짜 · 사람), 청구액 수집 갈래는 주황 "권한 없음"(권한 이름은 title)
  await page.reload()
  await expect(row.locator('.tag--quiet', { hasText: '접근 키' })).toHaveText('접근 키 ····AB12')
  await expect(row.locator('.tag--quiet', { hasText: '접근 키' })).toHaveAttribute('title', /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2} 저장 · .+$/)
  const denied = row.locator('.integration-sub__part.is-warn')
  await expect(denied).toHaveText('청구액 수집 · 권한 없음')
  await expect(denied).toHaveAttribute('title', '빠진 권한: ce:GetCostAndUsage')
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await both(page, 'integration-key-1280')

  // ⋯ [키 변경] · [키 삭제] — 삭제는 "자동 수집이 멈춤" 한 줄 · 변경 사유 필수
  await row.getByRole('button', { name: '접근 키 메뉴' }).click()
  await expect(row.getByRole('button', { name: '키 변경' })).toBeVisible()
  await row.getByRole('button', { name: '키 삭제' }).click()
  const del = page.getByRole('dialog', { name: 'AWS 접근 키 삭제' })
  await expect(del).toContainText('자동 수집이 멈춤')
  await del.getByRole('button', { name: '삭제' }).click()
  await expect(del.locator('.field-error')).toHaveText('변경 사유를 입력하십시오.')
  await del.getByLabel('변경 사유').fill('키 교체 전 정리')
  await both(page, 'key-delete-1280')
  await del.getByRole('button', { name: '삭제' }).click()
  await expect(del).toBeHidden()
  await expect(row.locator('.tag--quiet', { hasText: '접근 키' })).toHaveCount(0)

  // 수집 실패 — 마지막 청구액 수집이 실패했고 지난달 확정분이 없으면: 줄은 주황 "청구액 수집 · 실패", 계약 상세는 주황 태그 · 지난달 칸 "수집 실패"
  const c3 = db()
  try {
    await c3.cloudBill.deleteMany({ where: { accountId: ACC, period: last } })
    await c3.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'BILL', ok: false, failReason: 'HTTP', startedAt: ago(1) } })
  } finally {
    await c3.$disconnect()
  }
  await page.reload()
  await expect(row.locator('.integration-sub__part.is-warn')).toHaveText('청구액 수집 · 실패')
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await both(page, 'integration-fail-1280')
  await page.goto(`/ko/contracts/${contractId}`)
  await expect(page.locator('.contract__auto .tag--late')).toHaveText('자동 반영 · AWS …3333')
  await expect(lastCell.locator('.tag--late')).toHaveText('수집 실패')
  await page.locator('.accruals').scrollIntoViewIfNeeded()
  await both(page, 'contract-detail-fail-1280')

  // 390 — 넘치지 않음
  await page.goto('/ko/settings/admin/integrations')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  expect(await overflowsX(page)).toBe(false)
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await shot(page, 'integration-390')
  expect(errs.filter((e) => !e.includes('400'))).toEqual([])
})
