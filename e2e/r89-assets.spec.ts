import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { ensurePeople, overflowsX, watchErrors } from './helpers'

/**
 * 자산 화면 셋(리뷰 R-89 · 03-decisions 13-174 ⑥).
 * - 가 — 거른 0건은 "조건에 맞는 자산이 없습니다." 와 거르기 풀기. 풀면 고르기 칸 · 검색 칸도 빈다. 자산이 정말 없을 때의 두 문장
 *   (등록할 수 있음 · 없음)은 단위 테스트(`modules/lifecycle/rules.test.ts`)이 본다 — 테스트 DB 에는 자산이 늘 있고, 자산 조회는
 *   누구에게나 열려 있어(`canReadAsset` 이 늘 참) 권한 그룹이 없는 사용자도 같은 목록을 본다.
 * - 나 — 끊을 곳 없는 120자 모델명 자산의 상세가 1280 · 390px 에서 옆으로 밀리지 않는다.
 * - 다 — 체크 칸이 있는 표에서 "초기화 필요" 꼬리표가 운영 상태 칸 안에 든다(1280 · 표의 최소 폭 920px).
 * 자산은 이름으로 찾아 다시 쓴다 — 돌릴 때마다 쌓이지 않게(리뷰 R-102 와 같은 까닭). 실제 개인정보를 쓰지 않는다.
 */

const NAME = 'E2E R-89 긴 모델명'
// 끊을 곳 없는 120자 — 모델 칸의 최대 길이(`modules/lifecycle/api/assets.ts`)
const MODEL = `E2ER89${'M'.repeat(114)}`
const blank = { serial: null, attrs: {}, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

/** 첫 테스트 대상(점검 대상 1)의 id — 공용 도움 함수가 고정 이메일로 만들어 둔다 */
async function holderId(page: Page): Promise<string> {
  await ensurePeople(page, 1)
  const href = await page.locator('.people__table tbody tr').filter({ hasText: 'e2e-person-1@example.com' }).locator('a').first().getAttribute('href')
  return href!.split('/').pop()!
}

/** R-89 자산 — 이름으로 찾고 없으면 만든다. 운영 상태를 "초기화 필요" 로 둔다(사용 중 → 회수 접수) */
async function r89Asset(page: Page): Promise<{ id: string; assetNo: string }> {
  await page.goto(`/ko/assets?q=${encodeURIComponent(NAME)}`)
  const link = page.locator('.assets__table tbody tr').filter({ hasText: NAME }).locator('.assets__no a').first()
  let id: string
  if ((await link.count()) > 0) {
    id = (await link.getAttribute('href'))!.split('/').pop()!
  } else {
    id = (await post(page, '/api/lifecycle/assets', { name: NAME, classId: null, model: MODEL, ...blank })).id
  }
  const asset = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string; opStatus: string; model: string }
  expect(asset.model).toBe(MODEL)
  if (asset.opStatus === 'IN_STOCK') await post(page, `/api/lifecycle/assets/${id}/action`, { action: 'ASSIGN', holderId: await holderId(page) })
  if (asset.opStatus === 'IN_STOCK' || asset.opStatus === 'IN_USE') await post(page, `/api/lifecycle/assets/${id}/action`, { action: 'RETURN' })
  return { id, assetNo: asset.assetNo }
}

test('가 — 거른 0건은 "조건에 맞는 자산이 없습니다." 이고, 필터 해제를 누르면 검색 칸 · 고르기 칸도 빈다 (R-89 가)', async ({ page }) => {
  const errors = watchErrors(page)
  const nothing = `E2E-R89-없음-${randomBytes(3).toString('hex')}`
  await page.goto(`/ko/assets?q=${encodeURIComponent(nothing)}&warranty=past`)
  const empty = page.locator('.assets__empty')
  await expect(empty).toHaveText('조건에 맞는 자산이 없습니다. 필터 해제')
  await expect(empty).toHaveAttribute('role', 'status')
  await expect(page.locator('#q')).toHaveValue(nothing)
  await expect(page.locator('#warranty')).toHaveValue('past')

  await empty.getByRole('link', { name: '필터 해제' }).click()
  await page.waitForURL((u) => u.pathname === '/ko/assets' && u.search === '')
  await expect(page.locator('.assets__table')).toBeVisible()
  await expect(page.locator('#q')).toHaveValue('')
  await expect(page.locator('#warranty')).toHaveValue('')
  expect(errors).toEqual([])
})

for (const width of [1280, 390]) {
  test(`나 — 끊을 곳 없는 120자 모델명 자산의 상세가 ${width}px 에서 옆으로 밀리지 않는다 (R-89 나)`, async ({ page }) => {
    const { id } = await r89Asset(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/assets/${id}`)
    const desc = page.locator('.page-head__text > p')
    await expect(desc).toContainText(MODEL)
    // 문서 폭이 화면 폭과 같다 — 머리 설명 줄이 화면 안에서 줄을 바꾼다
    const doc = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    expect(doc.scroll).toBe(doc.client)
    expect(await overflowsX(page)).toBe(false)
    const box = (await desc.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(doc.client)
  })
}

for (const width of [1280, 920]) {
  test(`다 — 체크 칸이 있는 표에서 "초기화 필요" 꼬리표가 운영 상태 칸 안에 든다(${width}px) (R-89 다)`, async ({ page }) => {
    const { assetNo } = await r89Asset(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/assets?q=${encodeURIComponent(NAME)}&status=WIPE_REQUIRED`)
    await expect(page.locator('.assets__table')).toHaveClass(/assets__table--pick/)
    const row = page.locator('.assets__table tbody tr').filter({ hasText: assetNo })
    const cell = row.locator('td').filter({ has: page.locator('.chip--wipe_required') })
    await expect(cell).toHaveAttribute('title', '초기화 필요')
    const fit = await cell.evaluate((td) => {
      const chip = td.querySelector('.chip')!
      const cs = getComputedStyle(td)
      return { chip: chip.getBoundingClientRect().width, inner: td.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }
    })
    expect(fit.chip).toBeLessThanOrEqual(fit.inner)
  })
}
