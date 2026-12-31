import { expect, test, type Page } from '@playwright/test'
import { backdateAssetEvents, kstDay, overflowsX, unusedClassCode, uniqueTag, watchErrors } from './helpers'

/**
 * 자산 상세 "라이프사이클" 시간축 띠(03-decisions 13-252 · 리뷰 R-190, 규격 docs/design/mockup/lifecycle-1217/README.md).
 *
 * - 상태를 여러 번 바꾼 자산 — 띠 구간 수 · 사용 중 구간의 사용자 이름 · 범례(상태별 머문 기간 합, 긴 순)
 * - 지난 무상 수리 만료 ◆ 는 붉은색, 머리는 "취득 · 내용연수 · 경과 %"
 * - 폐기 자산은 띠 끝 태그 하나 — ◆ · 오늘 선 · 남은 기간 선이 없다
 * - 취득일이 없으면 등록일부터, 머리에 "취득일 없음"(내용연수 만료일이 있으면 "내용연수" 는 적지 않음 — 13-263 ②)
 * - 밝은 · 어두운 × 1280 · 390px 가로 넘침 없음
 *
 * 구간은 이력 시각으로 만들어지므로 이력은 api 로 남긴 뒤 그 자산의 이력 시각만 지난 날로 당긴다(`backdateAssetEvents`).
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.locator('.asset-life').screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
const shotPage = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function post<T = unknown>(page: Page, url: string, data: unknown, status = 201): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), `${url} ${await res.text()}`).toBe(status)
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}
const act = (page: Page, id: string, data: Record<string, unknown>) => post(page, `/api/lifecycle/assets/${id}/action`, data, 204)

const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null }
const slash = (d: string) => d.replaceAll('-', '/')

/** 33개월 전에 취득해 두 사람이 쓰고 수리 한 번 · 초기화 한 번을 거친 노트북 */
async function seed(page: Page, tag: string) {
  const cls = await post<{ id: string; version: number }>(page, '/api/classification/classes', {
    parentId: null, name: `E2E 노트북 수명 ${tag}`, code: await unusedClassCode(page, 'L'),
  })
  // 내용연수는 분류 수정으로 적는다(등록 칸에는 없다)
  const set = await page.request.patch(`/api/classification/classes/${cls.id}`, { data: { version: cls.version ?? 0, usefulLifeYears: 4 } })
  expect(set.status(), await set.text()).toBe(200)
  const a = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r190-a-${tag}@example.com`, name: `가예시 ${tag}`, orgId: null, jobRoleId: null })
  const b = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r190-b-${tag}@example.com`, name: `나예시 ${tag}`, orgId: null, jobRoleId: null })
  const acquired = kstDay({ months: -33 })
  const asset = await post<{ id: string }>(page, '/api/lifecycle/assets', {
    ...blank, name: `예시 노트북 ${tag}`, classId: cls.id,
    warrantyUntil: kstDay({ months: -2 }), eolUntil: kstDay({ months: 15 }), extra: { cost: { purchasedAt: acquired } },
  })
  await act(page, asset.id, { action: 'ASSIGN', holderId: a.id })
  await act(page, asset.id, { action: 'RETURN' })
  await act(page, asset.id, { action: 'WIPE_DONE' })
  await act(page, asset.id, { action: 'ASSIGN', holderId: b.id })
  await act(page, asset.id, { action: 'REPAIR_IN' })
  await act(page, asset.id, { action: 'REPAIR_OUT', repairTo: 'IN_USE' })
  // 등록 · 취득일 적기(같은 등록 요청) · 배정 · 회수 · 초기화 · 배정 · 수리 · 수리 끝
  await backdateAssetEvents(asset.id, [
    kstDay({ months: -33, days: 2 }), kstDay({ months: -33, days: 2 }), kstDay({ months: -33, days: 6 }), kstDay({ months: -14 }), kstDay({ months: -14, days: 10 }),
    kstDay({ months: -12 }), kstDay({ months: -6 }), kstDay({ months: -5 }),
  ])
  return { id: asset.id, acquired, a: `가예시 ${tag}`, b: `나예시 ${tag}` }
}

test('상태를 여러 번 바꾼 자산 — 구간 일곱 · 사용자 이름 · 범례 긴 순 · 지난 ◆ 붉은색, 밝은 · 어두운 × 1280 · 390px (R-190)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const s = await seed(page, tag)
  const url = `/ko/assets/${s.id}`
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

  const life = page.getByRole('region', { name: '라이프사이클', exact: true })
  // 머리 — 취득일 · 내용연수 · 경과 %
  await expect(life.locator('.asset-life__meta')).toHaveText(new RegExp(`^취득 ${slash(s.acquired)} · 내용연수 4년 · 경과 \\d+%$`))
  // 띠 — 재고 · 사용 중(가) · 초기화 필요 · 재고 · 사용 중(나) · 수리 중 · 사용 중(나)
  const spans = life.locator('.asset-life__span')
  await expect(spans).toHaveClass([/is-cg/, /is-c1/, /is-c3/, /is-cg/, /is-c1/, /is-c2/, /is-c1/])
  await expect(spans.nth(1).locator('.asset-life__who')).toHaveText(s.a)
  await expect(spans.nth(4).locator('.asset-life__who')).toHaveText(s.b)
  await expect(spans.nth(1)).toHaveAttribute('title', new RegExp(`^사용 중 · \\d{4}/\\d{2}/\\d{2} ~ \\d{4}/\\d{2}/\\d{2} · ${s.a}$`))
  // 구간 사이 2px 틈 — 이웃 구간이 겹치지 않는다
  const boxes = await Promise.all((await spans.all()).map(async (el) => (await el.boundingBox())!))
  for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x, `구간 ${i} 이 앞 구간과 겹친다`).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width - 0.5)
  // 범례 — 상태 이름을 글로(색만으로 가르지 않는다), 머문 기간 긴 순
  await expect(life.locator('.asset-life__legend li')).toHaveText([/^사용 중 \d+년( \d+개월)?$/, /^재고 /, /^수리 중 1개월$/, /^초기화 필요 10일$/])
  // ◆ — 지난 무상 수리 만료는 테두리만 · 회색 글자(13-409 · 리뷰 R-362), 내용연수 만료는 남은 기간
  const marks = life.locator('.asset-life__mark')
  await expect(marks.locator('.asset-life__mark-name')).toHaveText(['무상 수리 만료', '내용연수 만료'])
  await expect(marks.nth(0)).toHaveClass(/\bis-ended\b/)
  await expect(marks.nth(0)).not.toHaveClass(/\bis-past\b/)
  await expect(marks.nth(0).locator('small')).toHaveText(/^\d+일 지남$/) // 일 단위만(13-263 ① · 리뷰 R-205)
  await expect(marks.nth(0).locator('b')).toHaveCSS('color', 'rgb(36, 36, 36)') // --tx
  await expect(marks.nth(0).locator('small')).toHaveCSS('color', 'rgb(113, 112, 115)') // --tx3
  const ended = life.locator('.asset-life__diamond.is-ended')
  await expect(ended).toHaveCSS('background-color', 'rgb(255, 255, 255)') // --bg
  await expect(ended).toHaveCSS('border-top-color', 'rgb(106, 106, 106)') // --tx2
  await expect(life.locator('.asset-life__diamond.is-past')).toHaveCount(0)
  await expect(marks.nth(1)).not.toHaveClass(/\bis-past\b/)
  await expect(marks.nth(1).locator('small')).toHaveText(/^\d{3}일 전$/)
  // 오늘 선 · 남은 기간 선
  await expect(life.locator('.asset-life__today')).toHaveText('오늘')
  await expect(life.locator('.asset-life__rest')).toHaveCount(1)
  // 화면 글은 13-247 대로 — 설명 문장이 없다
  await expect(life.locator('.info-card__head p')).toHaveCount(1)
  await expect(life.locator('.asset-life__chart p, .asset-life__legend p')).toHaveCount(0)
  await shot(page, 'r190-life-light-1280')
  await shotPage(page, 'r190-detail-light-1280')

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      if (theme === 'dark') await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      // ◆ 글자는 카드 안에 머문다
      const card = (await life.boundingBox())!
      for (const m of await marks.all()) {
        const b = (await m.boundingBox())!
        expect(b.x, `${theme} ${width}px ◆ 글자가 왼쪽으로 넘침`).toBeGreaterThanOrEqual(card.x)
        expect(b.x + b.width, `${theme} ${width}px ◆ 글자가 오른쪽으로 넘침`).toBeLessThanOrEqual(card.x + card.width)
      }
      if (!(theme === 'light' && width === 1280)) await shot(page, `r190-life-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('폐기 자산은 띠 끝 태그 하나 — ◆ · 오늘 선 · 남은 기간 선이 없다, 취득일이 없으면 등록일부터 "취득일 없음"(R-190 · R-205)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const a = await post<{ id: string; assetNo?: string }>(page, '/api/lifecycle/assets', {
    ...blank, classId: null, name: `예시 폐기 장비 ${tag}`, warrantyUntil: kstDay({ months: 6 }), eolUntil: kstDay({ months: 20 }),
  })
  await page.setViewportSize({ width: 1280, height: 1000 })
  // 취득일 없음 — 등록일부터, 끝나는 날 ◆ 둘
  await page.goto(`/ko/assets/${a.id}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const life = page.getByRole('region', { name: '라이프사이클', exact: true })
  await expect(life.locator('.asset-life__meta')).toHaveText(`등록 ${slash(kstDay())} · 취득일 없음`) // 내용연수 만료일이 있어 "내용연수" 는 없음(13-263 ② · 리뷰 R-205)
  await expect(life.locator('.asset-life__missing')).toHaveCSS('color', 'rgb(157, 100, 12)')
  await expect(life.locator('.asset-life__diamond')).toHaveCount(2)
  await shot(page, 'r190-life-no-acquired')

  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${a.id}`)).json()) as { assetNo: string }
  await act(page, a.id, { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: null, reason: 'e2e 라이프사이클 폐기 테스트' })
  await page.goto(`/ko/assets/${a.id}`)
  await expect(life.locator('.asset-life__end .chip')).toHaveText('폐기')
  await expect(life.locator('.asset-life__diamond')).toHaveCount(0)
  await expect(life.locator('.asset-life__mark')).toHaveCount(0)
  await expect(life.locator('.asset-life__today')).toHaveCount(0)
  await expect(life.locator('.asset-life__rest')).toHaveCount(0)
  await shot(page, 'r190-life-disposed')
  expect(errors).toEqual([])
})
