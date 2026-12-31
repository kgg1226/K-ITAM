import { expect, test, type Page } from '@playwright/test'
import { pickChip, releaseAccountsOf, uniqueTag } from './helpers'

/**
 * 묶음 D(04-usage-feedback 14 · 16 · 17) — 여러 건을 한 번에. 할당·해제는 account 한 곳이고
 * 소프트웨어 현황·상세와 계정 관리가 그 묶음을 함께 쓴다(03-flows 10 "여러 건을 한 번에").
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

/** 직무 하나와 그 재직자 둘, 같은 직무의 휴직자 하나를 api 로 만든다. 화면 검사는 그 뒤다. */
async function roleWithPeople(page: Page) {
  const tag = uniqueTag(7)
  const role = `E2E 직무 ${tag}`
  expect((await page.request.post('/api/directory/job-roles', {
    data: { name: role, cia: { c: 1, i: 1, a: 1 } },
  })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id

  const make = async (n: number) => {
    const res = await page.request.post('/api/directory/people', {
      data: { email: `e2e-role-${tag}-${n}@example.com`, name: `직무원 ${tag}-${n}`, orgId: null, jobRoleId },
    })
    expect(res.status()).toBe(201)
    return (await res.json()) as { id: string; name: string; version: number }
  }
  const a = await make(1)
  const b = await make(2)
  const away = await make(3)
  expect((await page.request.patch(`/api/directory/people/${away.id}`, {
    data: { version: away.version, status: 'ON_LEAVE' },
  })).status()).toBe(204)
  return { tag, role, a, b, away }
}

/**
 * 소프트웨어와 플랜 하나를 **이름으로 찾아 다시 쓴다**(리뷰 R-104). 돌릴 때마다 새로 만들면 앞선 실행이 남긴 소프트웨어에 밀려
 * 이름 차례 500개 목록(소프트웨어 목록 · 계정 할당 칸의 소프트웨어 고르기, `listSoftware`)에서 빠진다 — 이름은 숫자로 시작해
 * 맨 앞에 둔다. 없을 때만 화면으로 등록 · 플랜 추가하고, 앞선 실행이 남긴 계정은 해제해 빈 소프트웨어에서 시작한다.
 */
async function softwareWithPlan(page: Page, name: string, plan: string) {
  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(name)}`)
  const row = page.locator('.software__table tbody tr').filter({ hasText: name })
  if ((await row.count()) === 0) {
    await page.click('.page-head a:has-text("소프트웨어 등록")')
    await page.fill('#sw-name', name)
    await page.click('.inline-form button:has-text("저장")')
  }
  await row.locator('.software__open').click()
  // 이름은 할당 영역을 여닫는 버튼 — 상세는 영역 머리의 "상세 보기 →"(13-251, 리뷰 R-189)
  await page.locator('#assign-panel .software__panel-detail').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()
  // 플랜 추가는 계정 탭(처음 탭)의 단추 줄 — 오른쪽 영역에 칸이 열린다(03-decisions 13-54 · 13-64)
  await page.goto(detail)
  const planRow = page.locator('.plan-summary tbody tr').filter({ hasText: plan })
  if ((await planRow.count()) === 0) {
    await page.getByRole('link', { name: '플랜 추가' }).click()
    await page.fill('#plan-name', plan)
    await page.click('.plan-form button:has-text("플랜 추가")')
  }
  await expect(planRow).toHaveCount(1)
  await releaseAccountsOf(page, detail.split('/').pop()!)
  return detail
}

test('목록에서 직무로 할당하고(14 · 17), 상세에서 직무로 해제한다(17)', async ({ page }) => {
  const { role, a, b, away } = await roleWithPeople(page)
  const sw = '0E2E 여러 건'
  const detail = await softwareWithPlan(page, sw, '플랜 가')

  // ── 목록의 우측 할당 영역(S-7) — 행의 "할당" 으로 열고, 상세와 같은 묶음이다 ──
  await page.goto('/ko/software?view=table')
  const row = page.locator('.software__table tbody tr').filter({ hasText: sw })
  const panel = page.locator('#assign-panel')
  // 소프트웨어를 고르기 전에는 할당 영역을 그리지 않는다(13-63 원칙 ③, 리뷰 R-47 — 예전에는 빈 안내 상자가 있었다)
  await expect(panel).toHaveCount(0)
  await row.locator('.software__open').click()
  await page.waitForURL(/assign=/)
  await expect(panel.locator('h2')).toHaveText(`${sw} — 할당`)
  await expect(row).toHaveClass(/is-current/)
  const form = panel.locator('form.assign')
  await form.getByLabel('직무로 선택').selectOption({ label: `${role} (재직 2명)` })
  await form.getByRole('button', { name: '직무로 선택', exact: true }).click()
  // 재직자 둘만 칩으로 들어온다 — 휴직자는 직무로 들어오지 않는다(13-367 ⑤)
  await expect(form.locator('.assign__count')).toHaveText('2명 선택')
  const chips = form.locator('.pick__chip')
  await expect(chips.filter({ hasText: a.name })).toHaveCount(1)
  await expect(chips.filter({ hasText: b.name })).toHaveCount(1)
  await expect(chips.filter({ hasText: away.name })).toHaveCount(0)
  // 직무로 들어오지 않는 사람 수를 적는다
  await expect(form.locator('.role-pick__outside')).toContainText('휴직')
  // 조작 안내 문장은 두지 않는다(R-201, design-system v3.9 "화면 글") — 수만 남긴다
  await expect(form.locator('.role-pick__outside')).not.toContainText('이름으로 찾아')
  await expect(form.getByText('여러 명을 한 번에', { exact: false })).toHaveCount(0)
  if (process.env.SHOT_DIR) await form.screenshot({ path: `${process.env.SHOT_DIR}/r201-assign-1280.png` })
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '플랜 가' })
  await form.getByRole('button', { name: '계정 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('2명에게 할당했습니다.')
  // 다시 누르면 닫힌다(04-ui "펼침 · 팝업") — 영역은 남고 안내 한 줄로 돌아간다
  await row.locator('.software__open').click()
  await page.waitForURL((u) => !u.search.includes('assign='))
  await expect(panel.locator('form.assign')).toHaveCount(0)

  // ── 상세의 계정 표 — 직무로 고르면 그 직무 재직자의 이 소프트웨어 계정만 ──
  await page.goto(detail)
  const table = page.locator('table.accounts')
  await expect(table.locator('tbody tr').filter({ hasText: a.name })).toHaveCount(1)
  await expect(table.locator('tbody tr').filter({ hasText: b.name })).toHaveCount(1)
  // 목록에서 해제하지 않는다 — 상세에서 한다
  await page.locator('.role-pick').getByLabel('직무로 선택').selectOption({ label: `${role} (재직 2명)` })
  await page.locator('.role-pick').getByRole('button', { name: '선택', exact: true }).click()
  await expect(page.locator('.field-done')).toHaveText(`${role} 재직자의 계정 2건을 선택했습니다.`)
  // 일괄 처리 막대 하나(03-decisions ⑩ S-5) — 고른 수와 플랜별 수(13-36)
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  await expect(bar).toContainText('2개 선택')
  await expect(bar).toContainText('플랜 가 2')
  await bar.getByRole('button', { name: '선택한 2개 해제' }).click()
  // 계정 탭의 건수가 0 이 된다(탭 줄의 "계정 n")
  await expect(page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계정\s*0$/ })).toBeVisible()
  await expect(table.locator('tbody tr').filter({ hasText: a.name })).toHaveCount(0)
  await expect(table.locator('tbody tr').filter({ hasText: b.name })).toHaveCount(0)
})

test('계정 관리 — 머리 "계정 할당" 칸은 소프트웨어 → 플랜 → 사용자, 체크칸은 회수 필요 줄에만(03-decisions 13-47)', async ({ page }) => {
  const { a, b } = await roleWithPeople(page)
  const sw1 = '0E2E 할당 칸 하나'
  const sw2 = '0E2E 할당 칸 둘'
  const detail1 = await softwareWithPlan(page, sw1, '기본')
  await softwareWithPlan(page, sw2, '기본')
  const sw1Id = detail1.split('/').pop()!

  // 평소에는 할당 칸이 닫혀 있고, 회수 대기 묶음 · 좁힘별 묶음 · 표의 직무로 고르기가 없다(사람 하나에 여러 개는 임직원 상세에)
  await page.goto('/ko/accounts?view=all')
  await expect(page.locator('.accounts__new')).toHaveCount(0)
  await expect(page.locator('.reclaim, .accounts__many, .role-pick, form.assign--software')).toHaveCount(0)

  // 머리 "계정 할당" — 고른 값(view=all)은 그대로 들고 할당 칸을 연다
  await page.locator('.page-head').getByRole('link', { name: '계정 할당' }).click()
  await expect(page).toHaveURL(/\/ko\/accounts\?view=all&new=1$/)
  const panel = page.getByRole('region', { name: '계정 할당' })
  // 소프트웨어를 고르기 전에는 플랜 · 사용자 칸이 없다
  await expect(panel.getByLabel('플랜')).toHaveCount(0)
  await expect(panel.locator('fieldset')).toHaveCount(0)
  await panel.getByLabel('소프트웨어').selectOption({ label: sw1 })
  // 플랜이 사용자 고르기보다 앞이다
  const planBox = (await panel.getByLabel('플랜').boundingBox())!
  const peopleBox = (await panel.locator('fieldset legend').boundingBox())!
  expect(planBox.y).toBeLessThan(peopleBox.y)
  await panel.getByLabel('플랜').selectOption({ label: '기본' })
  await pickChip(panel.locator('.pick--many'), a.name, a.id)
  await pickChip(panel.locator('.pick--many'), b.name, b.id)
  await panel.getByRole('button', { name: '계정 할당' }).click()
  await expect(panel.locator('.field-done')).toHaveText('2명에게 할당했습니다.')
  const rows = page.locator('table.accounts tbody tr')
  await expect(rows.filter({ hasText: sw1 })).toHaveCount(2)

  // 소프트웨어를 바꾸면 고른 사람을 비우고, 플랜은 그 소프트웨어의 처음 값(유일한 플랜 → 여럿이면 첫 플랜)으로 다시 든다(13-157)
  await pickChip(panel.locator('.pick--many'), a.name, a.id)
  await panel.getByLabel('소프트웨어').selectOption({ label: sw2 })
  await expect(panel.locator('.assign__count')).toHaveText('0명 선택')
  await expect(panel.getByLabel('플랜').locator('option:checked')).toHaveText('기본')
  // 취소 — new 를 뺀 주소로 닫는다
  await panel.getByRole('link', { name: '취소' }).click()
  await expect(page).toHaveURL(/\/ko\/accounts\?view=all$/)
  await expect(page.locator('.accounts__new')).toHaveCount(0)

  // ── 회수 필요 줄만 고른다 — a 를 퇴사 처리하면 sw1 의 a 계정이 "회수 필요" ──
  expect((await page.request.patch(`/api/directory/people/${a.id}`, {
    data: { version: a.version, status: 'LEFT', retainUntil: '2999-01-01' },
  })).status()).toBe(204)
  await page.goto(`/ko/accounts?softwareId=${sw1Id}&view=all`)
  const left = rows.filter({ hasText: a.name })
  const stay = rows.filter({ hasText: b.name })
  await expect(left.locator('.accounts__status')).toContainText('회수 필요')
  await expect(left.locator('input[type=checkbox]')).toHaveCount(1)
  await expect(stay.locator('input[type=checkbox]')).toHaveCount(0)
  await left.locator('input[type=checkbox]').check()
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  await bar.getByRole('button', { name: '선택한 1건 회수 완료' }).click()
  await expect(page.locator('.field-done')).toHaveText('1건을 회수 완료했습니다.')
  // 해제됨은 기본 상태(활성 · 비활성) 밖이라 줄에서 빠진다
  await expect(left).toHaveCount(0)
  await expect(stay).toHaveCount(1)
})
