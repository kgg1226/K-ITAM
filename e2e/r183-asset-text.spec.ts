import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-183 — 자산 목록 · 자산 상세 글 줄이기(03-decisions 13-247, design-system v3.9 "화면 글",
 * `docs/design/mockup/text-min-1217/README.md` "자산 목록" · "자산 상세").
 * - 자산 목록: 머리 설명이 없고, 운영 상태 카드 머리는 "n대", 무상 수리 카드 머리는 "만료일 없음 n대"(없으면 머리 글 없음).
 * - 자산 상세: 끝나는 날 정의 셋 · "교체 안 함" 뜻은 화면 글이 아니라 `title`, 구매 정보 안내 두 문장이 없고 값이 없으면 "—",
 *   첨부 안내는 "10MB 까지".
 * 이 테스트가 만든 분류 · 자산만 본다(이름은 지어낸 값). 값이 적을 때는 **빈 테스트 DB 에서만** — `E2E_EMPTY_DB=1`.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r183/).
 */

const LIST_GONE = ['하드웨어와 정보 자산의 목록을 조회하고 관리합니다', '항목을 누르면 목록이 좁혀집니다', '오늘 기준', '만료일 없는 자산']
const DETAIL_GONE = [
  '제조사 무상 A/S 가 끝나는 날',
  'OS · 기기의 보안 업데이트가 끝나는 날',
  '회계상 쓰는 기간이 끝나는 날',
  '내용연수가 끝나도 다시 사지 않습니다',
  '구매가가 없습니다',
  '연동한 계약이 없으면 이 자리에 직접 입력합니다',
  '한 파일 10MB 까지',
  '브라우저에서 열지 않습니다',
]

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

/** 분류 하나와 자산 셋 — 사용 중 둘 · 재고 하나, 무상 수리 만료는 임박 · 먼 날 · 없음 */
async function seed(page: Page, tag: string) {
  const cls = await post<{ id: string }>(page, '/api/classification/classes', { parentId: null, name: `E2E 글 줄이기 ${tag}`, code: await unusedClassCode(page, 'T') })
  const person = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r183-${tag}@example.com`, name: `글 줄이기 ${tag}`, orgId: null, jobRoleId: null })
  const ids: string[] = []
  const plan: [string, string | null, string | null, boolean][] = [
    ['개발용 노트북 14인치', kstDay({ days: 40 }), kstDay({ days: 900 }), true],
    ['사무용 모니터 27인치', kstDay({ days: 400 }), null, true],
    ['회의실 노트북', null, null, false],
  ]
  for (const [name, warrantyUntil, eolUntil, assign] of plan) {
    const a = await post<{ id: string }>(page, '/api/lifecycle/assets', {
      name: `${name} ${tag}`, classId: cls.id, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil, eolUntil,
    })
    if (assign) await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'ASSIGN', holderId: person.id })
    ids.push(a.id)
  }
  return { classId: cls.id, ids }
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

async function checkDetail(page: Page) {
  const main = page.locator('main')
  for (const text of DETAIL_GONE) await expect(main.getByText(text, { exact: false }), text).toHaveCount(0)
  // 정의는 줄 이름 · 이름표의 title 로만
  // 라이프사이클 ◆ 이름(13-252 · 리뷰 R-190 — 예전 끝나는 날 줄 이름)
  const ends = page.getByRole('region', { name: '라이프사이클' })
  await expect(ends.locator('.asset-life__mark-name', { hasText: '무상 수리 만료' })).toHaveAttribute('title', '제조사 무상 A/S 가 끝나는 날')
  // 첨부 — 안내는 "10MB 까지" 한 마디
  await expect(page.locator('.attachments .form-help').filter({ hasText: /^10MB 까지$/ })).toHaveCount(1)
}

for (const width of [1280, 390]) {
  test(`자산 목록 · 상세 — 뺀 글이 없고 값은 그대로 — ${width}px (R-183)`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors = watchErrors(page)
    const tag = uniqueTag(5)
    const { classId, ids } = await seed(page, tag)
    await page.setViewportSize({ width, height: 900 })

    await page.goto(`/ko/assets?classId=${classId}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await expect(page.getByRole('heading', { level: 1, name: '자산' })).toBeVisible()
    const list = page.locator('.assets')
    for (const text of LIST_GONE) await expect(list.getByText(text, { exact: false }), text).toHaveCount(0)
    await expect(page.locator('.assets > .page-head p')).toHaveCount(0)
    await expect(card(page, '운영 상태').locator('.info-card__note')).toHaveText('3대')
    await expect(card(page, '무상 수리 만료').locator('.info-card__note')).toHaveText('만료일 없음 1대')
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r183-assets-light-${width}`)

    // 상세 — 날짜가 있고 구매 정보가 빈 자산
    await page.goto(`/ko/assets/${ids[0]}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await checkDetail(page)
    const ends = page.getByRole('region', { name: '라이프사이클' })
    await expect(ends.locator('.asset-life__mark', { hasText: '무상 수리 만료' }).locator('small')).toHaveText(/^\d+일 전$/) // 일 단위만(리뷰 R-205)
    await expect(page.locator('label.inline-check', { has: page.getByRole('checkbox', { name: '교체 안 함' }) }))
      .toHaveAttribute('title', '내용연수가 끝나도 다시 사지 않습니다 — 교체 예상가에서 뺍니다')
    const buy = page.getByRole('region', { name: '구매 정보' })
    await expect(buy.locator('.purchase__none')).toHaveText('—')
    // 입력 칸은 접혀 있고 값 줄 끝에 "입력" 만(13-407 ② · 리뷰 R-360)
    await expect(buy.getByRole('button', { name: '구매 정보 입력' })).toBeVisible()
    await expect(buy.getByLabel('구매가(원)')).toBeHidden()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r183-asset-detail-light-${width}`)
    expect(errors).toEqual([])
  })
}

test('값이 적을 때 — 만료일 없는 자산이 없으면 무상 수리 카드 머리 글이 없다 (R-183, 빈 DB)', async ({ page }) => {
  test.skip(!process.env.E2E_EMPTY_DB, '빈 테스트 DB(E2E_EMPTY_DB=1)에서만')
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  // 빈 DB — 자산이 없으면 세 카드 모두 빈 상태 첫 줄, 머리 글 없음
  await page.goto('/ko/assets')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  for (const text of LIST_GONE) await expect(page.locator('.assets').getByText(text, { exact: false }), text).toHaveCount(0)
  await expect(card(page, '무상 수리 만료').locator('.info-card__note')).toHaveCount(0)
  await shot(page, 'r183-assets-empty-light-1280')

  // 날짜 · 구매 정보 모두 없는 자산 하나
  const tag = uniqueTag(5)
  const cls = await post<{ id: string }>(page, '/api/classification/classes', { parentId: null, name: `E2E 빈 자산 ${tag}`, code: await unusedClassCode(page, 'E') })
  const a = await post<{ id: string }>(page, '/api/lifecycle/assets', {
    name: `빈 노트북 ${tag}`, classId: cls.id, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await page.goto(`/ko/assets/${a.id}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await checkDetail(page)
  await expect(page.getByRole('region', { name: '구매 정보' }).locator('.purchase__none')).toHaveText('—')
  await shot(page, 'r183-asset-detail-empty-light-1280')
  expect(errors).toEqual([])
})
