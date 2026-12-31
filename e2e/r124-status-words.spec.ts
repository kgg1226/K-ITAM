import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, softwareNamed, uniqueTag, watchErrors } from './helpers'

/**
 * 남은 날의 사건의 말(01-structure R-124 · 03-decisions 13-224, 기준 그림 `mockup/status-words-1210/Q29-StatusWords.png`).
 *
 * - 소프트웨어 목록 갱신일 열 — 열 이름이 "갱신일" 이라 보이는 글은 "31일 전 · 오늘 · 31일 지남". 화면 읽기 프로그램은 "갱신 31일 지남" 을 읽는다.
 * - 자산 상세 라이프사이클 ◆ — 이름이 무엇이 끝나는지 말하므로 아래 글은 "1개월 전 · 오늘 · 1개월 지남"(R-190 — 예전 끝나는 날 줄).
 * - 숫자가 없는 상태(해지 꼬리표)는 글을 지우지 않는다.
 * - 여러 사건이 섞이는 곳(소프트웨어 목록 위 요약 카드 · 대시보드 곧 만료)은 지금대로 — 곧 만료는 dashboard · r110-labels 테스트가 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 이름은 지어낸 값이다.
 */

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function dropContracts(page: Page, softwareId: string) {
  const left = (await (await page.request.get(`/api/cost/contracts?targetId=${softwareId}&includeArchived=1`)).json()) as { id: string }[]
  for (const c of left) expect.soft((await page.request.delete(`/api/cost/contracts/${c.id}`)).status(), '계약 지우기').toBe(204)
}

/** 만든 자산을 폐기한다 — 무상 수리가 곧 끝나는 자산이 남으면 다음 실행의 대시보드 곧 만료 다섯 줄을 차지한다 */
async function dispose(page: Page, id: string) {
  const { assetNo, opStatus } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string; opStatus: string }
  if (opStatus === 'DISPOSED') return
  const d = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: null, reason: 'e2e 정리 — 잔여일 표기 테스트' },
  })
  expect.soft(d.status(), `${assetNo} 정리 — 폐기`).toBe(204)
}

async function contractFor(page: Page, name: string, renewIn: number): Promise<{ id: string }> {
  // 이름으로 다시 쓰고, 앞선 실행이 남긴 계약은 지운다 — 돌릴 때마다 곧 만료 줄이 쌓이지 않게(리뷰 R-104)
  const sw = await softwareNamed(page, name)
  await dropContracts(page, sw.id)
  const res = await page.request.post('/api/cost/contracts', {
    data: {
      name: `${name} 계약`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: kstDay({ days: renewIn - 365 }), endDate: kstDay({ days: renewIn }), renewDate: kstDay({ days: renewIn }), autoRenew: false, softwareIds: [sw.id],
    },
  })
  expect(res.status(), await res.text()).toBe(201)
  return sw
}

test('소프트웨어 목록 갱신일 열 — 보이는 글은 "31일 지남 · 오늘 · 3일 전 · 120일 전", 숨은 글은 "갱신 …"(13-224)', async ({ page }) => {
  const errors = watchErrors(page)
  const cases = [
    ['E2E 잔여일 지남', -31, '31일 지남', '갱신 31일 지남', 'd3'],
    ['E2E 잔여일 오늘', 0, '오늘', '오늘 갱신', 'd3'],
    ['E2E 잔여일 임박', 3, '3일 전', '갱신 3일 전', 'd3'],
    ['E2E 잔여일 여유', 120, '120일 전', '갱신 120일 전', 'd0'],
  ] as const
  const made: { id: string }[] = []
  for (const [name, days] of cases) made.push(await contractFor(page, name, days))

  try {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/software?view=table&q=${encodeURIComponent('E2E 잔여일')}`)
    for (const [name, , visible, spoken, tone] of cases) {
      const row = page.locator('tbody tr').filter({ has: page.locator('.software__name').getByText(name, { exact: true }) })
      const dday = row.locator('.dday')
      await expect(dday).toHaveCount(1)
      await expect(dday).toHaveClass(new RegExp(`\\b${tone}\\b`))
      // 보이는 글 — 사건의 말이 없다. 숨은 글 — 사건의 말이 있다. 보이는 글은 화면 읽기 프로그램에서 감춘다(두 번 읽히지 않게)
      await expect(dday.locator('[aria-hidden="true"]')).toHaveText(visible)
      await expect(dday.locator('.sr-only')).toHaveText(spoken)
      // 숨은 글은 눈에 보이지 않는다(1px 상자) — 보이는 자리는 사건의 말이 없는 글뿐이다
      expect((await dday.locator('.sr-only').boundingBox())!.width).toBeLessThanOrEqual(1)
    }
    if (width === 1280) await shot(page, 'r124-software-list-light-1280')
    else {
      expect(await overflowsX(page)).toBe(false)
      await shot(page, 'r124-software-list-light-390')
    }
  }
  } finally {
    // 지난 갱신 · 오늘 갱신 계약이 남으면 다음 실행의 대시보드 곧 만료 다섯 줄을 차지한다 — 지운다
    for (const sw of made) await dropContracts(page, sw.id)
  }
  expect(errors).toEqual([])
})

test('자산 상세 라이프사이클 ◆ — "31일 전 · 오늘 · 31일 지남", 지난 날은 붉은색(13-224 · 13-252 · 13-263 ①, 리뷰 R-190 · R-205)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const blank = { classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null }
  const make = async (warrantyUntil: string, eolUntil: string | null) => {
    const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name: `E2E 잔여일 ${tag}`, warrantyUntil, eolUntil } })
    expect(res.status(), await res.text()).toBe(201)
    return ((await res.json()) as { id: string }).id
  }
  // ◆ 이름이 무엇이 끝나는지 말하므로 아래 글은 남은 · 지난 기간만(lifecycle-1217 README), 일 단위로만(13-263 ①)
  const cases = [[31, '31일 전', false], [0, '오늘', false], [-31, '31일 지남', true]] as const
  // 멈춘 앞선 실행이 남긴 자산부터 폐기한다
  const left = (await (await page.request.get(`/api/lifecycle/assets?q=${encodeURIComponent('E2E 잔여일')}`)).json()) as { id: string; opStatus: string }[]
  for (const a of left) if (a.opStatus !== 'DISPOSED') await dispose(page, a.id)
  for (const [days, visible, past] of cases) {
    const id = await make(kstDay({ days }), kstDay({ days: -400 }))
    try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/ko/assets/${id}`)
    const marks = page.getByRole('region', { name: '라이프사이클' }).locator('.asset-life__mark')
    const warranty = marks.filter({ hasText: '무상 수리 만료' })
    await expect(warranty.locator('small')).toHaveText(visible)
    // 지난 무상 수리 만료는 is-ended(테두리만 · 회색, 13-409 · 리뷰 R-362) — 붉은 is-past 는 쓰지 않는다
    await expect(warranty).toHaveClass(past ? /\bis-ended\b/ : /^(?!.*\bis-ended\b)/)
    await expect(warranty).not.toHaveClass(/\bis-past\b/)
    // 1년 넘게 지난 내용연수 — 기간 그대로, 붉은색
    const eol = marks.filter({ hasText: '내용연수 만료' })
    await expect(eol.locator('small')).toHaveText('400일 지남')
    await expect(eol.locator('b')).toHaveCSS('color', 'rgb(181, 57, 43)')
    if (days === 31) {
      await shot(page, 'r124-asset-detail-light-1280')
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(`/ko/assets/${id}`)
      await expect(marks.first()).toBeVisible()
      expect(await overflowsX(page)).toBe(false)
      await shot(page, 'r124-asset-detail-light-390')
    }
    } finally {
      await dispose(page, id)
    }
  }
  expect(errors).toEqual([])
})

test('숫자가 없는 상태는 글을 남긴다 — 해지한 계약의 "해지" 꼬리표(13-224)', async ({ page }) => {
  const sw = await contractFor(page, 'E2E 잔여일 해지', 60)
  const list = (await (await page.request.get(`/api/cost/contracts?targetId=${sw.id}`)).json()) as { id: string; version: number }[]
  const res = await page.request.post(`/api/cost/contracts/${list[0]!.id}/state`, { data: { version: list[0]!.version, action: 'TERMINATE', on: kstDay({ days: -1 }) } })
  expect(res.ok(), await res.text()).toBe(true)
  await page.goto(`/ko/software?view=table&q=${encodeURIComponent('E2E 잔여일 해지')}`)
  const row = page.locator('tbody tr').filter({ has: page.locator('.software__name').getByText('E2E 잔여일 해지', { exact: true }) })
  await expect(row.locator('.tag--warn')).toContainText('해지')
  await dropContracts(page, sw.id)
})
