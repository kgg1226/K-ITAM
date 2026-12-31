import { expect, test, type Locator } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 틀린 날짜를 친 칸을 밖에서 다시 채우면 틀림도 지운다(리뷰 R-88 · 03-decisions 13-107). 날짜 칸 하나(`DateInput`)를 고친 것이라
 * 두 길로 본다 — 값이 **바뀌는** 채우기(계약 등록의 기간 단추가 종료일을 채움)와 **같은 값**으로 다시 채우기(내보내기의 "이번 달").
 * 컴포넌트를 따로 그릴 테스트 도구가 저장소에 없어, 그 칸을 쓰는 화면에서 본다.
 */

/** 칸의 틀림 — 브라우저가 보는 것(`validity.valid`)과 보조 기술이 듣는 것(`aria-invalid`) */
async function invalid(field: Locator): Promise<{ valid: boolean; aria: string | null }> {
  return { valid: await field.evaluate((el) => (el as HTMLInputElement).validity.valid), aria: await field.getAttribute('aria-invalid') }
}

/** 한국 날짜 기준 이번 달 1일 · 지난달 1일 · 말일(화면 꼴 yyyy/mm/dd) */
function days(): { thisFrom: string; lastFrom: string; lastTo: string } {
  const k = new Date(Date.now() + 9 * 3600_000)
  const f = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '/')
  return {
    thisFrom: f(new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 1))),
    lastFrom: f(new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() - 1, 1))),
    lastTo: f(new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 0))),
  }
}

test('내보내기 — 2026/02/30 을 친 시작일을 "지난달" 로 채우면 틀림이 지워지고 파일 생성이 막히지 않는다 (R-88)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await form.getByRole('checkbox', { name: '자산 목록', exact: true }).uncheck()
  await form.getByRole('checkbox', { name: '소프트웨어 계정 목록', exact: true }).uncheck()
  await form.getByRole('checkbox', { name: '비용', exact: true }).check()

  const from = form.getByRole('textbox', { name: '시작일' })
  await from.fill('2026/02/30')
  await from.press('Tab')
  expect(await invalid(from)).toEqual({ valid: false, aria: 'true' })

  await form.getByRole('group', { name: '기간 빠르게 선택' }).getByRole('button', { name: '지난달' }).click()
  const want = days()
  await expect(from).toHaveValue(want.lastFrom)
  await expect(form.getByRole('textbox', { name: '종료일' })).toHaveValue(want.lastTo)
  expect(await invalid(from)).toEqual({ valid: true, aria: null })

  await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), form.getByRole('button', { name: '다운로드' }).click()])
  await expect(form.getByRole('alert')).toHaveCount(0)
  await expect(form.locator('.exports__done')).toContainText('다운로드함 · ')
  expect(errors).toEqual([])
})

test('내보내기 — 지금 기간과 같은 "이번 달" 로 다시 채워도 친 틀린 글자가 그 값으로 돌아간다 (R-88)', async ({ page }) => {
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await form.getByRole('checkbox', { name: '비용', exact: true }).check()
  const quick = form.getByRole('group', { name: '기간 빠르게 선택' })
  // 기본 기간이 이번 달이다 — 누르면 값이 바뀌지 않는 채우기
  await expect(quick.getByRole('button', { name: '이번 달' })).toHaveAttribute('aria-pressed', 'true')

  const from = form.getByRole('textbox', { name: '시작일' })
  await from.fill('2026/02/30')
  await from.press('Tab')
  expect(await invalid(from)).toEqual({ valid: false, aria: 'true' })

  await quick.getByRole('button', { name: '이번 달' }).click()
  await expect(from).toHaveValue(days().thisFrom)
  expect(await invalid(from)).toEqual({ valid: true, aria: null })
})

test('내보내기 — 읽지 못한 날짜는 빈 칸이 아니라 꼴이 틀렸다고 말한다 (R-88)', async ({ page }) => {
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await form.getByRole('checkbox', { name: '비용', exact: true }).check()
  const from = form.getByRole('textbox', { name: '시작일' })
  await from.fill('2026/02/30')
  await form.getByRole('button', { name: '다운로드' }).click()
  await expect(form.locator('.exports__period .field-error')).toHaveText('날짜는 2026/11/25 형식으로 입력하십시오.')
  await expect(from).toBeFocused()
})

test('계약 등록 — 틀린 종료일을 친 뒤 기간 단추로 다른 날이 채워지면 틀림이 지워진다 (R-88)', async ({ page }) => {
  await page.goto('/ko/contracts/new')
  const term = page.getByRole('group', { name: '기간' })
  await page.getByLabel('시작일', { exact: true }).fill('2026/12/01')
  const end = page.getByLabel('종료일', { exact: true })
  await expect(end).toHaveValue('2027/11/30')

  await end.fill('2027/02/30')
  await end.press('Tab')
  expect(await invalid(end)).toEqual({ valid: false, aria: 'true' })

  await term.getByRole('radio', { name: '1개월' }).check()
  await expect(end).toHaveValue('2026/12/31')
  expect(await invalid(end)).toEqual({ valid: true, aria: null })
})

test('변경 이력 — 기간으로 거른 0건에서 "필터 해제" 를 누르면 날짜 칸도 빈다 (R-88)', async ({ page }) => {
  // 거르기 풀기는 같은 화면으로 가는 링크(클라이언트 이동)라 칸이 새로 그려지지 않는다 — 주소의 날짜가 빠지면 칸도 비어야 한다
  await page.goto('/ko/settings/changes?from=2099-01-01&to=2099-01-31')
  const from = page.getByLabel('시작일', { exact: true })
  const to = page.getByLabel('종료일', { exact: true })
  await expect(from).toHaveValue('2099/01/01')
  await expect(to).toHaveValue('2099/01/31')

  await page.locator('.changes__empty').getByRole('link', { name: '필터 해제' }).click()
  await page.waitForURL((u) => u.pathname.endsWith('/settings/changes') && !u.search.includes('from'))
  await expect(from).toHaveValue('')
  await expect(to).toHaveValue('')
})
