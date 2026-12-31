import { expect, test, type Page } from '@playwright/test'
import { ADMIN, ensureAdminPerson, ensurePeople, pickChip, pickPerson, uniqueTag } from './helpers'

/**
 * 맡길 사람(점검 대상 2)은 로그인 계정이 이어져 있어야 한다 — 계정 생성으로 확인 · 만든다(있으면 잇기만). 이름 끝에 붙일 표시를 돌려준다.
 */
async function withCandidate(page: Page): Promise<string> {
  await ensurePeople(page, 3)
  // 화면의 계정 생성 칸은 이미 계정이 있는 사람을 고를 수 없다(13-367 ①) — 여러 번 돌려도 되게 잇기는 api 로 한다
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const two = people.find((p) => p.email === 'e2e-person-2@example.com')!
  const res = await page.request.post('/api/admin/accounts', { data: { personId: two.id } })
  expect(res.ok(), await res.text()).toBe(true)
  return uniqueTag(6)
}

/**
 * 관리 책임자 지정 · 이관 대기 · 이관 취소(단계 U-5, 03-decisions 8-3). 테스트 계정은 최고 관리자라 지정과 취소만 본다.
 * 받는 사람의 "이관 확인" · 요청 처리 · 최고 관리자 보고는 다른 계정으로 로그인해야 해서 DB 테스트
 * (modules/account/tests/requests.db.test.ts)이 본다. 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */
test('최고 관리자가 소프트웨어의 관리 책임자를 지정하면 이관 대기가 되고, 거두면 권한 변경 기록에 둘 다 남는다', async ({ page }) => {
  const tag = await withCandidate(page)

  // ── 소프트웨어 하나 ──
  const res = await page.request.post('/api/account/software', {
    data: { name: `E2E 관리 책임 ${tag}`, vendor: null, type: 'SAAS', note: null },
  })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/ko/software/${id}`)

  // ── 머리에 "관리 책임자 없음 · 변경". 처리 대기 상자는 요청이 있을 때만 — 0건이면 그리지 않는다(13-119, 리뷰 R-47 — 예전에는 "요청 0건" 상자) ──
  const head = page.locator('.mgr-head')
  await expect(head).toContainText('관리 책임자')
  await expect(head).toContainText('없음')
  await expect(page.locator('.req-box')).toHaveCount(0)

  // ── 지정 — 사람과 사유. 받는 사람이 확인하기 전까지 이관 대기다 ──
  await head.locator('button:has-text("변경")').click()
  await expect(head.locator('.mgr-form button:has-text("지정")')).toBeDisabled()
  // 맡길 사람은 검색형 한 사람 칸(13-362) — 후보는 찾을 때 불러오고, 로그인 계정이 없는 점검 대상 3 은 없다
  await head.locator('.mgr-form .pick__value').click()
  await head.locator('input.pick__search').fill('점검 대상')
  await expect(head.getByRole('option').filter({ hasText: '점검 대상 3' })).toHaveCount(0)
  await head.getByRole('option').filter({ hasText: '점검 대상 2' }).first().click()
  await head.locator('.mgr-form input:not(.pick__search)').fill(`디자인 도구 담당 ${tag}`)
  await head.locator('.mgr-form button:has-text("지정")').click()
  await expect(head.locator('.tag--pending')).toHaveText('이관 대기 — 점검 대상 2')
  await expect(head).toContainText('없음')

  // ── 거두기 — 사유 필수 ──
  await head.locator('button.btn-link:has-text("이관 취소")').click()
  await expect(head.locator('.mgr-form button:has-text("이관 취소")')).toBeDisabled()
  await head.locator('.mgr-form input:not(.pick__search)').fill(`잘못 지정 ${tag}`)
  await head.locator('.mgr-form button:has-text("이관 취소")').click()
  await expect(head.locator('.tag--pending')).toHaveCount(0)

  // ── 권한 변경 기록 — 종류 "관리 책임자", 대상은 객체 ──
  await page.goto('/ko/admin/log')
  const log = page.locator('.admin__table--log tbody tr')
  const asked = log.filter({ hasText: `디자인 도구 담당 ${tag}` })
  await expect(asked).toHaveCount(1)
  await expect(asked).toContainText('관리 책임자')
  await expect(asked).toContainText(`소프트웨어 · E2E 관리 책임 ${tag}`)
  await expect(log.filter({ hasText: `잘못 지정 ${tag}` })).toHaveCount(1)
})

test('소프트웨어 목록에 "관리 책임자 재지정 필요" 거르기가 있다', async ({ page }) => {
  await page.goto('/ko/software')
  await expect(page.locator('.software__check label')).toHaveText('관리 책임자 재지정 필요')
  // 고르면 곧바로 거른다 — "적용" 버튼이 없다(03-decisions S-1)
  await page.locator('.software__check input[type=checkbox]').check()
  await page.waitForURL(/managerLeft=1/)
  await expect(page.locator('.software__check input[type=checkbox]')).toBeChecked()
})

test('하드웨어 자산도 같다 — 자산 상세 머리에서 지정하면 이관 대기, 거두면 권한 변경 기록에 "하드웨어 · {자산}"(단계 U-5b)', async ({ page }) => {
  const tag = await withCandidate(page)
  const res = await page.request.post('/api/lifecycle/assets', {
    data: {
      name: `E2E 관리 장비 ${tag}`, serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    },
  })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/ko/assets/${id}`)
  const assetNo = (await page.locator('.page-head h1').textContent())!.trim()

  // 요약 카드 "관리 책임자" — 없으면 "없음" 과 "관리 책임자 지정"(인포그래픽형, 리뷰 R-153)
  const head = page.getByRole('region', { name: '관리 책임자', exact: true }).locator('.mgr-head')
  await expect(head.locator('.mgr-head__big')).toHaveText('없음')
  await head.locator('button:has-text("관리 책임자 지정")').click()
  // 맡길 사람은 검색형 한 사람 칸(13-362) — 로그인 계정이 이어진 사람만 후보다
  await pickPerson(head, head.locator('.mgr-form .pick__value'), '점검 대상 2')
  await head.locator('.mgr-form input:not(.pick__search)').fill(`장비 담당 ${tag}`)
  await head.locator('.mgr-form button:has-text("지정")').click()
  await expect(head.locator('.tag--pending')).toHaveText('이관 대기 — 점검 대상 2')

  await head.locator('button.btn-link:has-text("이관 취소")').click()
  await head.locator('.mgr-form input:not(.pick__search)').fill(`잘못 지정 ${tag}`)
  await head.locator('.mgr-form button:has-text("이관 취소")').click()
  await expect(head.locator('.tag--pending')).toHaveCount(0)

  await page.goto('/ko/admin/log')
  const asked = page.locator('.admin__table--log tbody tr').filter({ hasText: `장비 담당 ${tag}` })
  await expect(asked).toHaveCount(1)
  await expect(asked).toContainText(`하드웨어 · ${assetNo} E2E 관리 장비 ${tag}`)
})

test('자산 목록에 "관리 책임자 재지정 필요" 거르기가 있다(단계 U-5b)', async ({ page }) => {
  await page.goto('/ko/assets')
  await page.locator('#managerLeft').check()
  await page.waitForURL(/managerLeft=1/)
  await expect(page.locator('#managerLeft')).toBeChecked()
  const api = await page.request.get('/api/lifecycle/assets?managerLeft=1')
  expect(api.status()).toBe(200)
})

test('공용 계정도 같다 — 카드 머리에서 책임자를 지정하면 이관 대기, 거두면 사라진다(단계 U-5b)', async ({ page }) => {
  const tag = await withCandidate(page)
  // 만든 사람이 임시 책임자 — 본인을 고르면 곧바로 맡는다(03-flows 21 "공용 계정을 만들 때", R-30)
  const myName = await ensureAdminPerson(page)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email: string }[]
  const me = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())!
  const sw = await page.request.post('/api/account/software', {
    data: { name: `E2E 공용 책임 ${tag}`, vendor: null, type: 'SAAS', note: null },
  })
  const { id: softwareId } = (await sw.json()) as { id: string }
  const made = await page.request.post('/api/account/accounts', {
    data: {
      softwareId, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: me.id, loginId: `shr-${tag}`, access: [me.id],
    },
  })
  expect(made.ok()).toBe(true)

  await page.goto('/ko/accounts/shared')
  const card = page.locator('.shared-card').filter({ hasText: `E2E 공용 책임 ${tag}` })
  const head = card.locator('.mgr-head')
  await expect(head).toContainText(myName)
  await expect(head.locator('.tag--pending')).toHaveCount(0)
  await head.locator('button:has-text("변경")').click()
  // 맡길 사람은 검색형 한 사람 칸(13-362) — 로그인 계정이 이어진 사람만 후보다
  await pickPerson(head, head.locator('.mgr-form .pick__value'), '점검 대상 2')
  await head.locator('.mgr-form input:not(.pick__search)').fill(`운영 계정 담당 ${tag}`)
  await head.locator('.mgr-form button:has-text("지정")').click()
  await expect(head.locator('.tag--pending')).toHaveText('이관 대기 — 점검 대상 2')
  // 지금 책임자는 확인 전까지 그대로 맡는다
  await expect(head).toContainText(myName)

  await head.locator('button.btn-link:has-text("이관 취소")').click()
  await head.locator('.mgr-form input:not(.pick__search)').fill(`잘못 지정 ${tag}`)
  await head.locator('.mgr-form button:has-text("이관 취소")').click()
  await expect(head.locator('.tag--pending')).toHaveCount(0)

  await page.goto('/ko/admin/log')
  const asked = page.locator('.admin__table--log tbody tr').filter({ hasText: `운영 계정 담당 ${tag}` })
  await expect(asked).toContainText(`공용 계정 · E2E 공용 책임 ${tag}`)
})

test('공용 계정을 만들 때 다른 사람을 고르면 만든 사람이 맡고 그 사람은 이관 대기다(03-flows 21, R-30)', async ({ page }) => {
  const tag = await withCandidate(page)
  const myName = await ensureAdminPerson(page)
  const sw = `E2E 공용 만들기 ${tag}`
  const made = await page.request.post('/api/account/software', { data: { name: sw, vendor: null, type: 'SAAS', note: null } })
  expect(made.ok()).toBe(true)

  await page.goto('/ko/accounts/shared')
  await page.getByRole('link', { name: '공용 계정 등록' }).click()
  await page.waitForURL(/\/accounts\/shared\?new=1$/)
  // 책임자를 고르기 전에는 안내가 비어 있고, 고르면 등록한 뒤 무엇이 진행되는지 보인다
  await expect(page.locator('#shared-responsible-help')).toHaveText('')
  // 책임자 칸은 검색형 한 사람 칸(13-362) — 지정할 수 있는 사람만, 로그인 계정이 없는 점검 대상 3 은 없다
  await page.locator('#shared-sw').selectOption({ label: sw })
  const resp = page.locator('.shared-new .pick--one').filter({ has: page.locator('#shared-responsible') })
  await page.locator('#shared-responsible').click()
  await resp.locator('input.pick__search').fill('점검 대상')
  await expect(resp.getByRole('option').filter({ hasText: '점검 대상 3' })).toHaveCount(0)
  await resp.getByRole('option').filter({ hasText: '점검 대상 2' }).first().click()
  const next = '점검 대상 2 님에게 확인 알림을 보냅니다. 확인할 때까지는 내가 관리 책임자입니다.'
  await expect(page.locator('#shared-responsible-help')).toHaveText(next)
  await expect(page.locator('#shared-responsible')).toHaveAccessibleDescription(next)
  await page.fill('#shared-login', `mk-${tag}`)
  await pickChip(page.locator('.shared-new .pick--many'), myName)
  await page.locator('.shared-new').getByRole('button', { name: '등록', exact: true }).click()

  const head = page.locator('.shared-card').filter({ hasText: `mk-${tag}` }).locator('.mgr-head')
  await expect(head).toContainText(myName)
  await expect(head.locator('.tag--pending')).toHaveText('이관 대기 — 점검 대상 2')
})
