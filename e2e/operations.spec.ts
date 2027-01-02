import { expect, test, type Page } from '@playwright/test'
import { gotoAuditRow, overflowsX, settleAudit, uniqueTag, watchErrors } from './helpers'

/**
 * 단계 7 완료 조건을 화면으로 고정한다 — **실사를 한 회차 돌릴 수 있고, CSV 를 넣었을 때 충돌이
 * 제대로 잡힌다.** 분실 신고·판정도 화면으로 한 번 지난다(03-flows 8).
 *
 * 자산은 CSV 로 만든다. 자산번호·시리얼에 실행마다 다른 꼬리를 붙여 몇 번을 돌려도 같다.
 * 로그인 계정은 시드의 시스템 운영자다 — 되돌리기까지 지난다.
 */

const tagOf = () => uniqueTag(7)

/** CSV 를 올려 미리보기로 간다. */
async function upload(page: Page, name: string, lines: string[]) {
  await page.goto('/ko/import')
  await page.setInputFiles('.import__form input[type=file]', {
    name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n'), 'utf8'),
  })
  await page.click('.import__form button[type=submit]')
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)
}

/** 미리보기에서 적용한다. 확인 창은 받아들인다. */
async function applyHere(page: Page) {
  page.once('dialog', (d) => d.accept())
  await page.click('.import__apply button:has-text("적용")')
  await expect(page.locator('.page-head h1 .tag')).toHaveText('적용함', { timeout: 30_000 })
}

/** 자산번호로 상세 화면을 연다. */
async function openAsset(page: Page, assetNo: string) {
  await page.goto(`/ko/assets?q=${encodeURIComponent(assetNo)}`)
  await page.click(`a:text-is("${assetNo}")`)
  await expect(page.locator('.page-head h1')).toHaveText(assetNo)
}

test('CSV — 신규는 등록하고, 한쪽만 맞는 행은 충돌로 잡아 건너뛰고, 되돌리면 칸만 돌아온다', async ({ page }) => {
  const errors = watchErrors(page)
  const t = tagOf()
  const A = `E2E-${t}-A`
  const B = `E2E-${t}-B`

  // ── 1. 둘 다 처음 보는 값 → 신규 ──
  await upload(page, `e2e-${t}-1.csv`, ['자산번호,시리얼,이름', `${A},SA-${t},E2E 가져오기 A`, `${B},SB-${t},E2E 가져오기 B`])
  await expect(page.locator('.import__table tbody tr')).toHaveCount(2)
  await expect(page.locator('.import__kind--new')).toHaveCount(2)
  await applyHere(page)

  // ── 2. 엇갈리는 행 → 충돌, 맞는 행 → 변경. 가져오지 않는 칸은 알린다 ──
  await upload(page, `e2e-${t}-2.csv`, [
    '자산번호,시리얼,이름,사고 상태',
    `${A},SB-${t},,분실`, // A 의 번호 + B 의 시리얼 → DIFFERENT_ASSETS
    `${B},,E2E 가져오기 B 바꿈,`, // B 를 고침
    `E2E-${t}-NONE,SA-${t},,`, // 없는 번호 + A 의 시리얼 → SERIAL_ONLY
  ])
  const kinds = page.locator('.import__table tbody tr td:nth-child(2)')
  await expect(kinds).toHaveText(['충돌 — 건너뜀', '변경', '충돌 — 건너뜀'])
  // 변경하지 않는 필드 — 파일에 있는 열만 센다(리뷰 R-415)
  await expect(page.locator('#import-ignored summary')).toHaveText('변경하지 않는 필드 1')
  await applyHere(page)
  await expect(page.locator('.import__conflicts li')).toHaveCount(2)

  await openAsset(page, B)
  await expect(page.locator('.page-head__text > p')).toContainText('E2E 가져오기 B 바꿈')
  // 충돌로 건너뛴 A 는 사고 상태가 붙지 않았다
  await openAsset(page, A)
  await expect(page.locator('.page-head .chip--suspect_lost')).toHaveCount(0)

  // ── 3. 되돌리기 — 확인 팝업이 되돌릴 자산을 보여 주고, 칸만 돌아온다 ──
  await page.goto('/ko/import')
  const row = page.locator('tr').filter({ hasText: `e2e-${t}-2.csv` })
  await row.locator('button:has-text("취소")').click()
  const dialog = page.locator('.import__revert')
  await expect(dialog).toContainText(B)
  await dialog.locator('.btn--danger').click()
  await expect(row).toContainText('취소됨', { timeout: 30_000 })
  await openAsset(page, B)
  await expect(page.locator('.page-head__text > p')).toContainText('E2E 가져오기 B')
  await expect(page.locator('.page-head__text > p')).not.toContainText('바꿈')

  expect(errors).toEqual([])
})

test('분실 — 자산 화면에서 신고하고 보안 사고 화면에서 확정한다', async ({ page }) => {
  const t = tagOf()
  const L = `E2E-${t}-L`
  await upload(page, `e2e-${t}-loss.csv`, ['자산번호,시리얼,이름', `${L},SL-${t},E2E 분실 대상`])
  await applyHere(page)

  await openAsset(page, L)
  // 사고 신고는 머리의 더 보기(⋯) 안에 있다(03-decisions S-2)
  await page.click('.page-head .more__btn')
  await page.click('.page-head .pop__item:has-text("사고 신고")')
  await page.fill('.incidents__report input', '회의실에 두고 나옴')
  await page.click('.incidents__report button[type=submit]')
  await expect(page.locator('.page-head .chip--suspect_lost')).toHaveText('분실 의심')
  // 판정 중에는 다시 신고하지 않는다
  await expect(page.locator('.page-head .pop__item:has-text("사고 신고")')).toHaveCount(0)

  await page.goto('/ko/incidents')
  const row = page.locator('.incidents__table tr').filter({ hasText: L })
  await row.locator('.incidents__judge input').fill('한 주 찾았으나 없음')
  await row.locator('button:has-text("분실 확정")').click()
  const lost = page.locator('.incidents__sub:has-text("분실로 확정한 자산") + * tr').filter({ hasText: L })
  await expect(lost).toHaveCount(1, { timeout: 15_000 })
  await openAsset(page, L)
  await expect(page.locator('.page-head .chip--lost')).toHaveText('분실')

  // ── 되돌린다 — 확정한 뒤에도 되찾으면 사고 상태가 풀린다 ──
  await page.goto('/ko/incidents')
  await lost.locator('.incidents__judge input').fill('창고에서 찾음')
  await lost.locator('button:has-text("되찾음")').click()
  await expect(lost).toHaveCount(0, { timeout: 15_000 })
  await openAsset(page, L)
  await expect(page.locator('.page-head .chip')).toHaveCount(1) // 운영 상태 칩만
})

test('실사 — 회차를 열어 확인하고 마감하면 지난 회차에 남는다', async ({ page }) => {
  const t = tagOf()
  const S = `E2E-${t}-S`
  const M = `E2E-${t}-M`
  await upload(page, `e2e-${t}-audit.csv`, ['자산번호,시리얼,이름', `${S},SS-${t},E2E 실사 확인`, `${M},SM-${t},E2E 실사 못 봄`])
  await applyHere(page)

  // 중간에 멈춘 실행이 열어 둔 회차가 있으면 그 항목을 먼저 확인해 둔다 — 닫아도 미확인이 쌓이지 않는다(리뷰 R-107 나)
  await settleAudit(page)
  // 마감 확인 창은 미확인이 남을 때만 뜬다 — 정리한 뒤에는 뜨지 않을 수 있어 `once` 대신 이 테스트 내내 받아들인다
  page.on('dialog', (d) => d.accept())
  await page.goto('/ko/audit')
  // 앞선 실행이 열어 둔 회차가 있으면 먼저 닫는다 — 열린 회차는 하나뿐이다
  if (await page.locator('.audit__controls').count()) {
    await page.click('.audit__controls button')
    await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  }
  const name = `E2E 실사 ${t}`
  await page.fill('.audit__open input', name)
  await page.click('.audit__open button[type=submit]')
  await gotoAuditRow(page, S)

  const item = page.locator('.audit__table tr').filter({ hasText: S })
  await expect(item).toHaveCount(1, { timeout: 15_000 })
  await item.locator('.audit__check button').click()
  await expect(item).toContainText('확인함')

  // 이 테스트가 보지 않는 나머지 항목(앞선 실행 · 다른 테스트의 자산)은 확인해 두고 닫는다 — 미확인으로 남는 것은 M 하나(리뷰 R-107 나).
  // 예전에는 원장의 자산이 거의 전부 미확인으로 남아 회차마다 지난 회차 표가 자산 수만큼 자랐다
  await settleAudit(page, [M])
  await page.goto('/ko/audit') // 마감 확인 창이 남은 미확인 수(M 하나)를 말하게 새로 연다
  await page.click('.audit__controls button')
  await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  // 지난 회차에는 확인하지 못한 자산만 남고, 1개월 유예가 시작된다
  const past = page.locator('.audit__past').filter({ hasText: name })
  await expect(past).toHaveCount(1)
  await expect(past.locator('tr').filter({ hasText: S })).toHaveCount(0)
  // 미확인으로 남은 줄은 M 하나뿐이다 — 나머지는 닫기 전에 확인했다(리뷰 R-107 나)
  await expect(past.locator('tbody tr')).toHaveCount(1)
  await expect(past.locator('tr').filter({ hasText: M }).locator('.tag--warn')).toBeVisible()
  await openAsset(page, M)
  await expect(page.locator('.page-head__text > p .tag')).toHaveText('실사 미확인')

  // ── 유예 중에도 확인할 수 있고, 확인하면 표시가 내려간다 ──
  // 마감은 되돌리는 길이 원장에 없다. 다른 자산은 닫기 전에 확인해 두었으니 미확인은 M 하나다.
  await page.goto('/ko/audit')
  await past.locator('tr').filter({ hasText: M }).locator('.audit__check button').click()
  await expect(past.locator('tr').filter({ hasText: M })).toHaveCount(0, { timeout: 15_000 })
  await openAsset(page, M)
  await expect(page.locator('.page-head__text > p .tag')).toHaveCount(0)
})

test('390px — 단계 7 화면이 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/ko/import', '/ko/incidents', '/ko/audit']) {
    await page.goto(path)
    expect(await overflowsX(page), `${path} 이 가로로 넘친다`).toBe(false)
  }
})
