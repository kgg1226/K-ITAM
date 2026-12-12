import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors, uniqueTag } from './helpers'

/**
 * 상세는 정보 상자 하나(03-decisions 13-63 원칙 ④ · 13-119 · 13-120, 리뷰 R-47 ② — rulebook 04-ui "한 화면 안의 상자").
 *
 * - 자산 상세 — 기본 정보 · 상세 정보 · 구매 정보 · 첨부가 **한 상자**의 구획이고, 오른쪽에 변경 이력 카드 하나.
 *   첨부 0건은 "첨부자료 0건" 과 올리기가 한 줄.
 * - 계약 상세 — 사실 · 합계(요약 띠) · 결제 · 월 환산 · 계약서 첨부가 한 상자. 변경 이력은 더하지 않는다(13-120).
 * - 390px 에서 두 화면이 가로로 밀리지 않는다.
 */
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post(page: Page, url: string, data: unknown): Promise<{ id: string }> {
  const res = await page.request.post(url, { data })
  expect(res.status(), `${url} ${await res.text()}`).toBe(201)
  return (await res.json()) as { id: string }
}

test('자산 · 계약 상세 — 정보 상자 하나, 첨부 0건은 한 줄, 계약에는 이력을 더하지 않는다 (R-47 ② · 13-119 · 13-120)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  type Node = { id: string; children: Node[] }
  const classes = (await (await page.request.get('/api/classification/classes')).json()) as Node[]
  const leaf = (n: Node): Node => (n.children.length > 0 ? leaf(n.children[0]!) : n)
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 상세 상자 ${tag}`, classId: leaf(classes[0]!).id, attrs: {}, ...blank })

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets/${asset.id}`)
  const box = page.getByRole('region', { name: '자산 정보' })
  await expect(box).toHaveClass(/info-box/)
  // 구획 — 상세 정보 · 첨부(구매 정보는 비용 권한이 있을 때 조각으로 붙는다). 상자는 하나다. 기본 정보는 따로 된 카드(인포그래픽형, R-153)
  await expect(page.getByRole('region', { name: '기본 정보' })).toBeVisible()
  await expect(page.locator('.info-box')).toHaveCount(1)
  // 안의 구획은 테두리 상자가 아니다 — 윗줄 하나로만 나뉜다
  const part = box.locator('.attachments')
  expect(await part.evaluate((el) => getComputedStyle(el).borderLeftWidth)).toBe('0px')
  expect(await part.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px')
  // 첨부 0건 — 빈 목록 · 안내 대신 "첨부자료 0건" 과 올리기가 한 줄
  await expect(part).toHaveClass(/attachments--none/)
  await expect(part.getByRole('heading')).toHaveText('첨부자료 0건')
  await expect(part.locator('input[type=file]')).toBeAttached()
  const head = (await part.getByRole('heading').boundingBox())!
  const upload = (await part.getByRole('button', { name: '올리기' }).boundingBox())!
  expect(Math.abs(head.y + head.height / 2 - (upload.y + upload.height / 2))).toBeLessThan(20)
  // 변경 이력은 따로 된 카드 하나(아래 가로 타임라인, R-153)
  await expect(page.getByRole('region', { name: '변경 이력' })).toBeVisible()

  // 계약 상세
  const year = new Date().getFullYear()
  const contract = await post(page, '/api/cost/contracts', {
    name: `E2E 상세 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: `${year}-01-01`, endDate: `${year}-12-31`, renewDate: null, autoRenew: false, assetIds: [asset.id],
  })
  await page.goto(`/ko/contracts/${contract.id}`)
  const info = page.getByRole('region', { name: '계약 정보' })
  await expect(info).toHaveClass(/info-box/)
  await expect(page.locator('.card.info-box')).toHaveCount(1)
  // 합계는 요약 띠 한 줄 — 실제 지출 · 관리용 월 환산
  await expect(info.getByRole('region', { name: '이 계약의 합계' })).toContainText('실제 지출')
  await expect(info.getByRole('region', { name: '이 계약의 합계' })).toContainText('관리용 월간 비용')
  await expect(info.locator('.attachments')).toContainText('계약서 첨부자료 0건')
  // 변경 이력은 더하지 않는다(13-120)
  await expect(page.getByRole('complementary', { name: '변경 이력' })).toHaveCount(0)

  // 390px
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of [`/ko/assets/${asset.id}`, `/ko/contracts/${contract.id}`]) {
    await page.goto(path)
    expect(await overflowsX(page), path).toBe(false)
  }
  expect(errors).toEqual([])
})
