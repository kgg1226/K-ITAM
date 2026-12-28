import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-271 — 외부 공개 서버(03-flows 42 · 26, 03-decisions 13-319, 기준 그림 public-servers-1222 1안).
 * - 클라우드 밖 서버: 매일 도메인 확인이 올린 "외부 공개 후보" 를 목록 둘째 줄에서 확인 · 아님 → 태그 · 상세 근거 줄 · 이력
 * - 클라우드 서버: 매일 판정(`cloud_exposure`)을 자원 ID 로 맞춰 태그 · 관리 포트 주황
 * - 목록 "표시" 칸 · "공개 후보 n" 링크, 정기 점검 분기 "공개 서버 점검" 줄 · 완료 창 표
 * 후보 · 판정은 서버 작업(도메인 확인 · 클라우드 대조)이 만들므로 테스트는 그 결과 줄을 DB 에 넣는다 — 판정 자체(AWS 응답 · 규칙)는
 * DB 테스트 `tests/app/public-servers.db.test.ts` 가 본다. 기능 "외부 공개 서버" 는 저장 api 로 켜고 끝에서 다시 끈다.
 * IP 는 문서용 대역(198.51.100.x · 203.0.113.x), 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r271/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'public-servers', on, reason: '테스트 — 외부 공개 서버' } })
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

test('관리자 — 후보 확인 · 아님, 태그 · 근거 줄, 표시 칸, 공개 서버 점검 줄 (R-271)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const ip = `198.51.100.${10 + Math.floor(Math.random() * 200)}`
  const ip2 = `198.51.100.${Math.floor(Math.random() * 9) + 1}`
  const c = db()
  // 캡처는 이 테스트가 만든 줄만 보여야 한다 — 지난 회차가 남긴 이 테스트의 후보 · 판정 줄을 먼저 지운다(이 테스트가 만든 이름만)
  await c.publicCandidate.deleteMany({ where: { asset: { OR: [{ name: { startsWith: '메일 중계 서버 ' } }, { name: { startsWith: '사내 위키 ' } }] } } })
  await c.cloudExposure.deleteMany({ where: { resourceId: { startsWith: 'i-0e2e' } } })
  let mailId = ''
  let relayId = ''
  let webId = ''
  try {
    const cl = await c.classification.create({ data: { name: `서버 ${tag}`, code: `S${tag}`.slice(0, 6).toUpperCase(), level: 1 } })
    await c.attrDef.createMany({ data: [
      { classId: cl.id, key: 'mgmt_ip', label: '관리 IP', type: 'text', order: 0 },
      { classId: cl.id, key: 'resource_id', label: '자원 ID', type: 'text', order: 1 },
    ] })
    const mk = (no: string, name: string, attrs: Record<string, string>) =>
      c.asset.create({ data: { assetNo: `${no}-${tag}`, name: `${name} ${tag}`, classId: cl.id, opStatus: 'IN_USE', attrs } })
    mailId = (await mk('SV', '메일 중계 서버', { mgmt_ip: ip })).id
    relayId = (await mk('SV2', '사내 위키', { mgmt_ip: ip2 })).id
    webId = (await mk('CL', '웹 서버', { mgmt_ip: '10.0.0.5' })).id
    // 매일 도메인 확인이 남기는 대기 후보 두 줄
    await c.publicCandidate.createMany({ data: [
      { assetId: mailId, ip, state: 'PENDING', foundAt: new Date() },
      { assetId: relayId, ip: ip2, state: 'PENDING', foundAt: new Date() },
    ] })
  } finally {
    await c.$disconnect()
  }
  const listUrl = `/ko/assets?q=${encodeURIComponent(tag)}`

  // 기능이 꺼져 있으면 표시 칸 · 후보 줄 · api 가 없다
  await feature(page, false)
  await page.goto(listUrl)
  await expect(page.locator('#mark')).toHaveCount(0)
  await expect(page.locator('.public-candidate')).toHaveCount(0)
  expect((await page.request.post(`/api/lifecycle/assets/${mailId}/public-candidate`, { data: { ip, decision: 'CONFIRM' } })).status()).toBe(404)

  await feature(page, true)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(listUrl)
  await expect(page.locator('#mark option')).toHaveText(['전체', '외부 공개'])
  await expect(page.locator('.assets__mark-pending')).toContainText('공개 후보')
  const mailRow = page.locator('tbody tr', { hasText: `메일 중계 서버 ${tag}` })
  await expect(mailRow.locator('.public-candidate__text')).toHaveText(`외부 공개 후보 · ${ip}`)
  await expect(mailRow.getByRole('button', { name: '확인' })).toBeVisible()
  await expect(mailRow.getByRole('button', { name: '아님' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'list-candidate-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'list-candidate-dark-1280')
  await page.goto(listUrl)
  await theme(page, 'light', 390)
  await shot(page, 'list-candidate-light-390')

  // "공개 후보 n" → mark=candidate
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(listUrl)
  await page.locator('.assets__mark-pending').click()
  await expect(page).toHaveURL(/mark=candidate/)
  await expect(page.locator('.filter-sentence')).toContainText('공개 후보')

  // 확인 → 태그, 줄 사라짐 · 아님 → 줄만 사라짐
  await page.goto(listUrl)
  await mailRow.getByRole('button', { name: '확인' }).click()
  await expect(mailRow.locator('.public-candidate')).toHaveCount(0)
  await expect(mailRow.locator('.tag', { hasText: '외부 공개' })).toBeVisible()
  await expect(mailRow.locator('.tag', { hasText: '외부 공개' })).toHaveAttribute('title', '사람이 확인함')
  const wikiRow = page.locator('tbody tr', { hasText: `사내 위키 ${tag}` })
  await wikiRow.getByRole('button', { name: '아님' }).click()
  await expect(wikiRow.locator('.public-candidate')).toHaveCount(0)
  await expect(wikiRow.locator('.tag', { hasText: '외부 공개' })).toHaveCount(0)
  // 이미 답한 후보 — 충돌
  expect((await page.request.post(`/api/lifecycle/assets/${relayId}/public-candidate`, { data: { ip: ip2, decision: 'CONFIRM' } })).status()).toBe(409)

  // 표시: 외부 공개
  await page.goto(`${listUrl}&mark=public`)
  await expect(page.locator('#mark')).toHaveValue('public')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('.filter-sentence')).toContainText('외부 공개')
  await shot(page, 'list-public-light-1280')

  // 상세 — 머리 태그 · 근거 줄 · 이력
  await page.goto(`/ko/assets/${mailId}`)
  await expect(page.locator('.page-head .tag', { hasText: '외부 공개' })).toBeVisible()
  const line = page.locator('dd.asset-page__public')
  await expect(line).toContainText(ip)
  await expect(line).toContainText('확인')
  await expect(line).toHaveAttribute('title', '도메인 확인 후보를 사람이 확인')
  await expect(page.locator('dt', { hasText: '외부 공개' })).toBeVisible()
  await expect(page.getByText('외부 공개 후보', { exact: false }).first()).toBeVisible()
  await shot(page, 'detail-confirmed-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'detail-confirmed-dark-1280')

  // 클라우드 판정 — 관리 포트가 모든 주소에 열린 서버는 주황 태그 · 포트 주황(판정 줄은 매일 대조가 쓴다 — 테스트는 결과만 넣는다)
  const c2 = db()
  try {
    await c2.asset.update({ where: { id: webId }, data: { attrs: { resource_id: `i-0e2e${tag.toLowerCase().replace(/[^0-9a-f]/g, 'a')}` } } })
    const rid = `i-0e2e${tag.toLowerCase().replace(/[^0-9a-f]/g, 'a')}`
    await c2.cloudExposure.create({ data: {
      provider: 'AWS', resourceId: rid, kind: 'EC2', address: '203.0.113.11', openPorts: ['443', '22'], exposed: true, wide: true, checkedAt: new Date(),
    } })
  } finally {
    await c2.$disconnect()
  }
  // 서버를 클라우드 연동 없이 띄웠으면(기본) 클라우드 판정은 읽지 않는다 — 태그는 E2E_CLOUD=1 일 때만 본다
  if (process.env.E2E_CLOUD === '1') {
    await page.goto(`/ko/assets/${webId}`)
    await theme(page, 'light', 1280)
    await expect(page.locator('.page-head .tag--late', { hasText: '외부 공개' })).toBeVisible()
    await expect(page.locator('dd.asset-page__public .is-warn')).toHaveText('22')
    await shot(page, 'detail-cloud-light-1280')
  }

  // 정기 점검 분기 "공개 서버 점검" — 링크 · 완료 창 표
  await page.goto('/ko/settings/checks')
  await theme(page, 'light', 1280)
  const row = page.locator('tr[data-task="PUBLIC_SERVER_REVIEW"]').first()
  await expect(row.locator('th.checks__task')).toHaveText('공개 서버 점검')
  await expect(row.getByRole('link', { name: '자산 목록 →' })).toHaveAttribute('href', /mark=public/)
  await row.getByRole('button', { name: '완료 기록' }).click()
  const dlg = page.getByRole('dialog', { name: /공개 서버 점검 · .* 완료 기록/ })
  await expect(dlg).toBeVisible()
  const table = dlg.locator('.log-review__auto-table')
  await expect(table.locator('th')).toHaveText(['자산', '공인 IP', '열린 포트', '판정 시각'])
  await expect(table.locator('tbody tr', { hasText: `메일 중계 서버 ${tag}` })).toContainText(ip)
  if (process.env.E2E_CLOUD === '1') {
    // 관리 포트만 주황 — 칸 전체가 아니라 그 값만
    await expect(table.locator('tbody tr', { hasText: `웹 서버 ${tag}` }).locator('.is-warn')).toHaveText('22')
  }
  await shot(page, 'checks-dialog-light-1280')
  await theme(page, 'dark', 1280)
  await shot(page, 'checks-dialog-dark-1280')

  expect(errors.filter((e) => !e.includes('409'))).toEqual([])
})
