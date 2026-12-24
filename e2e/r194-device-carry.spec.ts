import { expect, test, type Page } from '@playwright/test'
import { pickPerson, kstDay, moveCarryDue, overflowsX, shownDay, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-194 — 기기 반출입 기록 · 반입 연장 · 분기 점검(03-flows 29 · 26, 03-decisions 13-256, screens "자산 상세" · "자산 목록" · "정기 점검").
 * ⋯ "반출 기록"(수리 맡김 · 승인자 · 반입 예정일) → 머리 · 목록 태그 "반출 중" · 메타 줄 → 30일 안(보조 단추 "연장") → 예정일 지남 "반입 지연"(주황)
 * → 반입 연장(⋯ · 이력 줄) → 정기 점검 줄 끝 링크(반출 자산 목록) → 반입 기록 뒤 태그 · 메타 줄 사라짐.
 * 30일 안 · 지남은 날이 흘러야 생기므로 반입 예정일 칸 하나만 옮긴다(`moveCarryDue`). 이름은 지어낸 값, 메일은 example.com.
 * 대시보드 "곧 만료" 는 가까운 순 다섯 줄이라 공용 DB 에서는 남의 지난 줄에 밀릴 수 있어 빈 DB(`E2E_EMPTY_DB=1`)에서만 본다.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const empty = process.env.E2E_EMPTY_DB === '1'

async function post<T = { id: string; version: number }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const blank = { classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function openMenu(page: Page, name: string) {
  await page.locator('.page-head .more__btn').click()
  await page.getByRole('menuitem', { name }).or(page.getByRole('link', { name })).first().click()
}

test('기기 반출입 — 반출 기록 · 태그 · 30일 안 · 반입 지연 · 연장 · 분기 점검 · 반입 (R-194)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const approver = await post(page, '/api/directory/people', { email: `e2e-r194-approver-${tag}@example.com`, name: `정다은 ${tag}`, orgId: null, jobRoleId: null })
  const server = await post(page, '/api/lifecycle/assets', { ...blank, name: `E2E 파일 서버 ${tag}` })

  // ① 반출 기록 — ⋯ 안. 반출일(기본 오늘) · 사유 · 승인자 · 반입 예정일, 기타면 메모 칸이 생긴다
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`/ko/assets/${server.id}`)
  await expect(page.locator('.loan-meta')).toHaveCount(0)
  await openMenu(page, '반출 기록')
  const dlg = page.getByRole('dialog', { name: '반출 기록' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByLabel('반출일')).toHaveValue(shownDay(kstDay()))
  // 반출일은 오늘 또는 앞 — 내일이면 칸 아래 붉은 글자. 반입 예정일은 반출일보다 앞설 수 없으므로 닷새 전에 반출한 것으로 적는다
  await dlg.getByLabel('반출일').fill(shownDay(kstDay({ days: 1 })))
  await dlg.getByLabel('반출일').blur()
  await expect(dlg.getByText('미래 날짜 불가')).toBeVisible()
  const outAt = kstDay({ days: -5 })
  await dlg.getByLabel('반출일').fill(shownDay(outAt))
  await dlg.getByLabel('반출일').blur()
  const save = dlg.getByRole('button', { name: '기록', exact: true })
  await expect(save).toBeDisabled()
  await dlg.getByLabel('사유').selectOption('OTHER')
  await expect(dlg.getByLabel('메모')).toBeVisible()
  await dlg.getByLabel('사유').selectOption('REPAIR')
  await expect(dlg.getByLabel('메모')).toHaveCount(0)
  await pickPerson(dlg, dlg.locator('button[id$="-approver"]'), `정다은 ${tag}`, approver.id)
  await dlg.getByLabel('반입 예정일').fill(shownDay(kstDay({ days: -6 })))
  await dlg.getByLabel('반입 예정일').blur()
  await expect(dlg.getByText('반출일보다 앞설 수 없습니다')).toBeVisible()
  await expect(save).toBeDisabled()
  const due1 = kstDay({ days: 60 })
  await dlg.getByLabel('반입 예정일').fill(shownDay(due1))
  await dlg.getByLabel('반입 예정일').blur()
  await expect(save).toBeEnabled()
  await shot(page, 'r194-carry-out-light-1280')
  await save.click()
  await expect(dlg).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${server.id}$`))

  // ② 머리 태그 "반출 중"(무채색) · 메타 줄 · 이력 줄 "반출 · 수리 맡김 · 승인 이름 · 반입 예정 날짜"
  const head = page.locator('.page-head')
  await expect(head.locator('.tag', { hasText: '반출 중' })).toBeVisible()
  await expect(head.locator('.tag--late')).toHaveCount(0)
  // 운영 상태는 그대로(재고)
  await expect(head.locator('.chip--in_stock')).toBeVisible()
  const meta = page.locator('.loan-meta')
  // 앞에 반출일(13-263 ③ · 리뷰 R-205)
  await expect(meta.locator(':scope > span')).toHaveText([`반출 ${shownDay(outAt)}`, `반입 예정 ${shownDay(due1)}`])
  await expect(meta.getByRole('button', { name: '연장' })).toHaveCount(0)
  const outLine = page.locator('.asset-history li', { hasText: '반출' }).filter({ hasText: '수리 맡김' })
  await expect(outLine.locator('.asset-history__loan > span')).toHaveText(['수리 맡김', `승인 정다은 ${tag}`, `반입 예정 ${shownDay(due1)}`])
  await shot(page, 'r194-detail-out-light-1280')

  // ③ 목록 행 태그
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 파일 서버 ${tag}`)}`)
  const listRow = page.getByRole('row').filter({ hasText: `E2E 파일 서버 ${tag}` })
  await expect(listRow.locator('.tag', { hasText: '반출 중' })).toBeVisible()

  // ④ 30일 안 — "n일 남음" · 보조 단추 "연장"
  await moveCarryDue(server.id, kstDay({ days: 12 }))
  await page.goto(`/ko/assets/${server.id}`)
  await expect(meta).toContainText('12일 남음')
  await expect(meta.getByRole('button', { name: '연장' })).toBeVisible()

  // ⑤ 지남 — 머리 태그 "반입 지연"(주황) · "n일 지남" 조각만 주황
  await moveCarryDue(server.id, kstDay({ days: -3 }))
  await page.reload()
  const late = head.locator('.tag--late')
  await expect(late).toHaveText('반입 지연')
  await expect(late).toHaveCSS('color', 'rgb(157, 100, 12)')
  await expect(meta.locator('.loan-meta__past')).toHaveText('3일 지남')
  await shot(page, 'r194-detail-late-light-1280')
  await page.setViewportSize({ width: 390, height: 900 })
  await page.reload()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r194-detail-late-light-390')
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 파일 서버 ${tag}`)}`)
  await expect(listRow.locator('.tag--late')).toHaveText('반입 지연')
  await shot(page, 'r194-list-light-1280')

  // ⑥ 곧 만료 "반입" 줄 — 빈 DB 에서만(가까운 순 다섯 줄)
  if (empty) {
    await page.goto('/ko')
    const line = page.getByRole('region', { name: '곧 만료' }).getByRole('row').filter({ hasText: `E2E 파일 서버 ${tag}` })
    await expect(line.locator('.soon-card__kind')).toHaveText('반입')
    await expect(line).toContainText('3일 지남')
    await shot(page, 'r194-dashboard-light-1280')
  }

  // ⑦ 반입 연장 — ⋯ "반입 연장", 대여 연장과 같은 창. 이력 줄 "앞 날짜 → 새 날짜 · 사유", 메타 줄 "연장 1회"
  await page.goto(`/ko/assets/${server.id}`)
  await openMenu(page, '반입 연장')
  const ext = page.getByRole('dialog', { name: '반입 연장' })
  await expect(ext).toBeVisible()
  await expect(ext.locator('.loan-extend__now')).toContainText('지금 반입 예정 날짜')
  await expect(ext.getByText('승인자')).toHaveCount(0)
  const due2 = kstDay({ days: 20 })
  await ext.getByLabel('새 반입 예정일').fill(shownDay(due2))
  await ext.getByLabel('새 반입 예정일').blur()
  await ext.getByLabel('연장 사유').fill('부품 입고 지연')
  await shot(page, 'r194-extend-light-1280')
  await ext.getByRole('button', { name: '저장', exact: true }).click()
  await expect(ext).toBeHidden()
  await expect(meta.locator(':scope > span')).toHaveText([`반출 ${shownDay(outAt)}`, `반입 예정 ${shownDay(due2)}`, '연장 1회', '20일 남음'])
  await expect(head.locator('.tag--late')).toHaveCount(0)
  const extLine = page.locator('.asset-history li', { hasText: '반입 연장' })
  await expect(extLine.locator('.asset-history__loan > span')).toHaveText([`${shownDay(kstDay({ days: -3 }))} → ${shownDay(due2)}`, '부품 입고 지연'])

  // ⑧ 정기 점검 — 분기 구획의 "반출입 이력 점검", 줄 끝 링크는 반출 중 · 반입 지연 자산 목록
  await page.goto('/ko/settings/checks')
  const row = page.locator('tr.checks__row[data-task="CARRY_REVIEW"]')
  await expect(row.locator('.checks__task')).toHaveText('반출입 이력 점검')
  const link = row.getByRole('link', { name: '반출 자산 목록 →' })
  await expect(link).toHaveAttribute('href', '/ko/assets?carry=1')
  await shot(page, 'r194-checks-light-1280')
  await link.click()
  await page.waitForURL(/\/ko\/assets\?carry=1$/)
  await expect(page.getByRole('row').filter({ hasText: `E2E 파일 서버 ${tag}` })).toHaveCount(1)

  // ⑨ 반입 기록 — 반입일(기본 오늘). 태그 · 메타 줄이 사라지고 이력에 "반입"
  await page.goto(`/ko/assets/${server.id}`)
  await openMenu(page, '반입 기록')
  const back = page.getByRole('dialog', { name: '반입 기록' })
  await expect(back.getByLabel('반입일')).toHaveValue(shownDay(kstDay()))
  await back.getByRole('button', { name: '기록', exact: true }).click()
  await expect(back).toBeHidden()
  await expect(meta).toHaveCount(0)
  await expect(head.locator('.tag', { hasText: /반출 중|반입 지연/ })).toHaveCount(0)
  await expect(page.locator('.asset-history__what strong').filter({ hasText: /^반입$/ })).toHaveCount(1)
  if (empty) {
    await page.goto('/ko')
    await expect(page.getByRole('region', { name: '곧 만료' }).getByText(`E2E 파일 서버 ${tag}`)).toHaveCount(0)
  }

  expect(errors).toEqual([])
})
