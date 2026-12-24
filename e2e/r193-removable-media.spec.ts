import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { pickPerson, kstDay, moveLoanDue, overflowsX, shownDay, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-193 — 보조저장매체 대여 · 연장 · 실태 점검(03-flows 28 · 26, 03-decisions 13-255, screens "자산 상세" · "분류 관리" · "정기 점검").
 * 분류 표시(위 분류에 켜면 하위가 물려받음) → 배정 칸 셋(승인자 · 사유 · 반납 예정일) → 메타 줄 → 대여 연장 두 번(⋯ · 이력 둘 · "연장 2회")
 * → 30일 안(남은 날 · 보조 단추 "연장") → 예정일 지남(주황 조각 · 곧 만료 "반납") → 정기 점검 줄 끝 링크(관리대장) → 회수 뒤 줄 사라짐.
 * 30일 안 · 지남은 날이 흘러야 생기므로 반납 예정일 칸 하나만 옮긴다(`moveLoanDue`). 이름은 지어낸 값, 메일은 example.com.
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

const code = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(26))).join('')
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('보조저장매체 — 분류 표시 · 대여 배정 · 연장 두 번 · 30일 안 · 지남 · 관리대장 · 회수 (R-193)', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const top = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 저장매체 ${tag}`, code: code() })
  const usb = await post(page, '/api/classification/classes', { parentId: top.id, name: `E2E USB 메모리 ${tag}`, code: code() })
  const holder = await post(page, '/api/directory/people', { email: `e2e-r193-holder-${tag}@example.com`, name: `한지우 ${tag}`, orgId: null, jobRoleId: null })
  const approver = await post(page, '/api/directory/people', { email: `e2e-r193-approver-${tag}@example.com`, name: `서도윤 ${tag}`, orgId: null, jobRoleId: null })
  const media = await post(page, '/api/lifecycle/assets', { ...blank, classId: usb.id, name: `E2E 보안 USB 32GB ${tag}` })

  // ① 분류 표시 — 대분류에 켜면 소분류는 켜진 채 잠긴다(물려받음)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`/ko/settings/classification?class=${top.id}`)
  const box = page.getByRole('checkbox', { name: '보조저장매체' })
  await expect(box).not.toBeChecked()
  await box.check()
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.locator('.classification__notice')).toBeVisible()
  await page.goto(`/ko/settings/classification?class=${usb.id}`)
  await expect(page.getByRole('checkbox', { name: '보조저장매체' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: '보조저장매체' })).toBeDisabled()
  await expect(page.getByText('상위 분류를 따름')).toBeVisible()
  await shot(page, 'r193-class-light-1280')

  // ② 배정 — 받는 사람 아래 승인자 · 사유 · 반납 예정일(셋 다 필수, 설명 문장 없음)
  await page.goto(`/ko/assets/${media.id}`)
  await page.getByRole('button', { name: '할당', exact: true }).click()
  const panel = page.locator('.actions__panel')
  await pickPerson(panel, panel.locator("#holder"), `한지우 ${tag}`, holder.id)
  const assign = panel.getByRole('button', { name: '할당', exact: true })
  await expect(assign).toBeDisabled()
  await pickPerson(panel, panel.locator('button[id$="-approver"]'), `서도윤 ${tag}`, approver.id)
  await panel.getByLabel('사유').fill('외부 교육 자료 옮김')
  await panel.getByLabel('반납 예정일').fill(shownDay(kstDay()))
  await panel.getByLabel('반납 예정일').blur()
  await expect(panel.getByText('오늘보다 뒤여야 합니다')).toBeVisible()
  await expect(assign).toBeDisabled()
  const due1 = kstDay({ days: 60 })
  await panel.getByLabel('반납 예정일').fill(shownDay(due1))
  await panel.getByLabel('반납 예정일').blur()
  await expect(assign).toBeEnabled()
  await shot(page, 'r193-assign-light-1280')
  await assign.click()

  // ③ 메타 줄 — 반납 예정일만(30일 밖이라 남은 날 · 보조 단추 없음)
  const meta = page.locator('.loan-meta')
  await expect(meta.locator(':scope > span')).toHaveText([`반납 예정 ${shownDay(due1)}`])
  await expect(meta.getByRole('button', { name: '연장' })).toHaveCount(0)
  await shot(page, 'r193-detail-normal-light-1280')

  // ④ 대여 연장 — ⋯ 안 "대여 연장". 지금 예정일 · 그보다 이른 날이면 칸 아래 붉은 글자
  const extend = async (due: string, reason: string, from: 'menu' | 'button') => {
    if (from === 'menu') {
      await page.locator('.page-head .more__btn').click()
      await page.getByRole('menuitem', { name: '대여 연장' }).or(page.getByRole('link', { name: '대여 연장' })).first().click()
    } else {
      await meta.getByRole('button', { name: '연장' }).click()
    }
    const dlg = page.getByRole('dialog', { name: '대여 연장' })
    await expect(dlg).toBeVisible()
    return dlg
  }
  const due2 = kstDay({ days: 90 })
  let dlg = await extend(due2, '', 'menu')
  await expect(dlg.locator('.loan-extend__now strong')).toHaveText(shownDay(due1))
  await expect(dlg.getByText('승인자')).toHaveCount(0)
  await dlg.getByLabel('새 반납 예정일').fill(shownDay(due1))
  await dlg.getByLabel('새 반납 예정일').blur()
  await expect(dlg.getByText('지금 예정일보다 뒤여야 합니다')).toBeVisible()
  await dlg.getByLabel('새 반납 예정일').fill(shownDay(due2))
  await dlg.getByLabel('새 반납 예정일').blur()
  await dlg.getByLabel('연장 사유').fill('교육 일정 늘어남')
  await shot(page, 'r193-extend-light-1280')
  await dlg.getByRole('button', { name: '저장', exact: true }).click()
  await expect(dlg).toBeHidden()
  await expect(meta.locator(':scope > span')).toHaveText([`반납 예정 ${shownDay(due2)}`, '연장 1회'])

  // 둘째 연장 — 이력 둘, "연장 2회"
  const due3 = kstDay({ days: 120 })
  dlg = await extend(due3, '', 'menu')
  await dlg.getByLabel('새 반납 예정일').fill(shownDay(due3))
  await dlg.getByLabel('새 반납 예정일').blur()
  await dlg.getByLabel('연장 사유').fill('추가 과정')
  await dlg.getByRole('button', { name: '저장', exact: true }).click()
  await expect(dlg).toBeHidden()
  await expect(meta.locator(':scope > span')).toHaveText([`반납 예정 ${shownDay(due3)}`, '연장 2회'])
  const history = page.locator('.asset-history li', { hasText: '대여 연장' })
  await expect(history).toHaveCount(2)
  await expect(history.first().locator('.asset-history__loan > span')).toHaveText([`${shownDay(due2)} → ${shownDay(due3)}`, '추가 과정'])

  // ⑤ 30일 안 — "n일 남음"(무채색) · 메타 줄 끝 보조 단추 "연장"
  await moveLoanDue(media.id, kstDay({ days: 12 }))
  await page.reload()
  await expect(meta).toContainText('12일 남음')
  await expect(meta.locator('.loan-meta__past')).toHaveCount(0)
  await expect(meta.getByRole('button', { name: '연장' })).toBeVisible()
  await shot(page, 'r193-detail-soon-light-1280')

  // ⑥ 지남 — "n일 지남" 조각만 주황(날짜는 남김), 보조 단추 그대로
  await moveLoanDue(media.id, kstDay({ days: -3 }))
  await page.reload()
  const past = meta.locator('.loan-meta__past')
  await expect(past).toHaveText('3일 지남')
  await expect(past).toHaveCSS('color', 'rgb(157, 100, 12)')
  await expect(meta).toContainText(`반납 예정 ${shownDay(kstDay({ days: -3 }))}`)
  await expect(meta.getByRole('button', { name: '연장' })).toBeVisible()
  await shot(page, 'r193-detail-past-light-1280')
  // 지난 예정일에서 연장 — 오늘보다 뒤면 된다(보조 단추로 연다)
  dlg = await extend('', '', 'button')
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(dlg).toBeHidden()

  // 390px — 메타 줄이 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 900 })
  await page.reload()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r193-detail-past-light-390')
  await page.setViewportSize({ width: 1280, height: 1000 })

  // ⑦ 곧 만료 "반납" 줄 — 빈 DB 에서만(가까운 순 다섯 줄)
  if (empty) {
    await page.goto('/ko')
    const soon = page.getByRole('region', { name: '곧 만료' })
    const line = soon.getByRole('row').filter({ hasText: `E2E 보안 USB 32GB ${tag}` })
    await expect(line.locator('.soon-card__kind')).toHaveText('반납')
    await expect(line).toContainText('3일 지남')
    await shot(page, 'r193-dashboard-light-1280')
  }

  // ⑧ 정기 점검 — 반기 구획의 "보조저장매체 실태 점검", 줄 끝 링크는 관리대장(표시 분류로 거른 자산 목록)
  await page.goto('/ko/settings/checks')
  const row = page.locator('tr.checks__row[data-task="REMOVABLE_MEDIA_REVIEW"]')
  await expect(row.locator('.checks__task')).toHaveText('보조저장매체 실태 점검')
  const link = row.getByRole('link', { name: '보조저장매체 목록 →' })
  await expect(link).toHaveAttribute('href', '/ko/assets?media=1')
  await shot(page, 'r193-checks-light-1280')
  await link.click()
  await page.waitForURL(/\/ko\/assets\?media=1$/)
  await expect(page.getByRole('row').filter({ hasText: `E2E 보안 USB 32GB ${tag}` })).toHaveCount(1)
  // 줄에 표시 분류 경로가 보인다
  await expect(page.getByRole('row').filter({ hasText: `E2E USB 메모리 ${tag}` })).toHaveCount(1)

  // ⑨ 회수 — 대여가 끝나 메타 줄이 사라지고 곧 만료 줄도 빠진다
  await page.goto(`/ko/assets/${media.id}`)
  await page.getByRole('button', { name: '회수 접수' }).click()
  await expect(meta).toHaveCount(0)
  if (empty) {
    await page.goto('/ko')
    await expect(page.getByRole('region', { name: '곧 만료' }).getByText(`E2E 보안 USB 32GB ${tag}`)).toHaveCount(0)
  }

  expect(errors).toEqual([])
})
