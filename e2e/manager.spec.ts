import { expect, test } from '@playwright/test'
import { ensurePeople } from './helpers'

/**
 * 관리 책임자 지정 · 이관 대기 · 이관 취소(단계 U-5, 03-decisions 8-3). 시험 계정은 최고 관리자라 지정과 취소만 본다.
 * 받는 사람의 "이관 확인" · 요청 처리 · 최고 관리자 보고는 다른 계정으로 로그인해야 해서 DB 시험
 * (modules/account/tests/requests.db.test.ts)이 본다. 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */
test('최고 관리자가 소프트웨어의 관리 책임자를 지정하면 이관 대기가 되고, 거두면 권한 변경 기록에 둘 다 남는다', async ({ page }) => {
  await ensurePeople(page, 3)
  const tag = String(Date.now()).slice(-6)

  // ── 맡길 사람은 로그인 계정이 이어져 있어야 한다 — 권한 부여로 확인 · 만든다(있으면 잇기만) ──
  await page.goto('/ko/admin/users')
  await page.click('button:has-text("권한 부여")')
  const pick = page.locator('.admin__grant select')
  const personId = await pick.locator('option', { hasText: 'e2e-person-2@asset-ledger.local' }).getAttribute('value')
  await pick.selectOption(personId!)
  await page.click('.admin__grant button:has-text("계정 확인 · 만들기")')
  // 결과 창은 늘 뜬다 — 새로 만들었으면 임시 비밀번호, 이미 있었으면 잇기만 했다는 안내. 값은 읽지 않고 닫는다
  await page.click('.admin__temp button:has-text("닫기")')
  await page.waitForURL(/\/ko\/admin\/users\?user=/)

  // ── 소프트웨어 하나 ──
  const res = await page.request.post('/api/account/software', {
    data: { name: `E2E 관리 책임 ${tag}`, vendor: null, type: 'SAAS', note: null },
  })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  await page.goto(`/ko/software/${id}`)

  // ── 머리에 "관리 책임자 없음 · 변경", 본문 맨 위에 처리 대기 상자(최고 관리자는 software 수정이 있다) ──
  const head = page.locator('.mgr-head')
  await expect(head).toContainText('관리 책임자')
  await expect(head).toContainText('없음')
  await expect(page.locator('.req-box h2')).toHaveText('처리 대기 중인 할당·해제 요청 0건')

  // ── 지정 — 사람과 사유. 받는 사람이 확인하기 전까지 이관 대기다 ──
  await head.locator('button:has-text("변경")').click()
  const who = head.locator('.mgr-form select')
  await expect(head.locator('.mgr-form button:has-text("지정")')).toBeDisabled()
  const value = await who.locator('option', { hasText: '점검 대상 2' }).getAttribute('value')
  await who.selectOption(value!)
  await head.locator('.mgr-form input').fill(`디자인 도구 담당 ${tag}`)
  await head.locator('.mgr-form button:has-text("지정")').click()
  await expect(head.locator('.tag--pending')).toHaveText('이관 대기 — 점검 대상 2')
  await expect(head).toContainText('없음')

  // ── 거두기 — 사유 필수 ──
  await head.locator('button.btn-link:has-text("이관 취소")').click()
  await expect(head.locator('.mgr-form button:has-text("이관 취소")')).toBeDisabled()
  await head.locator('.mgr-form input').fill(`잘못 지정 ${tag}`)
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
  await page.locator('.software__check input[type=checkbox]').check()
  await page.click('form button[type=submit]:has-text("적용")')
  await page.waitForURL(/managerLeft=1/)
  await expect(page.locator('.software__check input[type=checkbox]')).toBeChecked()
})
