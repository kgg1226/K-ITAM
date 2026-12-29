import { expect, test, type Page } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * 묶음 E(03-flows 17 · 03-decisions 5-2 · E-1~E-7) — 알림함을 **화면으로** 본다.
 * 분실 신고 한 건을 만들고, 받는 계정을 아무도 정하지 않았으므로 시스템 운영자(테스트 계정)가 받는다.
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
  return assetId
}

test('분실 신고가 알림함에 들어오고, 펼치면 읽음이 되며, 받는 계정은 시스템 운영자가 정한다', async ({ page }) => {
  const tag = uniqueTag(7)
  const name = `E2E 알림 자산 ${tag}`
  const reason = `E2E 테스트 신고 ${tag}`
  const assetId = await reportLost(page, name, reason)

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
  await expect(tabs.getByRole('link', { name: /^처리 완료/ })).toHaveAttribute('href', '/ko/notifications?tab=done')
  const today = page.getByRole('region', { name: '오늘' })

  // ── 안 읽은 줄은 칠하고 굵게, 종류 · 메신저 발송 꼬리표, 누르면 읽음이 되고 해당 화면으로(03-decisions 13-29) ──
  const item = today.locator('.inbox__item').filter({ hasText: name })
  await expect(item).toHaveCount(1)
  await expect(item).toHaveClass(/inbox__item--unread/)
  await expect(item.locator('.inbox__kind')).toHaveText('보안 사고 신고')
  await expect(item.locator('.tag').filter({ hasText: '메신저 발송' })).toHaveCount(1)
  // 분실 신고는 메신저로도 가는 종류라 안 읽은 점이 빨강(정본 Ex12 "빨간 점은 긴급 알림")
  await expect(item.locator('.inbox__dot--urgent')).toHaveCount(1)
  // 줄 전체가 링크 — 분실 신고는 분실 처리 화면으로 간다(갈 곳은 알림을 만든 곳이 적었다)
  const go = item.getByRole('link')
  await expect(go).toHaveAttribute('href', '/ko/incidents')
  await go.click()
  await page.waitForURL(/\/ko\/incidents$/)

  // 읽음이 서버에 남았다 — "전체" 탭에는 읽은 줄로, "안 읽음" 탭(처음)에는 없다. 읽음은 떠나며 보내므로 늦을 수 있다
  await expect(async () => {
    await page.goto('/ko/notifications?tab=all')
    await expect(page.locator('.inbox__item').filter({ hasText: name })).not.toHaveClass(/inbox__item--unread/, { timeout: 500 })
  }).toPass()
  await expect(page.locator('.inbox__item').filter({ hasText: name }).locator('.inbox__read')).toHaveText('읽음')
  await page.goto('/ko/notifications')
  await expect(page.locator('.inbox__item').filter({ hasText: name })).toHaveCount(0)

  // ── 처리 완료 탭(13-28) — 분실 신고는 할 일이라 읽었어도 판정 전에는 없고, 판정하면 들어온다 ──
  await page.goto('/ko/notifications?tab=done')
  await expect(page.locator('.inbox__item').filter({ hasText: name })).toHaveCount(0)
  const asset = (await (await page.request.get(`/api/lifecycle/assets/${assetId}`)).json()) as { version: number }
  expect((await page.request.post('/api/loss/judge', {
    data: { assetId, action: 'DISMISS', reason: `E2E 찾음 ${tag}`, version: asset.version },
  })).status()).toBe(204)
  await page.goto('/ko/notifications?tab=done')
  const doneItem = page.locator('.inbox__item').filter({ hasText: name })
  await expect(doneItem).toHaveCount(1)
  await expect(doneItem.locator('.tag').filter({ hasText: /^처리 완료$/ })).toHaveCount(1)
  // 필터 버튼 시절의 주소(unread=1)도 안 읽음 탭이다
  await page.goto('/ko/notifications?unread=1')
  await expect(page.locator('.inbox__item').filter({ hasText: name })).toHaveCount(0)

  // ── 받는 계정 정하기 — 관리자 설정 › 알림 · 메신저로 옮겼다(단계 U-6). 알림함에는 없다 ──
  await page.goto('/ko/notifications')
  await expect(page.locator('.receivers__table')).toHaveCount(0)
  await page.goto('/ko/settings/admin/notify')
  const rows = page.locator('.receivers__table tbody:not(.receivers__fixed) tr')
  // 수신 계정을 지정하는 12종 — 받는 사람이 고정된 5종은 구분선 아래에 따로 있다(13-391). 개인에게 가는 둘(관리 책임 이관 요청 · 의견 처리)은 표에 없다
  // (단계 U-5, 리뷰 R-46 — 새 의견은 고른다)
  await expect(rows).toHaveCount(12)
  await expect(page.locator('.receivers__fixed tr')).toHaveCount(5)
  await expect(rows.filter({ hasText: '새 의견' })).toHaveCount(1)
  // 줄의 "변경" 이 체크 목록을 연다(정본 Ex15). 받을 수 있는 권한은 목록 위에 — 차단을 해제할 수 있는 접속 보안 수정(E-3, U3-10)
  const ipRow = rows.filter({ hasText: 'IP 자동 차단' })
  const ipChange = ipRow.getByRole('button', { name: 'IP 자동 차단 받는 계정 변경' })
  await ipChange.click()
  await expect(ipChange).toHaveAttribute('aria-expanded', 'true')
  await expect(ipRow.locator('.receivers__pick')).toContainText('받을 수 있는 권한: 접속 보안 수정')
  await ipChange.click()
  await expect(ipRow.locator('.receivers__pick')).toHaveCount(0)
  // 할당·해제 요청은 관리 책임자가 먼저 받는다(U6-2) — 설명은 종류 이름의 title(13-391), 다른 줄에는 없다
  await expect(rows.filter({ hasText: '할당·해제 요청' }).locator('th')).toHaveAttribute('title', /소프트웨어별 관리 책임자가 먼저 받고/)
  await expect(page.locator('.receivers__table tbody th[title]')).toHaveCount(1)

  const lostRow = rows.filter({ hasText: '보안 사고 신고' })
  const lostSlack = lostRow.getByRole('switch', { name: '보안 사고 신고 메신저 발송' })
  await expect(lostRow).toContainText('지금은 최고 관리자가 받습니다')
  await expect(lostSlack).toHaveAttribute('aria-checked', 'true')
  await lostRow.getByRole('button', { name: '보안 사고 신고 받는 계정 변경' }).click()
  await expect(lostRow.locator('.receivers__pick')).toContainText('받을 수 있는 권한: 보안 사고 판정 수정')

  // 여러 곳을 고쳐도 바로 저장되지 않는다 — 아래 막대에 건수(S-13)
  const status = page.locator('.receivers__dirty')
  await lostRow.getByRole('checkbox').first().check()
  await lostSlack.click()
  await expect(lostSlack).toHaveAttribute('aria-checked', 'false')
  await expect(status).toHaveText('저장하지 않은 변경 2건')
  await expect(lostRow).toHaveClass(/receivers__row--dirty/)

  // "취소" 는 고치기 전으로
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await expect(status).toHaveText('')
  await expect(lostSlack).toHaveAttribute('aria-checked', 'true')
  await expect(lostRow).toContainText('지금은 최고 관리자가 받습니다')

  // 다시 고치고 다른 화면으로 가려 하면 확인 창 — "계속 수정" 이면 이 화면 그대로
  await lostRow.getByRole('button', { name: '보안 사고 신고 받는 계정 변경' }).click()
  await lostRow.getByRole('checkbox').first().check()
  await lostSlack.click()
  await expect(status).toHaveText('저장하지 않은 변경 2건')
  // 사이드바의 다른 메뉴로 떠나 본다 — 2026-12-01 리뷰 R-50 으로 변경 이력은 묶음 메뉴 "기록" 의 탭이 되어 사이드바 줄 이름이 "기록" 이다
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '기록', exact: true }).click()
  const leave = page.getByRole('dialog', { name: '저장하지 않은 변경이 있습니다' })
  await expect(leave).toBeVisible()
  await expect(leave).toContainText('변경한 2건이 반영되지 않습니다')
  // 처음 포커스는 안전한 쪽(계속 수정)
  await expect(leave.getByRole('button', { name: '계속 수정' })).toBeFocused()
  await leave.getByRole('button', { name: '계속 수정' }).click()
  await expect(leave).toBeHidden()
  await expect(page).toHaveURL(/\/ko\/settings\/admin\/notify$/)
  await expect(status).toHaveText('저장하지 않은 변경 2건')

  // 저장 한 번 — 두 곳이 함께 저장된다
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(status).toHaveText('저장했습니다. 다음 알림부터 적용됩니다.')
  await expect(lostRow).not.toContainText('지금은 최고 관리자가 받습니다')
  await expect(lostRow.locator('.receivers__chips .tag')).toHaveCount(1)
  await expect(lostSlack).toHaveAttribute('aria-checked', 'false')
  await expect(lostRow).not.toHaveClass(/receivers__row--dirty/)

  // 저장한 뒤에는 묻지 않고 떠난다
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '기록', exact: true }).click()
  await page.waitForURL(/\/ko\/settings\/changes/)

  // 바꾼 것은 변경 이력에 남는다 — 받는 계정은 종류마다, 메신저 발송은 설정 한 줄
  await page.goto('/ko/settings/changes?entity=notification_receiver')
  // 작업명은 "수정", 고유한 말 "받는 계정 정하기" 는 내용 맨 앞(03-decisions 13-100)
  const logRow = page.locator('.changes__table tbody tr').filter({ has: page.locator('.changes__work', { hasText: /^수정$/ }) })
    .filter({ has: page.locator('.changes__what', { hasText: /^받는 계정 정하기$/ }) }).filter({ hasText: '보안 사고 신고' })
  await expect(logRow.first()).toContainText('알림 받는 계정')
  await page.goto('/ko/settings/changes?entity=app_setting')
  await expect(page.locator('.changes__table tbody tr').filter({ hasText: '메신저 발송 — 보안 사고 신고 끔' }).first()).toBeVisible()

  // 되돌린다 — 다음 실행이 같은 출발점에서 시작하게(분실 신고는 메신저로도 간다 — 위의 꼬리표 검사가 기댄다)
  await page.goto('/ko/settings/admin/notify')
  await lostRow.getByRole('button', { name: '보안 사고 신고 받는 계정 변경' }).click()
  await lostRow.getByRole('checkbox').first().uncheck()
  await lostSlack.click()
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(lostRow).toContainText('지금은 최고 관리자가 받습니다')
  await expect(lostSlack).toHaveAttribute('aria-checked', 'true')

  // ── 모두 읽음 ──
  await page.goto('/ko/notifications')
  await page.getByRole('button', { name: '모두 읽음' }).click()
  await expect(page.locator('.page-head .count')).toHaveText('안 읽음 0')
  await expect(page.locator('.inbox__item--unread')).toHaveCount(0)
})
