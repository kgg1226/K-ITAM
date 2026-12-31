import { expect, test } from '@playwright/test'
import { ensureAdminPerson, ensurePeople, pickChip, pickFirstChips, pickPerson, uniqueTag } from './helpers'

/**
 * **화면만으로 끝까지 등록할 수 있는지.** 목록·상세만 만들고 등록 경로를 빠뜨리면
 * api 가 다 있어 모든 검사가 초록인데 시드 없이는 아무것도 만들 수 없다(07-pitfalls 38).
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 보므로 몇 번을 돌려도 같다.
 */
test('소프트웨어 → 플랜 → 계정 할당 → 공용계정 → 일괄 해제', async ({ page }) => {
  await ensurePeople(page, 3)
  // 공용 계정은 만든 사람이 임시 책임자다 — 테스트 계정을 임직원과 이어 둔다(R-30)
  const me = await ensureAdminPerson(page)
  const tag = uniqueTag(6)
  // 소프트웨어 목록은 이름 차례 500개까지다(`listSoftware`) — 앞선 실행이 남긴 소프트웨어에 밀리면 등록한 줄이 목록에 없다(리뷰 R-104).
  // 이 테스트는 화면으로 **새로 등록하는 것**을 보고, 계정 이력이 남은 소프트웨어는 지울 수 없다(13-176 ⑦). 그래서 이름을 하나로
  // 두어 숫자로 시작해 목록 맨 앞에 들게 하고, 앞선 실행이 남긴 같은 이름은 예전 자리의 이름("E2E 흐름 …")으로 바꿔 비킨 뒤 새로 등록한다
  const sw = '0E2E 흐름'
  const left = (await (await page.request.get(`/api/account/software?q=${encodeURIComponent(sw)}`)).json()) as { id: string; name: string; version: number }[]
  for (const s of left.filter((s) => s.name === sw)) {
    const moved = await page.request.patch(`/api/account/software/${s.id}`, { data: { version: s.version, name: `E2E 흐름 지난 ${s.id.slice(0, 8)}` } })
    expect(moved.status(), '앞선 실행의 소프트웨어 이름 비키기').toBe(204)
  }

  // ── 소프트웨어 등록 ──
  await page.goto('/ko/software?view=table')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  await page.fill('#sw-name', sw)
  await page.click('.inline-form button:has-text("저장")')
  const card = page.locator('.software__table tbody tr').filter({ hasText: sw })
  await expect(card).toHaveCount(1)

  // ── 플랜 둘: 상한 있는 것과 없는 것 ──
  await card.locator('.software__open').click()
  // 이름은 할당 영역을 여닫는 버튼 — 상세는 영역 머리의 "상세 보기 →"(13-251, 리뷰 R-189)
  await page.locator('#assign-panel .software__panel-detail').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()

  // 플랜 추가는 계정 탭(처음 탭)의 단추 줄 — 오른쪽 영역에 칸이 열리고, 플랜은 요약 표에 한 줄씩 생긴다(03-decisions 13-54 · 13-64)
  const summary = page.locator('.plan-summary tbody tr')
  await page.getByRole('link', { name: '플랜 추가' }).click()
  await page.fill('#plan-name', '상한 3시트')
  await page.fill('#plan-seats', '3')
  // 단가와 단가 기준 — 분기 ₩270,000 은 월 ₩90,000(13-66). 고치면 "월로 환산" 이 바로 바뀐다
  await page.fill('#plan-price', '270000')
  await page.getByRole('radio', { name: '기타' }).check()
  await page.getByLabel('기타 단가 기준').selectOption({ label: '분기' })
  await expect(page.locator('.plan-form__monthly output')).toContainText('₩90,000')
  await expect(page.locator('.plan-form__monthly output')).toContainText('₩270,000 ÷ 3개월')
  await page.getByRole('radio', { name: '연' }).check()
  await expect(page.locator('.plan-form__monthly output')).toContainText('₩22,500')
  await page.getByRole('radio', { name: '기타' }).check()
  await expect(page.getByLabel('기타 단가 기준')).toHaveValue('3')
  await page.click('.plan-form button:has-text("플랜 만들기")')
  await expect(summary).toHaveCount(1)
  // 요약 표의 좌석당 월 단가 — 같은 셈이다
  await expect(summary.first()).toContainText('₩90,000')

  await page.getByRole('link', { name: '플랜 추가' }).click()
  await page.fill('#plan-name', '상한 없음')
  // 좌석을 비운다 — null 은 0 과 뜻이 다르다(03-flows 10)
  await page.click('.plan-form button:has-text("플랜 만들기")')
  await expect(summary).toHaveCount(2)
  // 상한이 없으면 막대 없이 "사용 n시트"(13-193 ①) — 상한 숫자 · "무제한" 은 적지 않는다
  await expect(summary.filter({ hasText: '상한 없음' }).locator('.seat-use__used')).toHaveText(/^사용 \d+시트$/)
  await expect(summary.filter({ hasText: '상한 없음' }).locator('.seat__bar')).toHaveCount(0)

  // 플랜 수정 — 줄 끝 ⋯ 에서 같은 칸을 연다. 단가 기준이 저장돼 있다(분기)
  await summary.filter({ hasText: '상한 3시트' }).getByRole('button', { name: '상한 3시트 플랜 더 보기' }).click()
  await summary.filter({ hasText: '상한 3시트' }).getByRole('link', { name: '플랜 수정' }).click()
  await expect(page).toHaveURL(/do=plan-edit&pid=[0-9a-f-]{36}/)
  await expect(page.locator('#plan-price')).toHaveValue('270000')
  await expect(page.getByRole('radio', { name: '기타' })).toBeChecked()
  await expect(page.getByLabel('기타 단가 기준')).toHaveValue('3')
  await page.locator('#sw-side').getByRole('link', { name: '닫기' }).click()
  await expect(page.locator('#sw-side')).toHaveCount(0)

  // ── 계정 할당: 여러 명을 한 번에(계정 탭) ──
  await page.goto(detail)
  await page.getByRole('link', { name: '계정 할당' }).click()
  // "계정 할당" 은 주소를 바꾸는 링크다 — 오른쪽 영역이 열린 뒤에 고른다. 사람 칸은 검색형 여러 사람 칸(13-367 ⑤)
  await expect(page).toHaveURL(/do=assign/)
  const n = await pickFirstChips(page.locator('.assign fieldset .pick--many'), 3)
  // 건너뛰지 않는다 — 전제는 위에서 만들었다. 비어 있으면 그것이 결함이다.
  expect(n, '할당할 임직원이 화면에 없다').toBeGreaterThan(0)
  await page.locator('.assign').getByLabel('플랜', { exact: true }).selectOption({ label: '상한 3시트' })
  await page.click('.assign button:has-text("계정 할당")')
  await expect(page.locator('.assign .field-done')).toContainText(`${n}명`)

  // 좌석 집계에 바로 반영된다 — 계정 탭의 플랜 요약 표와 플랜 칩
  await page.goto(detail)
  const capped = summary.filter({ has: page.locator('.seat__bar') })
  await expect(capped.locator('.seat-use__used')).toHaveText(`사용 ${n}시트`)
  await expect(page.getByRole('list', { name: '플랜 필터' }).getByRole('link', { name: /^상한 3시트/ })).toContainText(String(n))

  // ── 공용계정: 책임자와 명단이 둘 다 있어야 저장된다 ──
  await page.goto('/ko/accounts/shared')
  await page.getByRole('link', { name: '공용 계정 등록' }).click()
  await page.locator('#shared-sw').selectOption({ label: sw })
  const save = page.locator('.shared-new').getByRole('button', { name: '등록', exact: true })
  await save.click()
  await expect(page.locator('.shared-new .field-error')).toContainText('책임자')

  // 책임자는 지정할 수 있는 사람(로그인 계정이 이어진 재직자)에서 고른다 — 본인을 고르면 곧바로 맡는다
  await pickPerson(page.locator('.shared-new .pick--one'), page.locator('#shared-responsible'), me)
  await expect(page.locator('#shared-responsible-help')).toHaveText('등록하면 바로 책임자가 됩니다.')
  await save.click()
  await expect(page.locator('.shared-new .field-error')).toContainText('접근 가능자')

  await page.fill('#shared-login', `shared-${tag}`)
  await pickChip(page.locator('.shared-new .pick--many'), me)
  await save.click()
  await expect(page.locator('.shared-card').filter({ hasText: `shared-${tag}` })).toHaveCount(1)
  await expect(page.locator('.shared-new')).toHaveCount(0)

  // ── 일괄 해제: DELETE 가 version 을 받으므로 본문 없이 보내면 400 이다 ──
  // 여러 명 해제는 소프트웨어 상세의 계정 표에서 한다 — 계정 관리 표는 "회수 필요" 줄만 고른다(03-decisions 13-47)
  await page.goto(detail)
  const rows = page.locator('table.accounts tbody tr').filter({ has: page.locator('td:first-child input[type=checkbox]') })
  const count = await rows.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < Math.min(2, count); i++) {
    await rows.nth(i).locator('td:first-child input[type=checkbox]').check()
  }
  await page.getByRole('region', { name: '선택한 항목 일괄 처리' }).getByRole('button', { name: /^선택한 \d+개 해제$/ }).click()
  await expect(page.locator('.field-done')).toContainText('해제')
})
