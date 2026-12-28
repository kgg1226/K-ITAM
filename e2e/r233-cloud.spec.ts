import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { openToday, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-233 — 클라우드 자원 목록 매일 자동 대조(03-decisions 13-280 ④, 시안 cloud-assets-1217 1안).
 * ① 연동하지 않은 서버(기본 — `CLOUD_PROVIDER` 없음): 자산 ⋯ 메뉴 · 결과 화면(404) · 태그 · 오늘 할 일이 없고, 외부 연동 "AWS 읽기 연결" 줄(리뷰 R-288 에서 이름 바뀜)은 "연동 안 됨".
 * ② `E2E_CLOUD=1`(서버를 `CLOUD_PROVIDER=aws` 와 **빈 DB** 로 띄웠을 때만 — 결과 화면은 설치처 전체 목록이라 테스트가 넣은 자원만 보여야 한다):
 *    대조 결과를 DB 에 넣고 화면 모습 · 일괄 등록을 본다. 대조 자체(AWS 응답 · 서명 · 판정)는 DB 테스트 `tests/app/cloud.db.test.ts` 가 본다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r233/).
 */

const configured = process.env.E2E_CLOUD === '1'

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

test('연동하지 않은 설치처 — 메뉴 · 결과 화면 · 태그 · 오늘 할 일이 없고 외부 연동은 "연동 안 됨"(리뷰 R-233)', async ({ page }) => {
  test.skip(configured, '연동한 서버에서는 ② 가 본다')
  const errs = watchErrors(page)
  await page.goto('/ko/assets')
  await expect(page.getByRole('heading', { level: 1, name: '자산' })).toBeVisible()
  await expect(page.getByRole('link', { name: '클라우드 목록 대조' })).toHaveCount(0)
  const res = await page.goto('/ko/assets/cloud')
  expect(res?.status()).toBe(404)
  await page.goto('/ko')
  await openToday(page)
  await expect(page.locator('.today-card', { hasText: '클라우드 목록' })).toHaveCount(0)
  await page.goto('/ko/settings/admin/integrations')
  const row = page.locator('#integrations .settings__row', { hasText: 'AWS 읽기 연결' })
  await expect(row.locator('.tag--quiet', { hasText: '연동 안 됨' })).toBeVisible()
  expect(errs.filter((e) => !e.includes('404'))).toEqual([])
})

test('연동한 설치처 — 결과 화면 건수 · 새로 생김 일괄 등록 · 목록에 없음 태그 · 오늘 할 일 · 외부 연동 줄(리뷰 R-233)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws · 빈 DB 일 때만')
  test.setTimeout(120_000)
  const errs = watchErrors(page)
  const tag = uniqueTag(4).toUpperCase().replace(/[^A-Z]/g, 'X')
  const c = db()
  let missingId = ''
  try {
    const cl = await c.classification.create({ data: { name: '클라우드', code: `C${tag}`.slice(0, 6), level: 1 } })
    await c.attrDef.createMany({ data: [
      { classId: cl.id, key: 'resource_id', label: '자원 ID', type: 'text', order: 0 },
      { classId: cl.id, key: 'provider', label: '제공자', type: 'select', options: ['AWS', 'GCP', 'Azure', '기타'], order: 1 },
      { classId: cl.id, key: 'region', label: '리전', type: 'text', order: 2 },
      { classId: cl.id, key: 'environment', label: '환경', type: 'select', options: ['운영', '검증', '개발'], order: 3 },
    ] })
    const mk = (no: string, name: string, rid: string, env: string) => c.asset.create({ data: {
      assetNo: no, name, classId: cl.id, opStatus: 'IN_USE', attrs: { resource_id: rid, provider: 'AWS', region: 'ap-northeast-2', environment: env },
    } })
    await mk(`CL-2026-0012`, '주문 DB', 'db-orders-prod', '운영')
    await mk(`CL-2026-0013`, '검증 서버', 'i-0a1b2c3d4e5f', '검증')
    missingId = (await mk(`CL-2025-0031`, '로그 버킷', 'logs-archive-2025', '운영')).id
    const at = daysAgo(0)
    const r = (resourceId: string, resourceType: string, region: string, tags: Record<string, string>) => ({
      provider: 'AWS', resourceId, resourceType, region, accountId: '111122223333', tags,
      arn: resourceType === 's3:bucket' ? `arn:aws:s3:::${resourceId}` : `arn:aws:${resourceType.split(':')[0]}:${region}:111122223333:${resourceType.split(':')[1]}/${resourceId}`,
      firstSeenAt: at, lastSeenAt: at,
    })
    await c.cloudResource.createMany({ data: [
      r('db-orders-prod', 'rds:db', 'ap-northeast-2', { env: '운영' }),
      r('i-0a1b2c3d4e5f', 'ec2:instance', 'ap-northeast-2', { env: '검증' }),
      r('i-09f8e7d6c5b4', 'ec2:instance', 'ap-northeast-2', { env: '개발' }),
      r('analytics-raw', 's3:bucket', 'global', { env: '운영' }),
      r('batch-worker-02', 'lambda:function', 'ap-northeast-2', {}),
    ] })
    await c.cloudMissing.create({ data: { assetId: missingId, since: at } })
    await c.cloudSyncRun.create({ data: { provider: 'AWS', ok: true, startedAt: at, resources: 5, added: 3, missing: 1, same: 2, errors: 0 } })
  } finally {
    await c.$disconnect()
  }

  // 자산 ⋯ → 결과 화면
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/assets')
  await page.locator('.page-head .more > button').click()
  await page.getByRole('link', { name: '클라우드 목록 대조' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/cloud$/)
  const counts = page.locator('.cloud-check__counts')
  await expect(counts).toContainText('자동 대조')
  await expect(counts).toContainText('새로 생김 3')
  await expect(counts.locator('a.is-warn')).toHaveText('목록에 없음 1')
  await expect(counts).toContainText('그대로 2')
  await expect(counts).toContainText('오류 0')
  const rows = page.locator('.cloud-check__table tbody tr')
  await expect(rows).toHaveCount(3)
  await expect(page.locator('.cloud-check__table')).toContainText('태그 없음')
  await expect(page.locator('.cloud-check__table')).toContainText('서버')
  await expect(page.getByRole('button', { name: /^일괄 등록/ })).toBeDisabled()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'result-1280')

  // 두 개를 골라 일괄 등록 → 표에서 빠지고 자산이 생긴다
  await page.getByRole('checkbox', { name: 'i-09f8e7d6c5b4' }).check()
  await page.getByRole('checkbox', { name: 'analytics-raw' }).check()
  await expect(page.getByRole('button', { name: '일괄 등록 2' })).toBeEnabled()
  await shot(page, 'result-picked-1280')
  await page.getByRole('button', { name: '일괄 등록 2' }).click()
  await expect(page.locator('.cloud-check [role="status"]')).toHaveText('2개를 등록했습니다.')
  await expect(rows).toHaveCount(1)
  await expect(counts).toContainText('새로 생김 1')
  await page.goto(`/ko/assets?q=${encodeURIComponent('i-09f8e7d6c5b4')}`)
  await expect(page.locator('main tbody tr')).toHaveCount(1)

  // 목록에 없음 — 건수를 누르면 걸러진 목록, 태그 · 결과 문장
  await page.goto('/ko/assets/cloud')
  await page.locator('.cloud-check__counts a.is-warn').click()
  await expect(page).toHaveURL(/cloud=missing/)
  await expect(page.locator('main tbody tr')).toHaveCount(1)
  await expect(page.locator('main tbody .tag--late')).toHaveText('목록에 없음')
  await expect(page.locator('.filter-sentence')).toContainText('목록에 없음')
  await shot(page, 'list-missing-1280')
  await page.goto(`/ko/assets/${missingId}`)
  await expect(page.locator('.page-head .tag--late', { hasText: '목록에 없음' })).toBeVisible()
  await shot(page, 'detail-missing-1280')

  // 오늘 할 일 — 새로 생김 미등록 1 + 목록에 없음 1
  await page.goto('/ko')
  const today = page.locator('.today-card', { hasText: '클라우드 목록 확인' })
  await expect(today).toContainText('2')
  await expect(today).toHaveAttribute('href', '/ko/assets/cloud')
  await shot(page, 'dashboard-1280')

  // 외부 연동 — 정상 → 실패 3일째(주황) · 최고 관리자 오늘 할 일
  await page.goto('/ko/settings/admin/integrations')
  const row = page.locator('#integrations .settings__row', { hasText: 'AWS 읽기 연결' })
  await expect(row).toContainText('AWS')
  await expect(row).toContainText('자원 대조 · 20')
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await shot(page, 'integration-ok-1280')
  const c2 = db()
  try {
    await c2.cloudSyncRun.updateMany({ where: { ok: true }, data: { startedAt: daysAgo(4) } })
    await c2.cloudSyncRun.createMany({ data: [3, 2, 1].map((d) => ({ provider: 'AWS', ok: false, failReason: 'AUTH', startedAt: daysAgo(d) })) })
  } finally {
    await c2.$disconnect()
  }
  await page.reload()
  await expect(row.locator('.tag--late')).toHaveText('대조 실패 · 3일')
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await shot(page, 'integration-fail-1280')
  await page.goto('/ko/assets/cloud')
  await expect(page.locator('.cloud-check__counts .tag--late')).toContainText('대조 실패')

  // 390 · 어두운
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect(rows).toHaveCount(1)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'result-390-dark')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await shot(page, 'result-390')
  expect(errs).toEqual([])
})
