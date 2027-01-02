import { expect, test } from '@playwright/test'
import { ensurePeople, pickPerson, uniqueTag } from './helpers'
import { adminSettingsTabs } from '@/core/slots'
import { asSuper } from '@/tests/ctx'

/**
 * 권한 관리 — 권한 그룹 · 권한 변경 기록 · 실제 권한 내보내기(단계 U-3, 03-flows 22), 왼쪽 메뉴 계정의 계정 생성 · 권한 지정,
 * 정보 공개 범위(단계 U-4).
 * **최고 관리자 지정 · 이관은 여기서 저장하지 않는다** — 사람의 최고 관리자가 생기면 시드 계정(이 테스트가 쓰는 계정)의 로그인이
 * 막힌다(03-decisions 8-2). 그 길은 DB 테스트(tests/app/permissions.db.test.ts · superadmin.db.test.ts)이 본다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */

test('프로필 메뉴의 관리자 설정 — 권한 그룹 · 정보 공개 범위가 탭으로 있고 등록된 탭이 그대로 보인다', async ({ page }) => {
  await page.goto('/ko')
  await page.click('.top__me')
  await expect(page.locator('.pop--me a', { hasText: '최고 관리자 설정' })).toHaveCount(0)
  await page.click('.pop--me a:has-text("관리자 설정")')
  await page.waitForURL(/\/ko\/settings\/admin\/company/)
  await page.click('.tabs a:has-text("권한 그룹")')
  await page.waitForURL(/\/ko\/admin\/groups/)
  await expect(page.locator('h1')).toHaveText('관리자 설정')
  const tabs = page.locator('.tabs a')
  // 기대값은 화면과 같은 출처(core/slots 메뉴 등록)에서 최고 관리자 권한으로 가져온다 — 탭이 늘어도 이 단언은 고치지 않는다(R-207).
  // 등록 자체의 순서 · 권한 거르기는 단위 테스트(core/app/settings/admin-tabs.test.ts)이 본다
  const registered = adminSettingsTabs(asSuper('e2e')).map((n) => n.label)
  expect(registered).toEqual(expect.arrayContaining(['권한 그룹', '정보 공개 범위']))
  await expect(tabs).toHaveText(registered)

  await page.click('.tabs a:has-text("정보 공개 범위")')
  await page.waitForURL(/\/ko\/admin\/visibility/)
  // 390px 에서는 탭 줄이 가로로 넘친다 — 뒤쪽 탭을 열어도 지금 탭이 보이는 곳에서 시작한다(R-204)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const url of ['/ko/admin/groups', '/ko/admin/visibility']) {
    await page.goto(url)
    await expect(page.locator('.tabs__on')).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  // 마이그레이션이 만든 "자산 담당자" 그룹은 공용 테스트 DB 에서 DB 테스트가 지울 수 있어 빈 DB 전용 테스트가 본다(r207-builtin-group-empty, R-207)
})

test('권한 그룹을 만들고, 계정 메뉴에서 계정을 만들어 그 그룹에 넣으면 실제 권한과 기록이 남는다', async ({ page }) => {
  await ensurePeople(page, 3)
  const tag = uniqueTag(6)
  const group = `E2E 감사 대응 ${tag}`

  // ── 그룹 만들기: 변경 이력 조회 · 내보내기 조회만, 삭제가 없는 항목은 줄이 그어져 고를 수 없다 ──
  await page.goto('/ko/admin/groups?group=new')
  await page.fill('.admin__pair input >> nth=0', group)
  const row = (name: string) => page.locator('.admin__table tr').filter({ has: page.locator(`th:text-is("${name}")`) })
  await row('변경 이력').locator('button:has-text("조회")').click()
  await expect(row('변경 이력').locator('button:has-text("삭제")')).toBeDisabled()
  await expect(row('변경 이력')).toHaveClass(/admin__dirty/)
  await row('내보내기').locator('button:has-text("조회")').click()
  await page.fill('.admin__save input[placeholder^="예:"]', '감사 대응 조회 전용 그룹 신설')
  await page.click('.admin__save button:has-text("저장")')
  await page.waitForURL(/\/ko\/admin\/groups\?group=[0-9a-f-]{36}$/)
  await expect(page.locator('.admin__person.on')).toContainText(group)
  await expect(page.locator('.admin__person.on')).toContainText('조회 전용')

  // ── 계정 생성: 계정이 없는 임직원이면 임시 비밀번호가 한 번 보인다. 칸은 검색형 — 이 칸만 이메일로도 찾는다(13-367 ①) ──
  const pr = await page.request.post('/api/directory/people', { data: { email: `e2e-grant-${tag}@example.com`, name: '점검 대상 1', orgId: null, jobRoleId: null } })
  expect(pr.status()).toBe(201)
  const fresh = (await pr.json()) as { id: string }
  await page.goto('/ko')
  await page.locator('aside nav').getByRole('link', { name: '계정', exact: true }).click()
  await page.waitForURL(/\/ko\/admin\/users$/)
  await expect(page.locator('h1')).toHaveText('계정')
  await page.click('button:has-text("계정 생성")')
  await pickPerson(page.locator('.admin__grant'), page.locator('#grant-person'), `e2e-grant-${tag}@`, fresh.id)
  await page.locator('.admin__grant').getByRole('button', { name: '생성', exact: true }).click()
  await expect(page.locator('.admin__temp')).toBeVisible()
  await page.click('.admin__temp button:has-text("닫기")')
  await page.waitForURL(/\/ko\/admin\/users\?user=/)
  await expect(page.locator('.admin__name')).toContainText('점검 대상 1')
  const userUrl = page.url()

  // 이미 계정이 있는 사람은 후보에 "계정 있음" 태그로 남고 선택할 수 없다(13-367 ①)
  await page.goto('/ko/admin/users')
  await page.click('button:has-text("계정 생성")')
  await page.locator('#grant-person').click()
  await page.locator('.admin__grant input.pick__search').fill(`e2e-grant-${tag}@`)
  const taken = page.locator(`.admin__grant [role="option"][data-id="${fresh.id}"]`)
  await expect(taken).toHaveAttribute('aria-disabled', 'true')
  await expect(taken.locator('.tag')).toHaveText('계정 있음')
  await expect(taken.locator('.pick__sub')).toHaveText(`e2e-grant-${tag}@example.com`)
  await taken.dispatchEvent('click')
  await expect(page.locator('#grant-person')).toHaveAccessibleName(/^임직원:\s*$/)
  await page.goto(userUrl)

  // ── 그 사람을 그룹에 넣고 사유와 함께 저장 ──
  await page.locator('.admin__who select.admin__add').selectOption({ label: group })
  await expect(page.locator('.admin__chip').filter({ hasText: group })).toHaveCount(1)
  await expect(row('변경 이력').locator('button[aria-pressed=true]')).toHaveText('조회')
  await expect(row('변경 이력').locator('.tag').filter({ hasText: group })).toHaveCount(1)
  await page.fill('.admin__save input', '감사 준비 — 변경 이력 열람')
  await page.click('.admin__save button:has-text("저장")')
  await expect(page.locator('.field-done')).toHaveText('저장했습니다. 다음 요청부터 적용됩니다.')
  await page.reload()
  await expect(page.locator('.admin__chip').filter({ hasText: group })).toHaveCount(1)
  // 목록 — 새 그룹의 필터 버튼을 누르면 그 사람만 남고, 권한 칸에 그룹 이름이 보인다
  await page.goto('/ko/admin/users')
  await page.getByRole('navigation', { name: '계정 필터' }).getByRole('link', { name: new RegExp(`^${group}`) }).click()
  const line = page.locator('table.logins tbody tr')
  await expect(line).toHaveCount(1)
  await expect(line).toHaveAttribute('data-user', new URL(userUrl).searchParams.get('user')!)
  await expect(line).toContainText(group)
  await expect(line).toContainText('첫 로그인 전')

  // ── 권한 변경 기록과 실제 권한(13-390 ③ · 리뷰 R-329) ──
  await page.goto('/ko/admin/log')
  const log = page.locator('.admin__table--log tbody tr')
  await expect(log.filter({ hasText: '감사 준비 — 변경 이력 열람' }).first()).toContainText('그룹 소속')
  await expect(log.filter({ hasText: '감사 대응 조회 전용 그룹 신설' }).first()).toContainText('그룹 구성')
  // 기록 없이 원문을 내보내던 옛 주소는 없다 — "실제 권한 내보내기" 는 내보내기 화면의 "K-ITAM 사용자 · 권한" 하나만 선택한 상태로 연다
  expect((await page.request.get('/api/admin/permissions/export')).status()).toBe(404)
  await page.getByRole('link', { name: '실제 권한 내보내기' }).click()
  await page.waitForURL(/\/ko\/exports\?target=users$/)
  const form = page.locator('.exports__new')
  await expect(form.getByRole('checkbox', { name: 'K-ITAM 사용자 · 권한', exact: true })).toBeChecked()
  await expect(form.locator('input[name=targets]:checked')).toHaveCount(1)
  // 마스킹을 끄면 주황 한 줄이 나타나고 화면 낭독기에도 읽힌다(role=status)
  const warn = form.locator('.exports__mask-off')
  await expect(warn).toHaveText('')
  await form.getByRole('switch', { name: '개인정보 마스킹' }).click()
  await expect(warn).toHaveText('이름과 이메일 원문이 저장되고, 최고 관리자에게 알림이 전송됩니다.')
  await expect(warn).toHaveAttribute('role', 'status')
})

test('정보 공개 범위 — 다섯 묶음 18줄, 사람 · 대시보드의 관리 책임자 칸은 "—", 개인정보는 한 번 더 묻고 기록에 남는다', async ({ page }) => {
  await page.goto('/ko/admin/visibility')
  await expect(page.locator('.tabs a[aria-current="page"]')).toHaveText('정보 공개 범위')
  await expect(page.locator('.vis-group th')).toHaveText(['소프트웨어', '하드웨어 자산', '공용 계정', '임직원', '대시보드'])
  await expect(page.locator('.vis-table tbody tr[data-key]')).toHaveCount(18)
  const row = (key: string) => page.locator(`.vis-table tr[data-key="${key}"]`)
  await expect(row('person.email').locator('td').nth(1)).toHaveText('—')
  await expect(row('cost.replacement').locator('td').nth(1)).toHaveText('—')
  await expect(row('person.email').locator('.tag')).toHaveText('개인정보')
  // 비용 줄은 모두 기본 숨김이다(03-decisions 7-6) — 저장값이 이미 있으면 그 값을 따르므로, 새로 바꿀 줄만 본다
  const serial = row('asset.serial').getByRole('switch', { name: /일반 사용자/ })
  const before = await serial.getAttribute('aria-checked')

  // ── 일련번호를 바꾸고, 이메일을 공개로 — 저장 전에 한 번 더 묻는다 ──
  await serial.click()
  await expect(row('asset.serial')).toHaveClass(/admin__dirty/)
  const email = row('person.email').getByRole('switch', { name: /일반 사용자/ })
  const emailBefore = await email.getAttribute('aria-checked')
  if (emailBefore === 'false') await email.click()
  const reason = `E2E 공개 범위 ${uniqueTag(6)}`
  await page.fill('.admin__save input', reason)
  let asked = ''
  page.once('dialog', async (d) => { asked = d.message(); await d.accept() })
  await page.click('.admin__save button:has-text("저장")')
  await expect(page.locator('.field-done')).toHaveText('저장했습니다. 다음 요청부터 적용됩니다.')
  if (emailBefore === 'false') expect(asked).toContain('개인정보(이메일)')
  await expect(serial).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true')

  // ── 권한 변경 기록에 "정보 공개 범위" 로 남는다 ──
  await page.goto('/ko/admin/log')
  await expect(page.locator('.admin__table--log tbody tr').filter({ hasText: reason }).first()).toContainText('정보 공개 범위')

  // ── 되돌린다 — 다른 테스트가 같은 DB 를 쓴다 ──
  await page.goto('/ko/admin/visibility')
  await serial.click()
  if (emailBefore === 'false') await email.click()
  await page.fill('.admin__save input', `${reason} 되돌림`)
  await page.click('.admin__save button:has-text("저장")')
  await expect(page.locator('.field-done')).toBeVisible()
  await expect(serial).toHaveAttribute('aria-checked', before ?? 'false')
})
