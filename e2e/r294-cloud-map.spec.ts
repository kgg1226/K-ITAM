import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-294 — 네트워크 구성도 클라우드 탭(03-flows 43, 03-decisions 13-350, 기준 그림 docs/design/mockup/cloud-map-1223 v1.0).
 * - 기능 "클라우드 구성도" 가 꺼져 있거나 클라우드 연결이 없으면 탭이 없다(파일 버전 그대로)
 * - 켜면 탭 "파일 버전" · "클라우드": 머리 줄 건수 · "자동" · "미등록 n" 태그, 상자(원장 있으면 목록에서 자산 상세 링크 · 없으면 점선),
 *   묶음 "서버 n대", 선택 강조, 화살표 키 이동, 넣지 못한 자원 목록, 수집 실패 · 권한 없음 줄
 * - ⋯ [버전으로 저장] → 파일 버전 판 목록에 새 줄(변경된 점 기본값 "클라우드 자동 · 날짜")
 * 수집은 서버 작업(`cloud-map`)이 하므로 테스트는 그 결과 줄(`cloud_map` · `cloud_sync_run`)을 DB 에 넣는다 — 수집 자체(AWS 응답)는
 * DB 테스트 `tests/app/cloud-map.db.test.ts` 가 본다. 클라우드 연결이 있는 서버(`CLOUD_PROVIDER=aws`)에서만 탭이 보이므로 그 부분은
 * `E2E_CLOUD=1` 일 때만 돈다. 자원 ID · 이름 · 대역은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r294/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const configured = process.env.E2E_CLOUD === '1'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
async function feature(page: Page, id: string, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id, on, reason: '테스트 — 클라우드 구성도' } })
  expect(r.status()).toBe(200)
}
async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 1000 })
  await page.evaluate((x) => { document.documentElement.dataset.theme = x }, t)
  if (t === 'dark') await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
}

// 기준 그림 README 의 "자원이 많은 경우"(VPC 2 · 서브넷 6 · 서버 20 · 로드 밸런서 2 · DB 2)
const hex = (n: number) => n.toString(16).padStart(4, '0')
const I = (n: number) => `i-0e2${hex(n)}`
const srv = (n: number, name: string, subnetId: string, groupIds: string[], ip: string, publicIp = false) =>
  ({ id: I(n), name, vpcId: subnetId.startsWith('subnet-0b') ? 'vpc-0b' : 'vpc-0a', subnetId, privateIp: ip, publicIp, groupIds })
function bigMap() {
  const servers = [
    srv(1, '배스천', 'subnet-0a01', ['sg-0ba5'], '10.0.1.10', true),
    ...[1, 2, 3, 4, 5, 6].map((i) => srv(10 + i, `웹 서버 0${i}`, i <= 3 ? 'subnet-0a11' : 'subnet-0a13', ['sg-0eb'], `10.0.${i <= 3 ? 11 : 13}.${10 + i}`)),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => srv(30 + i, `업무 ${i}`, 'subnet-0a21', ['sg-0a99'], `10.0.21.${i}`)),
    srv(50, '정산 API', 'subnet-0a11', ['sg-0eb'], '10.0.11.50'),
    ...[1, 2, 3, 4].map((i) => srv(59 + i, `배치 ${i}`, 'subnet-0b01', ['sg-0ba7'], `10.1.1.${4 + i}`)),
  ]
  return {
    v: 1,
    vpcs: [{ id: 'vpc-0a', region: 'ap-northeast-2', cidr: '10.0.0.0/16', name: '운영 VPC' }, { id: 'vpc-0b', region: 'ap-northeast-2', cidr: '10.1.0.0/16', name: '배치 VPC' }],
    subnets: [
      { id: 'subnet-0a01', vpcId: 'vpc-0a', cidr: '10.0.1.0/24', az: 'ap-northeast-2a', name: null, public: true },
      { id: 'subnet-0a03', vpcId: 'vpc-0a', cidr: '10.0.3.0/24', az: 'ap-northeast-2c', name: null, public: true },
      { id: 'subnet-0a11', vpcId: 'vpc-0a', cidr: '10.0.11.0/24', az: 'ap-northeast-2a', name: null, public: false },
      { id: 'subnet-0a13', vpcId: 'vpc-0a', cidr: '10.0.13.0/24', az: 'ap-northeast-2c', name: null, public: false },
      { id: 'subnet-0a21', vpcId: 'vpc-0a', cidr: '10.0.21.0/24', az: 'ap-northeast-2a', name: null, public: false },
      { id: 'subnet-0b01', vpcId: 'vpc-0b', cidr: '10.1.1.0/24', az: 'ap-northeast-2a', name: null, public: false },
    ],
    servers,
    lbs: [
      { id: '0e2a1b0000c9188', name: 'web-alb', internet: true, vpcId: 'vpc-0a', subnetIds: ['subnet-0a03', 'subnet-0a01'], groupIds: ['sg-0a1b'], targetIds: servers.filter((s) => s.name.startsWith('웹')).map((s) => s.id) },
      { id: '0e2a1b0000d9188', name: 'inner-nlb', internet: false, vpcId: 'vpc-0a', subnetIds: ['subnet-0a11'], groupIds: [], targetIds: [] },
    ],
    dbs: [
      { id: 'ledger-db-e2e', name: 'ledger-db', publicAccess: false, vpcId: 'vpc-0a', subnetIds: ['subnet-0a21', 'subnet-0a13'], groupIds: ['sg-0db'] },
      { id: 'batch-db-e2e', name: 'batch-db', publicAccess: false, vpcId: 'vpc-0b', subnetIds: ['subnet-0b01'], groupIds: ['sg-0db2'] },
    ],
    groups: [
      { id: 'sg-0a1b', vpcId: 'vpc-0a', name: null, rules: [{ sg: null, cidr: '0.0.0.0/0', port: '443' }] },
      { id: 'sg-0ba5', vpcId: 'vpc-0a', name: null, rules: [{ sg: null, cidr: '0.0.0.0/0', port: '22' }] },
      { id: 'sg-0eb', vpcId: 'vpc-0a', name: null, rules: [{ sg: 'sg-0a1b', cidr: null, port: '8080' }, { sg: 'sg-0ba5', cidr: null, port: '22' }] },
      { id: 'sg-0a99', vpcId: 'vpc-0a', name: 'app-sg', rules: [{ sg: 'sg-0eb', cidr: null, port: '9000' }] },
      { id: 'sg-0db', vpcId: 'vpc-0a', name: null, rules: [{ sg: 'sg-0a99', cidr: null, port: '5432' }] },
      { id: 'sg-0ba7', vpcId: 'vpc-0b', name: null, rules: [] },
      { id: 'sg-0db2', vpcId: 'vpc-0b', name: null, rules: [{ sg: 'sg-0ba7', cidr: null, port: '5432' }] },
    ],
    gateways: [{ id: 'igw-0a', vpcId: 'vpc-0a', kind: 'IGW', subnetId: null }],
    peerings: [{ id: 'pcx-0e2e', a: 'vpc-0a', b: 'vpc-0b' }],
  }
}
const UNPLACED = [{ id: 'fn-report-e2e', type: 'lambda:function', reason: 'UNSUPPORTED' }]
const MISSING = I(32) // 업무 2 — 미등록

async function reset(c: PrismaClient) {
  await c.cloudMap.deleteMany({ where: { provider: 'AWS' } })
  await c.cloudSyncRun.deleteMany({ where: { kind: 'MAP' } })
  await c.cloudExposure.deleteMany({ where: { resourceId: { startsWith: 'i-0e2' } } })
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, 'cloud-map', false)
  await page.close()
  const c = db()
  try { await reset(c) } finally { await c.$disconnect() }
})

test('기능이 꺼져 있으면 탭이 없고 파일 버전 그대로다 (R-294)', async ({ page }) => {
  await feature(page, 'cloud-map', false)
  await page.goto('/ko/network-map?tab=cloud')
  await expect(page.getByRole('heading', { name: '네트워크 구성도' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '구성도 보기' })).toHaveCount(0)
  await expect(page.locator('.cmap')).toHaveCount(0)
  // 연결 없는 서버는 켜도 탭이 없다
  if (!configured) {
    await feature(page, 'cloud-map', true)
    await page.goto('/ko/network-map')
    await expect(page.getByRole('navigation', { name: '구성도 보기' })).toHaveCount(0)
  }
})

test('클라우드 탭 — 그림 · 원장 링크 · 묶음 · 선택 · 화살표 키 · 넣지 못한 자원 (R-294)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws 일 때만')
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const map = bigMap()
  const c = db()
  let webId = ''
  try {
    await reset(c)
    const cl = await c.classification.create({ data: { name: `클라우드 ${tag}`, code: `C${tag}`.slice(0, 6).toUpperCase(), level: 1 } })
    await c.attrDef.create({ data: { classId: cl.id, key: 'resource_id', label: '자원 ID', type: 'text', order: 0 } })
    const all = [...map.servers, ...map.lbs, ...map.dbs].filter((x) => x.id !== MISSING)
    for (const [i, x] of all.entries()) {
      const a = await c.asset.create({ data: { assetNo: `CM${i}-${tag}`, name: `${x.name} ${tag}`, classId: cl.id, opStatus: 'IN_USE', attrs: { resource_id: x.id } } })
      if (x.id === I(1)) webId = a.id
    }
    await c.cloudExposure.createMany({ data: [
      { provider: 'AWS', resourceId: I(1), kind: 'EC2', address: '203.0.113.10', openPorts: ['22'], exposed: true, wide: true, checkedAt: new Date() },
      { provider: 'AWS', resourceId: I(50), kind: 'EC2', address: '203.0.113.50', openPorts: ['443'], exposed: true, wide: false, checkedAt: new Date() },
    ] })
    const at = new Date()
    await c.cloudMap.create({ data: { provider: 'AWS', collectedAt: at, map, unplaced: UNPLACED } })
    await c.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'MAP', startedAt: at, ok: true, resources: 24, missing: 1 } })
  } finally {
    await c.$disconnect()
  }
  await feature(page, 'cloud-map', true)
  await feature(page, 'public-servers', true)

  await page.goto('/ko/network-map')
  const tabs = page.getByRole('navigation', { name: '구성도 보기' })
  await expect(tabs.getByRole('link', { name: '파일 버전' })).toHaveAttribute('aria-current', 'page')
  await tabs.getByRole('link', { name: '클라우드' }).click()
  await expect(page).toHaveURL(/tab=cloud/)
  const card = page.locator('.cmap')
  await expect(card.locator('.cmap__sum')).toContainText('VPC 2 · 서브넷 6 · 서버 20 · 로드 밸런서 2 · DB 2 ·')
  await expect(card.getByText('자동', { exact: true })).toHaveAttribute('title', /^AWS 읽기 연결 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2} 수집$/)
  await expect(card.getByText('미등록 1', { exact: true })).toBeVisible()

  const boxes = card.locator('.cmap__box')
  // 묶음 — 웹 서버 01~03(같은 서브넷 · 같은 보안 그룹 · 같은 화살표)
  const web = boxes.filter({ hasText: '웹 서버 01~03' })
  await expect(web).toContainText('서버 3대')
  await expect(web).toHaveClass(/is-group/)
  // 미등록 — 점선
  await expect(boxes.filter({ hasText: '미등록' })).toHaveCount(1)
  await expect(boxes.filter({ hasText: '미등록' })).toHaveClass(/is-missing/)
  // 외부 공개 태그는 판정분(배스천 · 정산 API)만 — 외부 공개 서버는 묶음 밖에 따로 그린다
  await expect(boxes.filter({ hasText: '배스천' }).getByText('외부 공개')).toBeVisible()
  await expect(boxes.filter({ hasText: '정산 API' })).not.toHaveClass(/is-group/)
  await expect(card.getByText('외부 공개', { exact: true })).toHaveCount(2)
  // 넣지 못한 자원
  await card.getByText('그림에 넣지 못한 자원 1개').click()
  await expect(card.locator('.cmap__unplaced tbody tr')).toHaveText([/fn-report-e2e\s*lambda:function\s*그리지 않는 종류/])
  // 본문 · 그림 밖은 넘치지 않는다(그림 영역만 가로 스크롤)
  expect(await overflowsX(page)).toBe(false)
  await theme(page, 'light', 1280); await shot(page, 'cloud-1280-light')
  await theme(page, 'light', 1440); await shot(page, 'cloud-1440-light')
  await theme(page, 'dark', 1280); await shot(page, 'cloud-1280-dark')
  await theme(page, 'light', 1280)
  // 넓은 폭에서 좁은 폭으로 돌아와도 그림이 본문을 밀지 않는다(그림 폭은 화면 폭에서 다시 계산)
  await expect.poll(() => overflowsX(page)).toBe(false)

  // 번호가 이어지지 않는 묶음(업무 2 는 원장 없음이라 따로) — 공통 앞부분 이름 · 상자 title 번호 목록 · 팝오버 맨 아래 보안 그룹 줄(R-296, 13-352)
  const work = boxes.filter({ has: page.locator('.cmap__name', { hasText: /^업무$/ }) })
  await expect(work).toContainText('서버 7대')
  await expect(work).toHaveAttribute('title', '업무 1, 업무 3, 업무 4, 업무 5, 업무 6, 업무 7, 업무 8')
  await work.click()
  const workPop = card.getByRole('dialog', { name: '업무' })
  await expect(workPop.locator('.cmap__poprow')).toHaveCount(7)
  await expect(workPop.locator('.cmap__popfoot')).toHaveText('보안 그룹 · app-sg')
  await expect(workPop.locator('.cmap__poprow').last()).not.toContainText('보안 그룹')
  await theme(page, 'light', 1280); await shot(page, 'r296-bundle-light')
  await theme(page, 'dark', 1280); await shot(page, 'r296-bundle-dark')
  await theme(page, 'light', 1280)
  await page.keyboard.press('Escape')
  await expect(workPop).toHaveCount(0)
  // 이어지는 번호 묶음은 팝오버에도 보안 그룹 줄
  await web.click()
  await expect(card.getByRole('dialog', { name: '웹 서버 01~03' }).locator('.cmap__popfoot')).toHaveText('보안 그룹 · sg-0eb')
  await page.keyboard.press('Escape')
  // 한 대 상자는 보안 그룹 줄 없음(아래 배스천)

  // 선택 — 배스천을 누르면 이어진 상자만 진하게, 목록에 자산 상세 링크
  const bastion = boxes.filter({ hasText: '배스천' })
  await bastion.click()
  await expect(bastion).toHaveClass(/is-on/)
  await expect(card.locator('.cmap__box.is-dim').first()).toBeVisible()
  await expect(card.locator('.cmap__edge.is-hi').first()).toBeAttached()
  const pop = card.getByRole('dialog', { name: '배스천' })
  await expect(pop.getByRole('link', { name: '배스천' })).toHaveAttribute('href', `/ko/assets/${webId}`)
  await expect(pop.locator('.cmap__popfoot')).toHaveCount(0)
  await shot(page, 'cloud-1280-select')
  // Esc 로 닫고 초점은 상자로
  await page.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
  await expect(bastion).toBeFocused()
  // 화살표 키로 옆 상자로
  await page.keyboard.press('ArrowRight')
  await expect(bastion).not.toBeFocused()
  await expect(card.locator('.cmap__box:focus')).toHaveCount(1)
  // 묶음 상자를 누르면 한 대씩 목록
  await web.click()
  await expect(card.getByRole('dialog', { name: '웹 서버 01~03' }).locator('li')).toHaveCount(3)
  await page.keyboard.press('Escape')

  // 수집 실패 — 그림은 마지막 성공분, 주황 한 줄
  const c2 = db()
  try { await c2.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'MAP', startedAt: new Date(Date.now() + 1000), ok: false, failReason: 'NETWORK' } }) } finally { await c2.$disconnect() }
  await page.reload()
  await expect(card.locator('.cmap__warn')).toHaveText(/^수집 실패 · \d{4}\/\d{2}\/\d{2} \d{2}:\d{2} 그림$/)
  await expect(boxes.first()).toBeVisible()
  await shot(page, 'cloud-1280-fail')
  expect(errors).toEqual([])
})

test('목록 상자는 그림의 스크롤 상자 밖에 화면 안으로 열리고 목록 전체가 보인다 — 390 · 1280px (R-404)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws 일 때만')
  test.setTimeout(180_000)
  // 앞 테스트가 넣은 큰 예시(VPC 2 · 서버 20)를 그대로 쓴다 — serial
  const errors = watchErrors(page)
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/network-map?tab=cloud')
    const card = page.locator('.cmap')
    // 머리 줄은 `·` 에서만 줄바꿈 — 화면을 밀지 않는다
    await expect(card.locator('.cmap__sum')).toContainText('VPC 2 · 서브넷 6')
    expect(await overflowsX(page)).toBe(false)
    const vw = await page.evaluate(() => document.documentElement.clientWidth)
    const targets = card.locator('.cmap__box, .cmap__bundle')
    const n = await targets.count()
    expect(n).toBeGreaterThan(5)
    for (let i = 0; i < n; i++) {
      const t = targets.nth(i)
      await t.scrollIntoViewIfNeeded()
      const pageBottom = await page.evaluate(() => document.documentElement.scrollHeight)
      await t.click()
      const pop = card.locator('.cmap__pop')
      await expect(pop).toBeVisible()
      // 페이지 끝이라 아래 공간이 부족하면 그만큼만 위로 — 상자가 페이지를 아래로 늘리지 않는다(screens asset-map "목록 상자")
      await expect.poll(() => pop.evaluate((el) => Math.round(el.getBoundingClientRect().bottom + window.scrollY)), {
        message: `${width}px · ${i + 1}번째 상자 아래 끝`,
      }).toBeLessThanOrEqual(pageBottom - 16 + 1)
      // 가로 스크롤 상자 밖에 그린다 — 안에 있으면 세로로 넘친 줄이 잘린다
      expect(await pop.evaluate((el) => el.closest('.cmap__scroll') === null)).toBe(true)
      await expect.poll(async () => {
        const r = (await pop.boundingBox())!
        return r.x >= 15.5 && r.x + r.width <= vw - 15.5
      }, { message: `${width}px · ${i + 1}번째 상자` }).toBe(true)
      // 줄마다 보인다(상자 안 스크롤 포함)
      const rows = pop.locator('li')
      for (let k = 0; k < await rows.count(); k++) {
        await rows.nth(k).scrollIntoViewIfNeeded()
        await expect(rows.nth(k)).toBeInViewport({ ratio: 1 })
      }
      await page.keyboard.press('Escape')
      await expect(pop).toHaveCount(0)
    }
    await shot(page, `r404-cloud-${width}`)
  }
  expect(errors).toEqual([])
})

test('작은 예시 — VPC 하나 · 서버 넷 (R-294)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws 일 때만')
  const big = bigMap()
  const small = {
    ...big,
    vpcs: [big.vpcs[0]!], subnets: big.subnets.filter((x) => ['subnet-0a01', 'subnet-0a11'].includes(x.id)),
    servers: [big.servers[0]!, ...big.servers.filter((x) => x.subnetId === 'subnet-0a11' && x.name.startsWith('웹'))],
    lbs: [{ ...big.lbs[0]!, subnetIds: ['subnet-0a01'] }], dbs: [], peerings: [],
  }
  const c = db()
  let saved: unknown = null
  try {
    saved = (await c.cloudMap.findUnique({ where: { provider: 'AWS' } }))?.map ?? null
    await c.cloudMap.update({ where: { provider: 'AWS' }, data: { map: small, unplaced: [] } })
    await c.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'MAP', startedAt: new Date(Date.now() + 2000), ok: true, resources: 5, missing: 0 } })
  } finally { await c.$disconnect() }
  await feature(page, 'cloud-map', true)
  await page.goto('/ko/network-map?tab=cloud')
  await expect(page.locator('.cmap__sum')).toContainText('VPC 1 · 서브넷 2 · 서버 4 · 로드 밸런서 1 · DB 0 ·')
  await expect(page.getByText('그림에 넣지 못한 자원', { exact: false })).toHaveCount(0)
  await theme(page, 'light', 1280); await shot(page, 'cloud-small-light')
  await theme(page, 'dark', 1280); await shot(page, 'cloud-small-dark')
  const c2 = db()
  try { if (saved) await c2.cloudMap.update({ where: { provider: 'AWS' }, data: { map: saved as object, unplaced: UNPLACED } }) } finally { await c2.$disconnect() }
})

test('권한 없음 — 그림 대신 주황 한 줄 (R-294)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws 일 때만')
  const c = db()
  try { await c.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'MAP', startedAt: new Date(Date.now() + 5000), ok: false, failReason: 'AUTH' } }) } finally { await c.$disconnect() }
  await feature(page, 'cloud-map', true)
  await page.goto('/ko/network-map?tab=cloud')
  await expect(page.locator('.cmap__warn')).toHaveText('권한 없음')
  await expect(page.locator('.cmap__warn')).toHaveAttribute('title', /VPC · 서브넷 · 서버 · 보안 그룹/)
  await expect(page.locator('.cmap__box')).toHaveCount(0)
  await theme(page, 'light', 1280); await shot(page, 'cloud-1280-denied')
})

test('⋯ [버전으로 저장] — 지금 그림이 파일 버전 새 판이 된다 (R-294)', async ({ page }) => {
  test.skip(!configured, 'E2E_CLOUD=1 · 서버 CLOUD_PROVIDER=aws 일 때만')
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const c = db()
  try {
    await c.cloudSyncRun.create({ data: { provider: 'AWS', kind: 'MAP', startedAt: new Date(Date.now() + 10_000), ok: true, resources: 24, missing: 1 } })
  } finally { await c.$disconnect() }
  await feature(page, 'cloud-map', true)
  await page.goto('/ko/network-map?tab=cloud')
  await expect(page.locator('.cmap__box').first()).toBeVisible()
  await page.locator('.cmap__tools').getByRole('button', { name: '더 보기' }).click()
  await shot(page, 'cloud-1280-menu')
  await page.locator('.cmap__tools').getByRole('button', { name: '버전으로 저장' }).click()
  const dlg = page.getByRole('dialog', { name: '버전으로 저장' })
  const note = dlg.getByLabel('변경된 점')
  await expect(note).toHaveValue(/^클라우드 자동 · \d{4}\/\d{2}\/\d{2}$/)
  const want = await note.inputValue()
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/network-map$/)
  const first = page.locator('.netmap__table tbody tr').first()
  await expect(first.locator('.netmap__note')).toHaveText(want)
  await expect(page.locator('.netmap__view img')).toBeVisible()
  await shot(page, 'cloud-1280-saved')
  expect(errors).toEqual([])
})
