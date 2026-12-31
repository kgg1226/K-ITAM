import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-366 — 분실 외 사고를 모든 화면에서 "사고 · 종류" 로 표시한다(03-decisions 13-412).
 * - 자산 목록: 태그 · title "사고 · 악성코드", "분실" 필터에는 종류가 분실인 자산만.
 * - 자산 이력: "사고 신고 · 악성코드" · "조치 완료 · 유출 의심".
 * - 대시보드 최근 변경: "사고 신고", 종류는 title.
 * 이 테스트가 만든 자산만 본다(이름의 꼬리 글자로 찾는다). 이름은 지어낸 값이다.
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function asset(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name, classId: null } })
  expect(res.status()).toBeLessThan(300)
  return ((await res.json()) as { id: string }).id
}

const report = async (page: Page, assetId: string, kind?: string) =>
  expect((await page.request.post('/api/loss/report', { data: { assetId, reason: '예시 경위', ...(kind ? { kind } : {}) } })).ok()).toBe(true)

test('분실 외 사고 — 자산 목록 · 자산 이력 · 대시보드가 "사고 · 종류" 로 보이고 분실에 세지 않는다 (R-366)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const malware = await asset(page, `예시 노트북 ${tag} 가`)
  const lost = await asset(page, `예시 노트북 ${tag} 나`)
  const leak = await asset(page, `예시 노트북 ${tag} 다`)
  await report(page, malware, 'MALWARE')
  await report(page, lost)
  await report(page, leak, 'LEAK')

  // 유출 의심은 조치 완료까지 — 이력에 "조치 완료 · 유출 의심"
  await page.goto('/ko/incidents?kind=LEAK')
  const leakRow = page.locator('#awaiting + * .incidents__table tbody tr').filter({ hasText: `${tag} 다` })
  await leakRow.locator('.incidents__judge input').fill('외부 공유 링크 회수')
  await leakRow.getByRole('button', { name: '조치 완료' }).click()
  await expect(leakRow).toHaveCount(0, { timeout: 15_000 })

  // 자산 목록 — 태그와 title
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets?q=${encodeURIComponent(tag)}`)
  const rowOf = (s: string) => page.locator('table tbody tr').filter({ hasText: `${tag} ${s}` })
  await expect(rowOf('가').locator('.chip--suspect_lost')).toHaveText('사고 · 악성코드')
  await expect(rowOf('나').locator('.chip--suspect_lost')).toHaveText('분실 의심')
  await expect(rowOf('다').locator('.chip--suspect_lost, .chip--lost')).toHaveCount(0)
  const tags = rowOf('가').locator('[title*="사고 · 악성코드"]')
  await expect(tags).toHaveCount(1)
  expect(await overflowsX(page)).toBe(false)

  // "분실" 필터 — 분실 의심인 "나" 만
  await page.goto(`/ko/assets?q=${encodeURIComponent(tag)}&status=LOST`)
  await expect(rowOf('나')).toHaveCount(1)
  await expect(rowOf('가')).toHaveCount(0)

  // 자산 이력
  const history = (id: string) => page.goto(`/ko/assets/${id}`).then(() => page.locator('.asset-history__what strong'))
  await expect(await history(malware)).toContainText(['사고 신고 · 악성코드'])
  await expect(await history(leak)).toContainText(['조치 완료 · 유출 의심', '사고 신고 · 유출 의심'])
  await expect(await history(lost)).toContainText(['분실 신고'])

  // 대시보드 최근 변경 — "사고 신고", 종류는 title
  await page.goto('/ko')
  const recent = (id: string) => page.locator('.recent-list li').filter({ has: page.locator(`a[href$="/assets/${id}"]`) })
  // 최근 5줄 안 — 이 테스트가 방금 만든 신고다(뒤로 유출 의심 조치 완료는 최근 변경에 없다)
  await expect(recent(malware).locator('.tag')).toHaveText('사고 신고')
  await expect(recent(malware).locator('.tag')).toHaveAttribute('title', '악성코드')
  await expect(recent(lost).locator('.tag')).toHaveText('분실 신고')
  await expect(recent(lost).locator('.tag')).not.toHaveAttribute('title', /.+/)

  expect(errors).toEqual([])
})
