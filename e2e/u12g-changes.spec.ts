import { expect, test } from '@playwright/test'

/**
 * U-12g(step-U · 03-decisions ⑩ S-9 · 13-25) — 변경 이력의 국문 작업명 · 변경 내용 한 줄 · 펼침의 항목별 변경 전 · 후 표.
 * 영문 이벤트 코드는 화면에 보이지 않는다(06-glossary "변경 이력의 작업명"). 기술 칸(version · updatedAt …)은 표에 없다.
 * 시드 기록의 수행자 "시스템(초기 자료)"(13-26)는 e2e DB 를 다시 시드하지 않으므로 DB 테스트(tests/app/change-view.db.test.ts)이 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류 한 줄만 본다.
 */

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

test('분류 이름을 바꾸면 변경 이력 줄에 작업명 "수정"(13-70) 과 "이름 전 → 후" 가 보이고, 상세를 펼치면 항목별 전 · 후 표가 나온다', async ({ page }) => {
  const t = letters()
  const oldName = `E2E 변경 ${t}`
  const newName = `E2E 변경 ${t} 새`
  const made = await page.request.post('/api/classification/classes', { data: { parentId: null, name: oldName, code: t } })
  expect(made.status()).toBe(201)
  const { id, version } = (await made.json()) as { id: string; version: number }
  const renamed = await page.request.patch(`/api/classification/classes/${id}`, { data: { version, name: newName } })
  expect(renamed.status()).toBe(200)

  await page.goto('/ko/settings/changes?entity=classification')
  const row = page.locator('.changes__table > tbody > tr')
    .filter({ has: page.locator('.changes__work', { hasText: /^수정$/ }) })
    .filter({ hasText: `${newName} (${t})` })
  await expect(row).toHaveCount(1)
  // 대상은 "대상 종류 · 대상"(정본 Ex10 "분류 · 개발용"), 변경 내용은 바뀐 항목 한 줄
  await expect(row).toContainText(`분류 · ${newName} (${t})`)
  await expect(row.locator('.changes__summary')).toHaveText(`이름 ${oldName} → ${newName}`)
  // 변경 전 값은 긋는다(정본 Ex10)
  await expect(row.locator('.changes__summary s')).toHaveText(oldName)
  await expect(page.locator('.changes__table')).not.toContainText('CLASS_UPDATE')

  // 펼치면 항목 · 변경 전 · 변경 후 표 — 바뀐 칸만, 기술 칸은 없다
  await row.getByRole('link', { name: '상세' }).click()
  await expect(page).toHaveURL(/detail=/)
  const detail = page.locator('.changes__detail')
  await expect(detail.getByRole('heading', { name: '상세 변경 내용' })).toBeVisible()
  const items = detail.locator('.changes__items')
  await expect(items.locator('thead th')).toHaveText(['항목', '변경 전', '변경 후'])
  await expect(items.locator('tbody tr')).toHaveCount(1)
  await expect(items.locator('tbody tr th')).toHaveText('이름')
  await expect(items.locator('tbody tr td')).toHaveText([oldName, newName])
  await expect(detail).not.toContainText('version')
  await expect(detail).not.toContainText('updatedAt')

  // 줄 끝 ▾ "접기" — 다시 링크 하나로 닫는다(자바스크립트 없이)
  await page.locator('.changes__table > tbody > tr.is-open').getByRole('link', { name: '접기' }).click()
  await expect(page.locator('.changes__detail')).toHaveCount(0)
})

test('대상 종류 버튼은 기록이 있는 종류만 — 기간 밖이면 고른 종류만 0건으로 남는다(리뷰 59)', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: '대상 종류' })
  // 기록이 없는 기간 · 속성 정의를 고름 → "전체 0" 과 고른 "속성 정의 0" 만
  await page.goto('/ko/settings/changes?entity=attr_def&from=2000-01-01&to=2000-01-02')
  await expect(nav.locator('.status-btn')).toHaveText([/^전체\s*0$/, /^속성 정의\s*0$/])

  // 기간을 풀면 기록이 있는 종류만 — 0건 버튼이 없고, 많은 순이다
  await page.goto('/ko/settings/changes')
  const counts = (await nav.locator('.status-btn:not(.status-btn--more) .status-btn__count').allTextContents())
    .map((t) => Number(t.replace(/\D/g, '')))
  const [total, ...kinds] = counts
  expect(kinds.length).toBeGreaterThan(0)
  expect(kinds.every((n) => n > 0)).toBe(true)
  expect(kinds).toEqual([...kinds].sort((a, b) => b - a))
  expect(total).toBeGreaterThanOrEqual(kinds.reduce((s, n) => s + n, 0))
})
