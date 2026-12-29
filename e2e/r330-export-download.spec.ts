import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-330(13-390 ①) — 즉시 내보내기는 "다운로드" 한 번으로 끝난다. 결과 카드 · 두 번째 버튼 · 과정 그림 · 안내 문장이 없다.
 * 생성 중에는 "생성 중…" 이고 더 눌러도 요청이 하나만 간다. 끝나면 버튼 아래 "다운로드함 · 파일명 · 시각", 실패하면 같은 자리에 붉은 한 줄.
 * 마스킹 규칙은 스위치 이름의 title 과 스위치 설명(화면 읽기)으로만 있다.
 */

test('한 번으로 저장 · 완료 한 줄 · 초점 유지 · 중복 요청 없음 (R-330)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  // 지운 것 — 과정 그림 · 결과 카드 · 머리 설명 · 표 아래 보관 안내
  await expect(page.locator('.exports__steps, .exports__process, .exports__result')).toHaveCount(0)
  await expect(page.locator('.page-head__text > p')).toHaveCount(0)
  await expect(page.getByText('5년 보관', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '월별 묶음' })).toHaveAttribute('title', '심사 제출용 · 매월 1일 09:00 자동 생성 · 5년 보관')

  // 마스킹 규칙 — 보이는 문장 없이 title 과 스위치 설명
  const sw = form.getByRole('switch', { name: '개인정보 가리기' })
  await expect(sw).toHaveAccessibleDescription(/이름은 가운데 글자를/)
  await expect(form.locator('.exports__mask strong')).toHaveAttribute('title', /이메일은 앞 3글자를/)
  // 글은 화면 읽기용 한 곳(.sr-only)에만 있다 — 보이는 안내 문장이 없다
  await expect(form.getByText('이름은 가운데 글자를', { exact: false })).toHaveClass(/sr-only/)

  // 응답을 잠시 붙잡아 생성 중 모습과 중복 클릭을 본다
  let calls = 0
  let release!: () => void
  const held = new Promise<void>((r) => { release = r })
  await page.route('**/api/exports/instant', async (route) => {
    calls += 1
    await held
    await route.continue()
  })
  const go = form.getByRole('button', { name: '다운로드' })
  await go.click()
  const busy = form.getByRole('button', { name: '생성 중…' })
  await expect(busy).toHaveAttribute('aria-disabled', 'true')
  await expect(busy).toBeFocused()
  await busy.click({ force: true })
  await busy.press('Enter')
  const downloading = page.waitForEvent('download', { timeout: 30_000 })
  release()
  const download = await downloading
  expect(calls).toBe(1)
  const name = download.suggestedFilename()
  expect(name).toMatch(/^K-ITAM_내보내기_\d{8}\.zip$/)
  const done = form.getByRole('status').filter({ hasText: '다운로드함' })
  await expect(done).toHaveText(new RegExp(`^다운로드함 · ${name.replace('.', '\\.')} · \\d{2}:\\d{2}$`))
  await expect(go).toBeFocused()
  await expect(go).not.toHaveAttribute('aria-disabled', 'true')
  // 입력은 그대로 — 대상 선택이 남아 있다
  await expect(form.getByRole('checkbox', { name: '자산 목록', exact: true })).toBeChecked()
  // 임시 주소는 저장 뒤 해제 — 페이지에 blob 링크가 남지 않는다
  await expect(page.locator('a[href^="blob:"]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('실패하면 같은 자리에 붉은 한 줄 · 사유 선택 전에는 비활성 (R-330)', async ({ page }) => {
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await page.route('**/api/exports/instant', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }))
  await form.getByRole('button', { name: '다운로드' }).click()
  await expect(form.getByRole('alert')).toHaveText('처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.')
  await expect(form.locator('.exports__done')).toHaveText('')
  await expect(form.getByRole('button', { name: '다운로드' })).toBeFocused()

  // 마스킹을 끄면 주황 한 줄 + 사유 선택 — 고르기 전에는 누를 수 없다
  await page.unroute('**/api/exports/instant')
  await form.getByRole('switch', { name: '개인정보 가리기' }).click()
  await expect(form.locator('.exports__mask-off')).toHaveText('이름과 이메일 원문이 저장되고, 최고 관리자에게 알림이 전송됩니다.')
  await expect(form.getByRole('button', { name: '다운로드' })).toBeDisabled()
  await form.getByRole('combobox', { name: '내보내기 사유' }).selectOption('AUDIT')
  await expect(form.getByRole('button', { name: '다운로드' })).toBeEnabled()
})
