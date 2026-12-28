import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-265 — 기존 클라우드 자산 연결 후보(03-flows 31 "연결 후보" · "연결", 03-decisions 13-313).
 * `E2E_CLOUD=1`(서버를 `CLOUD_PROVIDER=aws` 와 **빈 DB** 로 띄웠을 때만) 일 때 돈다. 판정 규칙 · 이력 · 권한은 DB 테스트 `tests/app/cloud-link.db.test.ts` 가 본다.
 * 자원 ID · 이름 · 계정 번호는 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r265/).
 */

const configured = process.env.E2E_CLOUD === '1'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
async function theme(page: Page, t: 'light' | 'dark') {
  await page.evaluate((x) => { document.documentElement.dataset.theme = x }, t)
  if (t === 'dark') await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

test('결과 화면 — 연결 후보 줄 · 체크 잠금 · 확인 창으로 연결 · 다른 자원(리뷰 R-265)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws · 빈 DB 일 때만')
  test.setTimeout(120_000)
  const errs = watchErrors(page)
  const tag = uniqueTag(4).toUpperCase().replace(/[^A-Z]/g, 'X')
  const c = db()
  let webId = ''
  try {
    const cl = await c.classification.create({ data: { name: '클라우드', code: `L${tag}`.slice(0, 6), level: 1 } })
    await c.attrDef.createMany({ data: [
      { classId: cl.id, key: 'provider', label: '제공자', type: 'select', options: ['AWS', 'GCP', 'Azure', '기타'], order: 0 },
      { classId: cl.id, key: 'cloud_account', label: '계정 ID', type: 'text', order: 1 },
      { classId: cl.id, key: 'region', label: '리전', type: 'text', order: 2 },
      { classId: cl.id, key: 'resource_id', label: '자원 ID', type: 'text', order: 3 },
    ] })
    const mk = (no: string, name: string, attrs: Record<string, string>) =>
      c.asset.create({ data: { assetNo: no, name, classId: cl.id, opStatus: 'IN_USE', attrs } })
    webId = (await mk('CL-2025-0123', 'web-01', { provider: 'AWS', region: 'ap-northeast-2' })).id
    await mk('CL-2025-0130', 'api', {})
    await mk('CL-2025-0131', 'api', {})
    await mk('CL-2025-0140', 'batch-07', { region: 'us-east-1' })
    const at = new Date()
    const r = (resourceId: string, name: string | null) => ({
      provider: 'AWS', resourceId, resourceType: 'ec2:instance', region: 'ap-northeast-2', accountId: '111122223333',
      tags: name ? { Name: name } : {}, arn: `arn:aws:ec2:ap-northeast-2:111122223333:instance/${resourceId}`, firstSeenAt: at, lastSeenAt: at,
    })
    await c.cloudResource.createMany({ data: [r('i-0a1b2c3d4e01', 'web-01'), r('i-0a1b2c3d4e02', 'api'), r('i-0a1b2c3d4e03', 'batch-07'), r('i-0a1b2c3d4e04', null)] })
    await c.cloudSyncRun.create({ data: { provider: 'AWS', ok: true, startedAt: at, resources: 4, added: 4, missing: 0, same: 0, errors: 0 } })
  } finally {
    await c.$disconnect()
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/assets/cloud')
  const counts = page.locator('.cloud-check__counts')
  await expect(counts).toContainText('새로 생김 3')
  await expect(counts.getByRole('link', { name: /연결 후보/ })).toHaveText('연결 후보 1')
  const rows = page.locator('.cloud-check__table tbody tr')
  await expect(rows).toHaveCount(4)
  const webRow = rows.filter({ hasText: 'i-0a1b2c3d4e01' })
  await expect(webRow.locator('.cloud-check__link')).toContainText('CL-2025-0123')
  await expect(webRow.getByRole('checkbox')).toBeDisabled()
  await expect(webRow.getByRole('checkbox')).toHaveAttribute('title', '연결 후보 확인 뒤 등록')
  await expect(rows.filter({ hasText: 'i-0a1b2c3d4e02' }).locator('.cloud-check__link')).toHaveText('이름 같은 자산 2건')
  await expect(rows.filter({ hasText: 'i-0a1b2c3d4e03' }).locator('.cloud-check__link')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '연결' })).toHaveCount(1)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'result-1280')
  await theme(page, 'dark')
  await shot(page, 'result-1280-dark')
  await theme(page, 'light')

  // 건수 줄 "연결 후보" → 후보 줄만
  await counts.getByRole('link', { name: /연결 후보/ }).click()
  await expect(page).toHaveURL(/link=1/)
  await expect(rows).toHaveCount(1)
  await shot(page, 'result-link-only-1280')

  // [연결] → 확인 창 · 세 줄
  await webRow.getByRole('button', { name: '연결' }).click()
  const dlg = page.getByRole('dialog', { name: '연결 확인 · web-01' })
  await expect(dlg).toBeVisible()
  await expect(dlg.locator('dd')).toHaveText(['web-01 = web-01', 'ap-northeast-2 = ap-northeast-2', '— = 111122223333'])
  await expect(dlg.getByRole('button', { name: '연결' })).toBeFocused()
  await shot(page, 'dialog-1280')
  await theme(page, 'dark')
  await shot(page, 'dialog-1280-dark')
  await theme(page, 'light')
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(dlg).toBeHidden()

  // 다른 자원 → 후보가 사라지고 체크 가능, 연결 후보 건수 없음
  await webRow.getByRole('button', { name: '연결' }).click()
  await dlg.getByRole('button', { name: '다른 자원' }).click()
  await expect(page.locator('.cloud-check [role="status"]')).not.toBeEmpty()
  await page.goto('/ko/assets/cloud')
  await expect(counts.getByRole('link', { name: /연결 후보/ })).toHaveCount(0)
  await expect(counts).toContainText('새로 생김 4')
  await expect(rows.filter({ hasText: 'i-0a1b2c3d4e01' }).getByRole('checkbox')).toBeEnabled()

  // 390px — 넘침 없음
  await page.setViewportSize({ width: 390, height: 900 })
  expect(await overflowsX(page)).toBe(false)

  // 다시 후보로 되돌린 뒤 연결 — 지운 거절 기록은 테스트 DB 에서만
  const c2 = db()
  try { await c2.cloudLinkDismiss.deleteMany({ where: { assetId: webId } }) } finally { await c2.$disconnect() }
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/assets/cloud')
  await rows.filter({ hasText: 'i-0a1b2c3d4e01' }).getByRole('button', { name: '연결' }).click()
  await dlg.getByRole('button', { name: '연결' }).click()
  await expect(page.locator('.cloud-check [role="status"]')).toContainText('CL-2025-0123')
  await expect(rows.filter({ hasText: 'i-0a1b2c3d4e01' })).toHaveCount(0)
  await shot(page, 'result-linked-1280')
  await page.goto(`/ko/assets/${webId}`)
  await expect(page.locator('main')).toContainText('i-0a1b2c3d4e01')
  expect(errs).toEqual([])
})
