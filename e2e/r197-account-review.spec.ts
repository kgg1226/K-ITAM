import { expect, test, type Page } from '@playwright/test'
import { overflowsX, planNamed, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-197 — 정기 점검 "계정 검토"(반기, 최고 관리자, ISMS-P 2.2.5 · 2.5.6).
 * 반기 구획의 "계정 검토" 줄 → 줄 끝 링크 "소프트웨어 계정 →" 가 계정 화면을 "확인 필요 + 관리 전용" 두 필터가 켜진 채 연다 →
 * 완료 기록 → 완료 줄 아래 그때의 건수 한 줄 "계정 n · 관리 전용 n · 확인 필요 n"(13px 무채색, 확인 필요가 0 이 아니면 그 숫자만 주황).
 * 업무 · 기간 기록은 한 번뿐이라 완료 기록은 **빈 테스트 DB 에서만**(`E2E_EMPTY_DB=1`), 링크 · 필터는 공용 DB 에서도 돈다.
 * 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const empty = process.env.E2E_EMPTY_DB === '1'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function person(page: Page, tag: string, n: number, name: string) {
  const res = await page.request.post('/api/directory/people', {
    data: { email: `e2e-r197-${tag}-${n}@example.com`, name: `${name} ${tag}`, orgId: null, jobRoleId: null },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; version: number }
}

const row = (page: Page) => page.locator('tr.checks__row[data-task="ACCOUNT_REVIEW"]')

test('계정 검토 — 반기 줄 · 계정 화면 두 필터 링크 · 완료 기록 뒤 건수 한 줄 (R-197)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)

  // 확인 필요(퇴사자가 쓰던 계정) 하나 · 관리 전용 하나
  const leaver = await person(page, tag, 1, '도윤서')
  const stay = await person(page, tag, 2, '한가람')
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 계정 검토 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const softwareId = ((await sw.json()) as { id: string }).id
  const { id: planId } = await planNamed(page, softwareId, '기본', null)
  const account = (personId: string, adminOnly: boolean, n: number) => page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId: adminOnly ? null : planId, personId, isAdmin: adminOnly, consumesSeat: !adminOnly,
      isShared: false, sharedAccountResponsibleId: null, loginId: `r197-${tag}-${n}`,
    },
  })
  expect((await account(leaver.id, false, 1)).ok()).toBe(true)
  expect((await account(stay.id, true, 2)).ok()).toBe(true)
  expect((await page.request.patch(`/api/directory/people/${leaver.id}`, {
    data: { version: leaver.version, status: 'LEFT', retainUntil: '2999-01-01' },
  })).status()).toBe(204)

  // ① 반기 구획 — 보조저장매체 실태 점검 다음 줄, 줄 끝 링크 "소프트웨어 계정 →"
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/checks')
  await expect(row(page).locator('.checks__task')).toHaveText('계정 검토')
  const half = page.locator('tr.checks__row[data-task="REMOVABLE_MEDIA_REVIEW"] + tr.checks__row')
  await expect(half).toHaveAttribute('data-task', 'ACCOUNT_REVIEW')
  const link = row(page).getByRole('link', { name: '소프트웨어 계정 →' })
  await expect(link).toHaveAttribute('href', '/ko/accounts?view=check&view=admin')
  if (empty) {
    await expect(row(page).locator('.checks__state')).toContainText(/기한 지남|미완료/)
    await expect(row(page).locator('.checks__counts')).toHaveCount(0)
    await shot(page, 'r197-checks-open-light-1280')
    await page.setViewportSize({ width: 390, height: 900 })
    await page.reload()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'r197-checks-open-light-390')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.reload()
  }

  // ② 링크 — 계정 화면이 "확인 필요" · "관리 전용" 두 칩이 켜진 채 열리고, 이 테스트의 두 계정이 보인다
  await link.click()
  await page.waitForURL(/\/ko\/accounts\?view=check&view=admin$/)
  const nav = page.getByRole('navigation', { name: '소프트웨어 계정' })
  await expect(nav.getByRole('link', { name: /^확인 필요/ })).toHaveAttribute('aria-current', 'true')
  await expect(nav.getByRole('link', { name: /^관리 전용/ })).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('table.accounts tbody tr').filter({ hasText: `E2E 계정 검토 ${tag}` })).toHaveCount(2)

  // ③ 완료 기록 — 앞 반기(기한 지남)와 이번 반기를 차례로 남기면 완료 줄 아래 건수 한 줄
  if (!empty) return
  await page.goto('/ko/settings/checks')
  for (let i = 0; i < 2; i++) {
    const period = (await row(page).locator('.checks__period').textContent())!.trim()
    await row(page).getByRole('button', { name: '완료 기록' }).click()
    const dlg = page.getByRole('dialog', { name: `계정 검토 · ${period} 완료 기록` })
    await expect(dlg).toBeVisible()
    await dlg.getByRole('button', { name: '저장' }).click()
    await expect(dlg).toBeHidden()
    // 앞 반기를 마치면 이번 반기 줄로 넘어간다 — 다시 읽기 전에 바뀐 것을 기다린다
    if (i === 0) await expect(row(page).locator('.checks__period')).not.toHaveText(period)
  }
  await expect(row(page).locator('.checks__state')).toContainText(/^완료 · \d{4}\/\d{2}\/\d{2} · .+/)
  const counts = row(page).locator('.checks__counts')
  await expect(counts).toHaveText(/^계정 \d+ · 관리 전용 [1-9]\d* · 확인 필요 [1-9]\d*$/)
  await expect(counts).toHaveCSS('font-size', '13px')
  await expect(counts).toHaveCSS('text-align', 'left')
  await expect(counts.locator('.checks__counts-warn')).toHaveCSS('color', 'rgb(157, 100, 12)')
  await expect(row(page).getByRole('button')).toHaveCount(0)
  await shot(page, 'r197-checks-done-light-1280')
  await page.setViewportSize({ width: 390, height: 900 })
  await page.reload()
  expect(await overflowsX(page)).toBe(false)
  await expect(counts).toBeVisible()
  await shot(page, 'r197-checks-done-light-390')

  // ④ 변경 이력 — 완료 기록 줄에 그때의 건수가 남는다
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/changes')
  await expect(page.getByText(/계정 검토 · \d{4} (상|하)반기/).first()).toBeVisible()

  expect(errors).toEqual([])
})
