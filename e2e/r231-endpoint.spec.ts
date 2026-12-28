import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { openToday, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-231 — PC 보안 상태 자동 수집(03-decisions 13-278 ④).
 * ① 연동하지 않은 서버(기본 — `ENDPOINT_PROVIDER` 없음): 보안 상태 줄 · 목록 태그 · 오늘 할 일이 없고, 관리자 설정 › 외부 연동은 "연동 안 됨".
 * ② `E2E_ENDPOINT=1`(서버를 `ENDPOINT_PROVIDER=intune` 으로 띄웠을 때만): 테스트가 만든 자산 셋에 수집 결과를 넣고 화면 모습을 본다.
 *    수집 자체(관리 프로그램 응답 · 대조 · 이력)는 DB 테스트 `tests/app/endpoint.db.test.ts` 가 모의 응답으로 본다 — 여기서는 화면만.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r231/).
 */

const configured = process.env.E2E_ENDPOINT === '1'

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const blank = { attrs: {}, model: null, osProduct: 'windows', osRelease: '11-24h2', osEdition: 'pro', warrantyUntil: null, eolUntil: null }
async function makeAsset(page: Page, name: string, serial: string): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId: null, serial, ...blank } })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

test('연동하지 않은 설치처 — 보안 상태 줄 · 태그 · 오늘 할 일이 없고 외부 연동은 "연동 안 됨"(리뷰 R-231)', async ({ page }) => {
  test.skip(configured, '연동한 서버에서는 ② 가 본다')
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const id = await makeAsset(page, `E2E 보안 ${tag}`, `EXW-${tag}`)
  await page.goto(`/ko/assets/${id}`)
  await expect(page.locator('.asset-basic__dl')).toBeVisible()
  await expect(page.locator('.asset-basic__dl dt', { hasText: '보안 상태' })).toHaveCount(0)
  // 주소로 걸어도 거르지 않는다 — 연동하지 않았으면 조건이 없다
  await page.goto(`/ko/assets?security=fail&q=${encodeURIComponent(`E2E 보안 ${tag}`)}`)
  await expect(page.locator('main tbody tr')).toHaveCount(1)
  await expect(page.locator('main tbody .tag', { hasText: '보안 미준수' })).toHaveCount(0)
  await page.goto('/ko')
  await openToday(page)
  await expect(page.locator('.today-card', { hasText: '보안 미준수' })).toHaveCount(0)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/admin/integrations')
  const row = page.locator('#integrations')
  await expect(row).toContainText('PC 관리 프로그램')
  // 카드에 클라우드(R-233) · 원격 접속 기록(R-235) 줄도 있어 PC 관리 프로그램 줄만 본다
  await expect(row.locator('.settings__row', { hasText: 'PC 관리 프로그램' }).locator('.tag--quiet', { hasText: '연동 안 됨' })).toBeVisible()
  // 서버 .env 로 켜는 연결 — 회색 "서버 설정" 태그(13-383 ② · 리뷰 R-315)
  await expect(row.locator('.settings__row', { hasText: 'PC 관리 프로그램' }).locator('.tag--quiet', { hasText: '서버 설정' })).toHaveAttribute('title', '서버 .env 에서 변경 · 재시작 필요')
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'integration-none-1280')
  expect(errs).toEqual([])
})

test('연동한 설치처 — 준수 · 미준수 · 90일 지남, 목록 태그, 오늘 할 일, 외부 연동 줄(리뷰 R-231)', async ({ page }) => {
  test.skip(!configured, 'E2E_ENDPOINT=1 · 서버 ENDPOINT_PROVIDER=intune 일 때만')
  test.setTimeout(120_000)
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const ok = await makeAsset(page, `업무용 노트북 ${tag}-1`, `EXW-${tag}1`)
  const bad = await makeAsset(page, `업무용 노트북 ${tag}-2`, `EXW-${tag}2`)
  const old = await makeAsset(page, `업무용 노트북 ${tag}-3`, `EXW-${tag}3`)
  const c = db()
  try {
    const at = new Date()
    await c.endpointStatus.createMany({ data: [
      { assetId: ok, provider: 'INTUNE', osName: 'Windows', osVersion: '10.0.26100.2605', encrypted: true, compliant: true, lastSeenAt: daysAgo(1), collectedAt: at },
      { assetId: bad, provider: 'INTUNE', osName: 'Windows', osVersion: '10.0.26100.2605', encrypted: false, compliant: false, lastSeenAt: daysAgo(2), collectedAt: at },
      { assetId: old, provider: 'INTUNE', osName: 'Windows', osVersion: '10.0.26100.2605', encrypted: true, compliant: true, lastSeenAt: daysAgo(120), collectedAt: at },
    ] })
    // 수집이 OS 를 바꾼 이력 한 줄(수집과 같은 모양 — 자산 전체 + encrypted)
    const a = await c.asset.findUniqueOrThrow({ where: { id: bad } })
    await c.assetEvent.create({ data: {
      assetId: bad, type: 'ENDPOINT_SYNC', source: 'system', actorId: null,
      before: { ...a, osRelease: '10-22h2', encrypted: true } as never, after: { ...a, encrypted: false } as never,
    } })
    await c.endpointCollectRun.create({ data: { provider: 'INTUNE', ok: true, startedAt: at, devices: 3, matched: 3 } })
  } finally {
    await c.$disconnect()
  }

  const line = () => page.locator('.asset-basic__dl dt', { hasText: '보안 상태' }).locator('xpath=following-sibling::dd[1]')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets/${ok}`)
  await expect(line().locator('.endpoint-line__ok')).toHaveText('준수')
  await expect(line()).toContainText('확인')
  await expect(line().locator('.endpoint-line')).toHaveAttribute('title', /^마지막 수집 /)
  await shot(page, 'detail-ok-1280')

  await page.goto(`/ko/assets/${bad}`)
  await expect(line().locator('.endpoint-line__warn')).toHaveText(['암호화 안 됨', '정책 미준수'])
  await expect(line().locator('.endpoint-line__ok')).toHaveCount(0)
  await expect(page.locator('.asset-history')).toContainText('보안 상태 수집')
  await expect(page.locator('.asset-history')).toContainText('OS windows 10-22h2 → windows 11-24h2')
  await expect(page.locator('.asset-history')).toContainText('암호화 됨 → 안 됨')
  await shot(page, 'detail-fail-1280')

  await page.goto(`/ko/assets/${old}`)
  await expect(line().locator('.endpoint-line__warn')).toHaveText('확인 90일 지남')
  await shot(page, 'detail-stale-1280')

  // 목록 — 태그와 ?security=fail
  await page.goto(`/ko/assets?q=${encodeURIComponent(`업무용 노트북 ${tag}`)}`)
  await expect(page.locator('main tbody .tag', { hasText: '보안 미준수' })).toHaveCount(1)
  await page.goto(`/ko/assets?security=fail&q=${encodeURIComponent(`업무용 노트북 ${tag}`)}`)
  await expect(page.locator('main tbody tr')).toHaveCount(1)
  await expect(page.locator('main')).toContainText('보안 미준수')
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'list-fail-1280')

  // 오늘 할 일
  await page.goto('/ko')
  const today = page.locator('.today-card', { hasText: '보안 미준수' })
  await expect(today).toBeVisible()
  await expect(today).toHaveAttribute('href', '/ko/assets?security=fail')

  // 외부 연동 — 정상
  await page.goto('/ko/settings/admin/integrations')
  await expect(page.locator('#integrations')).toContainText('Microsoft Intune')
  await expect(page.locator('#integrations')).toContainText('마지막 수집 ')
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await shot(page, 'integration-ok-1280')

  // 외부 연동 — 실패 3일째(주황) · 오늘 할 일 무채색 원
  const c2 = db()
  try {
    await c2.endpointCollectRun.createMany({ data: [3, 2, 1].map((d) => ({ provider: 'INTUNE', ok: false, failReason: 'AUTH', startedAt: daysAgo(d) })) })
    await c2.endpointCollectRun.updateMany({ where: { ok: true }, data: { startedAt: daysAgo(4) } })
  } finally {
    await c2.$disconnect()
  }
  // 같은 주소(# 만 다름)로 가면 다시 읽지 않는다 — 새로 고친다
  await page.reload()
  await expect(page.locator('#integrations .tag--late')).toHaveText('수집 실패 · 3일')
  await page.locator('#integrations').scrollIntoViewIfNeeded()
  await shot(page, 'integration-fail-1280')
  await page.goto('/ko')
  // 수집 실패는 항목이 아니라 카드 맨 아래 외부 연동 오류 한 줄(13-376 ⑤ · R-308)
  await expect(page.locator('.today__errors')).toHaveText(/^외부 연동 오류 1건 · PC 보안 →$/)
  await expect(page.locator('.today__errors')).toHaveAttribute('href', '/ko/settings/admin/integrations')
  await shot(page, 'dashboard-1280')

  // 390 어두운
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/assets/${bad}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect(line().locator('.endpoint-line__warn').first()).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'detail-fail-390-dark')
  expect(errs).toEqual([])
})
