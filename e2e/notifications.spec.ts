import { expect, test, type Page } from '@playwright/test'

/**
 * 묶음 E(03-flows 17 · 03-decisions 5-2 · E-1~E-7) — 알림함을 **화면으로** 본다.
 * 분실 신고 한 건을 만들고, 받는 계정을 아무도 정하지 않았으므로 시스템 운영자(시험 계정)가 받는다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 바꾼 받는 계정은 끝에서 되돌린다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function reportLost(page: Page, name: string, reason: string) {
  const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId: null, ...blank } })
  expect(res.status()).toBe(201)
  const assetId = (await res.json()).id as string
  expect((await page.request.post('/api/loss/report', { data: { assetId, reason } })).status()).toBe(204)
}

test('분실 신고가 알림함에 들어오고, 펼치면 읽음이 되며, 받는 계정은 시스템 운영자가 정한다', async ({ page }) => {
  const tag = String(Date.now()).slice(-7)
  const name = `E2E 알림 자산 ${tag}`
  const reason = `E2E 시험 신고 ${tag}`
  await reportLost(page, name, reason)

  // ── 우상단 종 버튼 — 최근 알림 5건까지, 안 읽은 줄은 굵게, 누르면 알림함(읽음 처리 안 함) ──
  await page.goto('/ko')
  await page.locator('.top__icon').click()
  const pop = page.locator('.pop--bell')
  await expect(pop).toBeVisible()
  expect(await pop.locator('.pop__list li').count()).toBeLessThanOrEqual(5)
  const line = pop.locator('.pop__list a').filter({ hasText: name })
  await expect(line).toHaveClass(/pop__unread/)
  await line.click()
  await page.waitForURL(/\/ko\/notifications$/)
  await expect(page.locator('.top__crumb')).toHaveText('알림함')

  // ── 탭(S-10) — 처음은 "안 읽음", 일자별 묶음의 "오늘" 카드에 든다(step-U U-12h) ──
  const tabs = page.getByRole('navigation', { name: '알림 묶음' })
  await expect(tabs.getByRole('link', { name: /^안 읽음/ })).toHaveAttribute('aria-current', 'page')
  await expect(tabs.getByRole('link', { name: /^전체/ })).toHaveAttribute('href', '/ko/notifications?tab=all')
  const today = page.getByRole('region', { name: '오늘' })

  // ── 안 읽은 줄은 칠하고 굵게, 종류 · Slack 발송 꼬리표, 펼치면 본문과 함께 읽음 ──
  const item = today.locator('.inbox__item').filter({ hasText: name })
  await expect(item).toHaveCount(1)
  await expect(item).toHaveClass(/inbox__item--unread/)
  await expect(item.locator('.inbox__kind')).toHaveText('분실 신고')
  await expect(item.locator('.tag').filter({ hasText: 'Slack 발송' })).toHaveCount(1)
  // 분실 신고는 Slack 으로도 가는 종류라 안 읽은 점이 빨강(정본 Ex12 "빨간 점은 긴급 알림")
  await expect(item.locator('.inbox__dot--urgent')).toHaveCount(1)
  await item.locator('summary').click()
  await expect(item.locator('.inbox__body')).toContainText(reason)
  await expect(item).not.toHaveClass(/inbox__item--unread/)
  await expect(item.locator('.inbox__read')).toHaveText('읽음')

  // 새로 불러와도 읽음이다 — 서버에 남았다. "전체" 탭에는 읽은 줄로, "안 읽음" 탭(처음)에는 없다
  await page.goto('/ko/notifications?tab=all')
  await expect(page.locator('.inbox__item').filter({ hasText: name })).not.toHaveClass(/inbox__item--unread/)
  await page.goto('/ko/notifications')
  await expect(page.locator('.inbox__item').filter({ hasText: name })).toHaveCount(0)
  // 필터 버튼 시절의 주소(unread=1)도 안 읽음 탭이다
  await page.goto('/ko/notifications?unread=1')
  await expect(page.locator('.inbox__item').filter({ hasText: name })).toHaveCount(0)

  // ── 받는 계정 정하기 — 관리자 설정 › 알림 · Slack 으로 옮겼다(단계 U-6). 알림함에는 없다 ──
  await page.goto('/ko/notifications')
  await expect(page.locator('.receivers__table')).toHaveCount(0)
  await page.goto('/ko/settings/admin/notify')
  const rows = page.locator('.receivers__table tbody tr')
  // 13종 가운데 받는 사람이 정해진 둘(관리 책임자 처리 내역 · 관리 책임 이관 요청)은 고르지 않는다(단계 U-5)
  await expect(rows).toHaveCount(11)
  const ipRow = rows.filter({ hasText: 'IP 자동 차단' })
  // 받을 수 있는 권한 — 차단을 해제할 수 있는 접속 보안 수정(E-3, 2026-11-24 05-questions U3-10)
  await expect(ipRow.locator('td').first()).toHaveText('접속 보안 수정')
  const lostRow = rows.filter({ hasText: '분실 신고' })
  await expect(lostRow.locator('td').first()).toHaveText('분실 판정 수정')
  await expect(lostRow).toContainText('지금은 최고 관리자가 받습니다')

  const box = lostRow.getByRole('checkbox').first()
  await box.check()
  await lostRow.getByRole('button', { name: '저장' }).click()
  await expect(lostRow.locator('.field-done')).toHaveText('저장했습니다. 다음 알림부터 적용됩니다.')
  await expect(lostRow).toContainText('아무도 고르지 않으면 최고 관리자가 받습니다.')

  // 바꾼 것은 변경 이력에 남는다
  await page.goto('/ko/settings/changes?entity=notification_receiver')
  const logRow = page.locator('.changes__table tbody tr').filter({ has: page.locator('.changes__work', { hasText: /^받는 계정 정하기$/ }) }).filter({ hasText: '분실 신고' })
  await expect(logRow.first()).toContainText('알림 받는 계정')

  // 되돌린다 — 다음 실행이 같은 출발점에서 시작하게
  await page.goto('/ko/settings/admin/notify')
  await rows.filter({ hasText: '분실 신고' }).getByRole('checkbox').first().uncheck()
  await rows.filter({ hasText: '분실 신고' }).getByRole('button', { name: '저장' }).click()
  await expect(rows.filter({ hasText: '분실 신고' })).toContainText('지금은 최고 관리자가 받습니다')

  // ── 모두 읽음 ──
  await page.goto('/ko/notifications')
  await page.getByRole('button', { name: '모두 읽음' }).click()
  await expect(page.locator('.page-head .count')).toHaveText('안 읽음 0')
  await expect(page.locator('.inbox__item--unread')).toHaveCount(0)
})
