import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { ensurePeople, escalateAuditItem, kstDay, overflowsX, settleAudit, uniqueTag } from './helpers'

/**
 * 리뷰 R-385(03-decisions 13-428) — 폐기한 자산의 상세에는 저장이 거절되는 버튼이 없고 구매 정보 입력 · 첨부 업로드는 남는다.
 * 실사는 회차를 시작한 뒤 폐기한 자산을 표에서 빼고(건수의 title 로만 알림), 지난 회차의 조사 대상은 판정이 끝나면 결과를 보인다.
 * 지어낸 이름만 쓴다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function makeAsset(page: Page, name: string, serial: string) {
  const made = await page.request.post('/api/lifecycle/assets', { data: { name, serial, classId: null, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  return { id, assetNo, serial }
}

async function dispose(page: Page, a: { id: string; assetNo: string; serial: string }) {
  const done = await page.request.post(`/api/lifecycle/assets/${a.id}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason: '예시 — 수리 불가' },
  })
  expect(done.ok()).toBe(true)
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('폐기한 자산의 상세 — 수정 · 번호 수정 · 분류 변경 · 반입과 반출 태그가 없고, 구매 정보 입력 · 첨부 업로드는 있다', async ({ page }) => {
  const tag = uniqueTag(6)
  await ensurePeople(page, 1)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const approver = people.find((p) => p.email === 'e2e-person-1@example.com')!
  const a = await makeAsset(page, `예시 파일 서버 ${tag}`, `E2E-R385-${tag}`)
  const out = await page.request.post(`/api/lifecycle/assets/${a.id}/carry-out`, {
    data: { outAt: kstDay({ days: -3 }), reason: 'REPAIR', memo: null, approverId: approver.id, dueAt: kstDay({ days: 10 }) },
  })
  expect(out.ok()).toBe(true)
  await dispose(page, a)

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/assets/${a.id}`)
    const head = page.locator('.page-head')
    await expect(head.getByText('폐기', { exact: true })).toBeVisible()
    for (const name of ['수정', '번호 수정']) await expect(head.getByRole('link', { name, exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '분류 변경' })).toHaveCount(0)
    await expect(page.getByText('반출 중', { exact: true })).toHaveCount(0)
    await expect(page.getByText('반입 지연', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '구매 정보 입력' })).toBeVisible()
    await expect(page.getByRole('button', { name: '업로드' })).toBeVisible()
    // 라이프사이클 끝의 "폐기" 태그 — 오늘 등록 · 폐기라 막대 끝 뒤 여백에 들어간다: 한 줄, 막대 끝 + 6px 에서 시작
    const { chip, end } = await endChip(page)
    expect(chip.height, `${width}px 태그 한 줄`).toBeLessThan(24)
    expect(chip.x, `${width}px 막대 끝 뒤`).toBeGreaterThanOrEqual(end + 5)
    expect(await overflowsX(page), `${width}px 가로 넘침`).toBe(false)
    await shot(page, `r385-disposed-detail-${width}`)
  }
})

test('막대 끝이 축 끝인 폐기 자산 — "폐기" 태그는 한 줄이고 오른쪽 끝이 막대 끝 안쪽이다(리뷰 522)', async ({ page }) => {
  const tag = uniqueTag(6)
  const a = await makeAsset(page, `예시 오래된 모니터 ${tag}`, `E2E-R385E-${tag}`)
  // 2년 전 취득 · 오늘 폐기 — 폐기하면 축의 오른쪽 끝이 폐기일이라 막대 끝 = 축 끝(여백에 태그가 들어가지 않는다)
  const { version } = (await (await page.request.get(`/api/lifecycle/assets/${a.id}`)).json()) as { version: number }
  const bought = await page.request.put(`/api/cost/assets/${a.id}/purchase`, { data: { version, purchasePrice: '300000', purchasedAt: kstDay({ months: -24 }) } })
  expect(bought.status()).toBe(204)
  await dispose(page, a)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/assets/${a.id}`)
    const { chip, end, chart } = await endChip(page)
    expect(chip.height, `${width}px 태그 한 줄`).toBeLessThan(24)
    expect(chip.x + chip.width, `${width}px 태그 오른쪽 끝 ≤ 막대 끝`).toBeLessThanOrEqual(end + 0.5)
    expect(chip.x, `${width}px 축 안`).toBeGreaterThanOrEqual(chart.x)
    expect(await overflowsX(page), `${width}px 가로 넘침`).toBe(false)
    await shot(page, `r385-disposed-end-${width}`)
  }
})

/** 라이프사이클 끝 태그의 상자와 막대 끝 좌표(축 왼쪽 + 축 너비 × `--end`) */
async function endChip(page: Page) {
  const wrap = page.locator('.asset-life__end')
  const pct = Number((await wrap.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--end'))).replace('%', ''))
  const chart = (await page.locator('.asset-life__axis').boundingBox())!
  const chip = (await wrap.locator('.chip').boundingBox())!
  return { chip, chart, end: chart.x + (chart.width * pct) / 100 }
}

test('실사 — 회차 뒤 폐기한 자산은 표에서 빠지고, 지난 회차의 조사 대상은 판정 결과를 보인다', async ({ page }) => {
  test.setTimeout(180_000)
  const tag = uniqueTag(6)
  const keep = await makeAsset(page, `예시 분실 노트북 ${tag}`, `E2E-R385K-${tag}`)
  const gone = await makeAsset(page, `예시 폐기 노트북 ${tag}`, `E2E-R385G-${tag}`)
  const opened = await page.request.post('/api/audit/rounds', { data: { name: `예시 실사 ${tag}` } })
  // 다른 테스트가 연 회차가 있으면 그 회차를 쓴다 — 새 두 자산이 들어 있지 않으므로 마감한 뒤 다시 연다
  if (opened.status() === 409) {
    await settleAudit(page)
    await closeOpenRound(page)
    expect((await page.request.post('/api/audit/rounds', { data: { name: `예시 실사 ${tag}` } })).status()).toBe(201)
  } else expect(opened.status()).toBe(201)
  await dispose(page, gone)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/audit?size=500')
  const progress = page.locator('.audit__progress')
  await expect(progress).toHaveAttribute('title', /^회차 시작 뒤 폐기 \d+대 제외$/)
  const no = page.getByRole('textbox', { name: '자산번호' })
  await no.fill(gone.assetNo)
  await no.press('Enter')
  await expect(page.getByText(`${gone.assetNo} · 이 회차의 대상이 아닙니다`)).toBeVisible()

  await settleAudit(page, [keep.assetNo])
  const roundId = await closeOpenRound(page)
  await escalateAuditItem(keep.id)
  const { version } = (await (await page.request.get(`/api/lifecycle/assets/${keep.id}`)).json()) as { version: number }
  const judged = await page.request.post('/api/loss/judge', { data: { assetId: keep.id, action: 'DISMISS', reason: '예시 — 창고에서 찾음', version } })
  expect(judged.status()).toBe(204)

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/audit?round=${roundId}&size=500`)
    const row = page.locator('.audit__table tbody tr').filter({ hasText: keep.assetNo })
    const verdict = row.getByRole('link', { name: '종결', exact: true })
    await expect(verdict).toHaveClass(/audit__verdict/)
    await expect(verdict).toHaveAttribute('href', '/ko/incidents')
    await expect(page.locator('.audit__table tbody tr').filter({ hasText: gone.assetNo })).toHaveCount(0)
    expect(await overflowsX(page), `${width}px 가로 넘침`).toBe(false)
    await shot(page, `r385-audit-past-${width}`)
  }
})

/** 열린 회차를 마감하고 그 id 를 돌려준다 — 회차 id · 버전은 DB 에서 읽기만 하고 마감은 화면과 같은 api 로 */
async function closeOpenRound(page: Page): Promise<string> {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const r = await db.auditRound.findFirstOrThrow({ where: { status: 'OPEN' }, select: { id: true, version: true } })
    const res = await page.request.patch('/api/audit/rounds', { data: { roundId: r.id, version: r.version } })
    expect(res.ok()).toBe(true)
    return r.id
  } finally {
    await db.$disconnect()
  }
}
