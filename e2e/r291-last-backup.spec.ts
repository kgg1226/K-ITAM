import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-291 — 핵심 자산 복구 계획의 "마지막 백업" 줄(03-flows 40 · 기준 그림 recovery-plan-1220).
 * ① 연동하지 않은 서버(기본): 자원 ID 가 있는 핵심 자산이어도 줄이 없다.
 * ② `E2E_CLOUD=1`(서버를 `CLOUD_PROVIDER=aws` 로 띄웠을 때만): 수집 결과를 DB 에 넣고 값 · 주황 · 출처 title, 권한 없음이면 줄이 없고
 *    외부 연동 "AWS 읽기 연결" 줄에 "백업 조회 · 권한 없음". AWS 응답 · 서명 · 넘김 판정은 DB 테스트 recovery-backup.db 가 본다
 *    (이 컨테이너는 AWS 로 나갈 수 없다). 캡처는 `SHOT_DIR` 이 있을 때만. 계정 번호 · ARN 은 지어낸 값, 이름은 지어낸 이름.
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const configured = process.env.E2E_CLOUD === '1'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'recovery-plan', on, reason: '테스트 — 마지막 백업 줄' } })
  expect(r.status()).toBe(200)
}

/** 가용성 3 직무의 사람에게 할당해 핵심 자산을 만들고 복구 계획(4시간 · 데이터 1일)을 적는다 */
async function coreAsset(page: Page, tag: string, resourceId: string): Promise<string> {
  const role = `정산 운영 ${tag}`
  expect((await page.request.post('/api/directory/job-roles', { data: { name: role, cia: { c: 2, i: 2, a: 3 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const person = await page.request.post('/api/directory/people', {
    data: { email: `e2e-r291-${tag.toLowerCase()}@example.com`, name: `윤채원 ${tag}`, orgId: null, jobRoleId: roles.find((r) => r.name === role)!.id },
  })
  const personId = ((await person.json()) as { id: string }).id
  const blank = { serial: null, classId: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  const made = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `정산 서버 ${tag}`, attrs: { resource_id: resourceId } } })
  expect(made.status()).toBe(201)
  const id = ((await made.json()) as { id: string }).id
  expect((await page.request.post(`/api/lifecycle/assets/${id}/action`, { data: { action: 'ASSIGN', holderId: personId } })).ok()).toBe(true)
  expect((await page.request.put(`/api/lifecycle/assets/${id}/recovery`, { data: { version: null, rto: 'H4', rpo: 'D1', alternative: null, ownerId: null, attachmentId: null } })).status()).toBe(204)
  return id
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('연동하지 않은 설치처 — 자원 ID 가 있어도 마지막 백업 줄이 없다(리뷰 R-291)', async ({ page }) => {
  test.skip(configured, '연동한 서버에서는 ② 가 본다')
  await feature(page, true)
  const id = await coreAsset(page, uniqueTag(5), `i-e2e${uniqueTag(6).toLowerCase()}`)
  await page.goto(`/ko/assets/${id}`)
  await expect(page.locator('section.asset-recovery dt')).toHaveText(['복구 목표', '대체 수단', '복구 담당', '절차 문서', '최근 테스트'])
})

test('연동한 설치처 — 마지막 백업 값 · 주황 · 출처, 권한 없음이면 줄 없음 · 외부 연동 갈래(리뷰 R-291)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws 일 때만')
  test.setTimeout(180_000)
  const errs = watchErrors(page)
  await feature(page, true)
  const tag = uniqueTag(5)
  const fresh = `i-e2efresh${tag.toLowerCase()}`
  const old = `i-e2eold${tag.toLowerCase()}`
  const freshId = await coreAsset(page, tag, fresh)
  const oldId = await coreAsset(page, `${tag}b`, old)
  const arn = (r: string) => `arn:aws:ec2:ap-northeast-2:111122223333:instance/${r}`
  const c = db()
  try {
    const now = new Date()
    for (const r of [fresh, old]) {
      await c.cloudResource.upsert({
        where: { provider_resourceId: { provider: 'AWS', resourceId: r } },
        create: { provider: 'AWS', resourceId: r, arn: arn(r), resourceType: 'ec2:instance', region: 'ap-northeast-2', accountId: '111122223333', firstSeenAt: now, lastSeenAt: now },
        update: {},
      })
    }
    await c.cloudBackup.createMany({ data: [
      { provider: 'AWS', resourceArn: arn(fresh), lastBackupAt: new Date(Date.now() - 3 * 3_600_000), fetchedAt: now },
      { provider: 'AWS', resourceArn: arn(old), lastBackupAt: new Date(Date.now() - 3 * 86_400_000), fetchedAt: now },
    ] })
    await c.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'BACKUP', startedAt: now, ok: true, resources: 2 } })

    // 허용(1일) 안 — 색 없음, 출처 title
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/assets/${freshId}`)
    const sec = page.locator('section.asset-recovery')
    await expect(sec.locator('dt')).toHaveText(['복구 목표', '대체 수단', '복구 담당', '절차 문서', '최근 테스트', '마지막 백업'])
    const dd = sec.locator('dd').nth(5)
    await expect(dd).toHaveAttribute('title', /^AWS Backup · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2} 받음$/)
    await expect(dd.locator('.asset-recovery__warn')).toHaveCount(0)
    await expect(dd).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
    await shot(page, 'r291-backup-ok-light-1280')

    // 허용 밖 — 값만 주황
    await page.goto(`/ko/assets/${oldId}`)
    await expect(sec.locator('dd').nth(5).locator('.asset-recovery__warn')).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
    await shot(page, 'r291-backup-over-light-1280')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    await shot(page, 'r291-backup-over-dark-1280')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page.setViewportSize({ width: 390, height: 900 })
    await page.goto(`/ko/assets/${oldId}`)
    expect(await overflowsX(page), '자산 상세 390px 가로 넘침').toBe(false)
    await shot(page, 'r291-backup-over-light-390')

    // 권한 없음 — 줄 없음, 외부 연동 "백업 조회 · 권한 없음"
    await c.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'BACKUP', startedAt: new Date(Date.now() + 1000), ok: false, failReason: 'AUTH' } })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/assets/${oldId}`)
    await expect(sec.locator('dt')).toHaveCount(5)
    await page.goto('/ko/settings/admin/integrations')
    const part = page.locator('#integrations .integration-sub__part', { hasText: '백업 조회' })
    await expect(part).toHaveText('백업 조회 · 권한 없음')
    await expect(part).toHaveClass(/is-warn/)
    await expect(part).toHaveAttribute('title', '빠진 권한: backup:ListProtectedResources')
    await page.locator('#integrations').scrollIntoViewIfNeeded()
    await shot(page, 'r291-integrations-denied-light-1280')
  } finally {
    // 다음 실행 · 다른 테스트가 같은 상태에서 시작하게 — 이 테스트가 넣은 수집 줄만 지운다
    await c.cloudSyncRun.deleteMany({ where: { kind: 'BACKUP' } })
    await c.cloudBackup.deleteMany({ where: { resourceArn: { in: [arn(fresh), arn(old)] } } })
    await c.cloudResource.deleteMany({ where: { resourceId: { in: [fresh, old] } } })
    await c.$disconnect()
  }
  expect(errs).toEqual([])
})
