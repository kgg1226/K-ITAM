import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, shownDay, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-205 — 자산 상세 날짜 표기 세 건(03-decisions 13-263, QA 2026-12-18 #4 · #5 · #7).
 * ① 라이프사이클 ◆ 아래 기간은 일 단위만 — 같은 무상 수리 만료일이 위 카드와 ◆ 아래에서 같은 일수로 보인다.
 * ② 자산에 내용연수 만료일이 있으면(분류 년수가 없어도) 머리 빠진 값에 "내용연수" 가 없다. 말은 "취득일 없음".
 * ③ 반출 중 자산의 메타 줄 앞에 "반출 날짜".
 * QA 캡처 `qa-2026-12-18/04-asset-days-1280` 과 같은 꼴의 자산(무상 수리 30일 전 만료 · 내용연수 만료 400일 뒤 · 사흘 전 반출)을 만든다.
 * 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T = { id: string; version: number }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const blank = { classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null }

test('자산 상세 날짜 — ◆ 일 단위 · 카드와 같은 일수, "취득일 없음" 만, 메타 줄 반출일 (R-205)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const approver = await post(page, '/api/directory/people', { email: `e2e-r205-${tag}@example.com`, name: `라예시 ${tag}`, orgId: null, jobRoleId: null })
  const a = await post(page, '/api/lifecycle/assets', {
    ...blank, name: `예시 반출 서버 ${tag}`, warrantyUntil: kstDay({ days: -30 }), eolUntil: kstDay({ days: 400 }),
  })
  const outAt = kstDay({ days: -3 })
  const due = kstDay({ days: 10 })
  await post(page, `/api/lifecycle/assets/${a.id}/carry-out`, { outAt, reason: 'REPAIR', memo: null, approverId: approver.id, dueAt: due })

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`/ko/assets/${a.id}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    const life = page.getByRole('region', { name: '라이프사이클', exact: true })

    // ① ◆ 아래 — 일 단위만, 위 카드와 같은 일수
    const marks = life.locator('.asset-life__mark')
    await expect(marks.locator('.asset-life__mark-name')).toHaveText(['무상 수리 만료', '내용연수 만료'])
    await expect(marks.nth(0).locator('small')).toHaveText('30일 지남')
    await expect(marks.nth(1).locator('small')).toHaveText('400일 전')
    const card = page.getByRole('region', { name: '무상 수리(보증) 만료' }).locator('.asset-kpi__sub')
    await expect(card).toContainText('30일')

    // ② 분류 년수 없음 + 자산 만료일 있음 → "내용연수" 없음, 취득일만 "없음"
    await expect(life.locator('.asset-life__meta')).toHaveText(`등록 ${shownDay(kstDay())} · 취득일 없음`)
    await expect(life.locator('.asset-life__missing')).toHaveText(['없음'])
    await expect(life.locator('.asset-life__missing')).toHaveCSS('color', 'rgb(157, 100, 12)')

    // ③ 메타 줄 앞에 반출일 — 나머지 조각은 그대로
    const meta = page.locator('.loan-meta')
    await expect(meta.locator(':scope > span')).toHaveText([`반출 ${shownDay(outAt)}`, `반입 예정 ${shownDay(due)}`, '10일 남음'])
    expect(await overflowsX(page)).toBe(false)
    if (process.env.SHOT_DIR) {
      await page.screenshot({ path: `${process.env.SHOT_DIR}/r205-asset-${width}.png`, fullPage: width === 390 })
    }
  }
  expect(errors).toEqual([])
})
