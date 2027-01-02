import { expect, test, type Page } from '@playwright/test'
import { kstDay, openToday, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-428 — 분실로 확정한 자산을 처리할 일에서 제외한다(docs/flows/loss "분실로 확정한 자산", 03-decisions 13-461,
 * 기준 그림 docs/design/mockup/lost-asset-0102/).
 *
 * 자산 상세의 동작 버튼은 [폐기] 하나이고 반출 날짜는 회색으로만 보인다("반입 지연" · "n일 지남" · [연장] 없음). 퇴사 정리의 "회수할 자산" 은
 * 0 이고 그 자산은 버튼 없이 "분실" 태그로 남으며 [퇴사 확정] 을 쓸 수 있다. 오늘 할 일 "초기화 필요" 의 숫자는 클릭해 여는 목록의 건수와 같다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150). 캡처는 `SHOT_DIR` 이 있을 때만.
 */

const blank = { classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), `${url} ${await res.text()}`).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}
const version = async (page: Page, id: string) =>
  ((await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { version: number }).version
async function lose(page: Page, id: string, tag: string) {
  await post(page, '/api/loss/report', { assetId: id, reason: `E2E R-428 분실 ${tag}` })
  await post(page, '/api/loss/judge', { assetId: id, action: 'CONFIRM', reason: `E2E R-428 확정 ${tag}`, version: await version(page, id) })
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('분실로 확정한 자산 — 상세는 [폐기] 하나 · 반출 날짜는 회색, 퇴사 정리는 회수할 자산 0 · "분실" 태그 · 퇴사 확정 가능(R-428)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const person = await post(page, '/api/directory/people', {
    email: `e2e-r428-${tag}@example.com`, name: `E2E 분실 대상 ${tag}`, orgId: null, jobRoleId: null,
  })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 분실 노트북 ${tag}`, ...blank })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: person.id })
  await post(page, `/api/lifecycle/assets/${asset.id}/carry-out`, {
    outAt: kstDay({ days: -12 }), reason: 'TRIP', memo: null, approverId: person.id, dueAt: kstDay({ days: -3 }),
  })
  await lose(page, asset.id, tag)

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/assets/${asset.id}`)
    const actions = page.locator('.actions').first()
    await expect(actions.getByRole('button')).toHaveText(['폐기'])
    await expect(actions.getByRole('button', { name: '폐기' })).toHaveClass(/btn--danger/)
    for (const name of ['회수 접수', '수리 입고']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
    // 반출 날짜는 남고 "반입 지연" · "n일 지남" · [연장] 은 없다
    const meta = page.locator('.loan-meta')
    await expect(meta).toHaveClass(/loan-meta--lost/)
    await expect(meta).toContainText('반출')
    await expect(meta).not.toContainText('지남')
    await expect(meta.getByRole('button')).toHaveCount(0)
    await expect(page.locator('.page-head').getByText('반입 지연')).toHaveCount(0)
    for (const name of ['반입 기록', '반입 연장', '대여 연장']) await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
    await shot(page, `r428-detail-${width}`)

    await page.goto(`/ko/people/${person.id}?do=leave`)
    const box = page.getByRole('region', { name: '퇴사 정리' })
    const group = box.getByRole('region', { name: /^회수할 자산/ })
    await expect(group.locator('.offboard__count')).toHaveText('0')
    const row = group.locator('.offboard__row').filter({ hasText: `E2E 분실 노트북 ${tag}` })
    await expect(row.locator('.chip--lost')).toHaveText('분실')
    await expect(row.getByRole('button')).toHaveCount(0)
    const leave = page.getByRole('region', { name: '퇴사 처리' })
    await leave.getByLabel('파기 예정일').fill('2999/01/01')
    await expect(leave.getByRole('button', { name: '퇴사 확정' })).toBeEnabled()
    await shot(page, `r428-leave-${width}`)
  }
  expect(errors).toEqual([])
})

test('오늘 할 일 "초기화 필요" 의 숫자 = 클릭해 여는 목록의 건수 — 분실 자산은 둘 다에서 빠지고, 상태 필터만 걸면 들어간다(R-428)', async ({ page }) => {
  const tag = uniqueTag(7)
  const person = await post(page, '/api/directory/people', {
    email: `e2e-r428w-${tag}@example.com`, name: `E2E 초기화 대상 ${tag}`, orgId: null, jobRoleId: null,
  })
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 분실 초기화 ${tag}`, ...blank })
  for (const body of [{ action: 'ASSIGN', holderId: person.id }, { action: 'RETURN' }]) {
    await post(page, `/api/lifecycle/assets/${asset.id}/action`, body)
  }
  await lose(page, asset.id, tag)

  await page.goto('/ko')
  // 0건 항목은 접혀 있다(13-378) — 펼치고 본다
  await openToday(page)
  const card = page.locator('a.today-card', { has: page.locator('.today-card__label', { hasText: /^초기화 필요$/ }) })
  await expect(card).toHaveAttribute('href', '/ko/assets?status=WIPE_REQUIRED&exceptLost=1')
  const n = Number((await card.locator('.today-card__num').innerText()).replace(/,/g, ''))
  await page.goto('/ko/assets?status=WIPE_REQUIRED&exceptLost=1')
  const sentence = page.locator('.filter-sentence')
  await expect(sentence).toContainText('분실 제외')
  await expect(sentence).toContainText(`→ ${n.toLocaleString('ko-KR')}건`)
  await expect(page.getByRole('link', { name: `E2E 분실 초기화 ${tag}` })).toHaveCount(0)
  // "필터 해제" 는 주소로만 건 조건을 푼다 — 상태 필터(운영 상태 기준)만 남고 분실 자산이 보인다
  await page.locator('.work-condition').getByRole('link', { name: '필터 해제' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\?status=WIPE_REQUIRED$/)
  const all = Number(((await page.locator('.filter-sentence').innerText()).match(/→ ([\d,]+)건/)?.[1] ?? '0').replace(/,/g, ''))
  expect(all).toBeGreaterThan(n)
})
