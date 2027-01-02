import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { settleAudit, watchErrors } from './helpers'

/**
 * 리뷰 R-435(docs/screens/inventory-audit "자동 확인", 03-decisions 13-469) — 테스트 항목은 docs/design/mockup/audit-auto-0102/README.md.
 *
 * ① 어느 서버에서나: 확인하지 않은 자산이 먼저 표시되고, 1쪽의 50대를 확인한 뒤 2쪽으로 가도 건너뛴 자산이 없다(정렬 기준 시각이 주소에 남는다).
 * ② `E2E_ENDPOINT=1`(서버를 `ENDPOINT_PROVIDER=intune` 으로 띄웠을 때만): 최근 접속한 기기는 회차를 열 때 확인되고, 확인 칸에 회색 "자동" 태그와
 *    근거 title, 건수에 "(자동 n대)" 가 붙는다. 390px 에서 태그 두 개가 확인 칸 한 줄에 들어간다.
 * 자산 이름은 지어낸 것이다(03-decisions 13-150).
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const configured = process.env.E2E_ENDPOINT === '1'
const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function made(page: Page, prefix: string, n: number): Promise<{ id: string; no: string }[]> {
  const out: { id: string; no: string }[] = []
  for (let i = 0; i < n; i += 1) {
    const res = await page.request.post('/api/lifecycle/assets', { data: { name: `${prefix} ${i + 1}`, classId: null, ...blank } })
    expect(res.status()).toBe(201)
    const { id } = (await res.json()) as { id: string }
    out.push({ id, no: ((await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }).assetNo })
  }
  return out
}

async function reopen(page: Page, round: string) {
  page.on('dialog', (d) => d.accept())
  await page.goto('/ko/audit')
  if (await page.locator('.audit__controls').count()) {
    await settleAudit(page)
    await page.goto('/ko/audit')
    await page.click('.audit__controls button')
    await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  }
  await page.fill('.audit__open input', round)
  await page.click('.audit__open button[type=submit]')
  await expect(page.locator('.audit__controls')).toBeVisible({ timeout: 15_000 })
}

const rowNos = (page: Page, round: string) =>
  page.getByRole('region', { name: round }).locator('tbody tr td:first-child').allTextContents().then((xs) => xs.map((x) => x.trim()))

test('실사 — 확인하지 않은 자산이 먼저, 1쪽을 모두 확인하고 2쪽으로 가도 건너뛴 자산이 없다 (R-435)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const mine = await made(page, `E2E 실사 순서 ${tag}`, 55)
  const round = `E2E R-435 순서 ${tag}`
  await reopen(page, round)
  // 이 테스트가 만든 55대만 확인하지 않은 채 남긴다 — 나머지는 화면을 열기 전에 확인한다
  await settleAudit(page, mine.map((m) => m.no))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ko/audit')
  // 정렬 기준 시각이 주소에 들어간다 — 자산 상세를 보고 뒤로 와도 같은 순서
  await expect.poll(() => new URL(page.url()).searchParams.get('at')).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  const wrap = page.getByRole('region', { name: round })
  const first = await rowNos(page, round)
  expect(first).toHaveLength(50)
  // 1쪽의 50줄이 모두 확인하지 않은 자산(앞서 확인한 자산은 뒤에 있다)
  await expect(wrap.getByRole('button', { name: '확인' })).toHaveCount(50)
  const mineNos = new Set(mine.map((m) => m.no))
  expect(first.every((n) => mineNos.has(n))).toBe(true)
  for (let i = 0; i < 50; i += 1) {
    await wrap.getByRole('button', { name: '확인' }).first().click()
    await expect(wrap.getByRole('button', { name: '확인' })).toHaveCount(49 - i)
  }
  await page.locator('.pager__nav a[rel=next]').click()
  await expect(page.locator('.pager__btn--on')).toHaveText('2')
  expect(new URL(page.url()).searchParams.get('at')).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  const second = await rowNos(page, round)
  const rest = [...mineNos].filter((n) => !first.includes(n)).sort()
  // 남은 5대가 2쪽 처음에 있다 — 1쪽에서 확인한 줄이 뒤로 빠져 2쪽의 자산이 1쪽으로 밀리지 않았다
  expect(second.slice(0, 5)).toEqual(rest)
  await expect(wrap.getByRole('button', { name: '확인' })).toHaveCount(5)
  expect(errors).toEqual([])
})

test('실사 — 최근 접속한 기기는 회차를 열 때 자동으로 확인되고 "자동" 태그와 건수가 보인다 (R-435)', async ({ page }) => {
  test.skip(!configured, 'E2E_ENDPOINT=1 · 서버 ENDPOINT_PROVIDER=intune 일 때만')
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const [auto, manual] = await made(page, `E2E 실사 자동 ${tag}`, 2)
  const c = db()
  try {
    await c.endpointStatus.create({ data: { assetId: auto!.id, provider: 'INTUNE', lastSeenAt: new Date(Date.now() - 86_400_000), collectedAt: new Date() } })
  } finally {
    await c.$disconnect()
  }
  const round = `E2E R-435 자동 ${tag}`
  await reopen(page, round)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`/ko/audit?size=500`)
    const row = page.getByRole('region', { name: round }).locator('tbody tr').filter({ hasText: auto!.no })
    await expect(row).toHaveCount(1)
    const tags = row.locator('.audit__check .tag')
    await expect(tags).toHaveCount(2)
    await expect(tags.nth(1)).toHaveText('자동')
    await expect(tags.nth(1)).toHaveClass(/tag--quiet/)
    await expect(tags.nth(1)).toHaveAttribute('title', /^Intune · 마지막 접속 \d{4}\/\d{2}\/\d{2}$/)
    await expect(page.locator('.audit__progress')).toContainText(/확인\(자동 \d+대\)/)
    // 두 태그가 확인 칸 안 한 줄에 있다
    const [a, b, cell] = await Promise.all([tags.nth(0).boundingBox(), tags.nth(1).boundingBox(), row.locator('td').last().boundingBox()])
    expect(Math.abs(a!.y - b!.y), `${width}px 한 줄`).toBeLessThanOrEqual(1)
    expect(b!.x + b!.width).toBeLessThanOrEqual(cell!.x + cell!.width)
    // 사람이 확인할 자산에는 태그가 없다
    await expect(page.getByRole('region', { name: round }).locator('tbody tr').filter({ hasText: manual!.no }).getByRole('button', { name: '확인' })).toBeVisible()
  }
  expect(errors).toEqual([])
})
