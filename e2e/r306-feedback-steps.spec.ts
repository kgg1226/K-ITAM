import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-306 — 의견함 상세 상태 단계 줄(03-decisions 13-374 ④, 기준 그림 mockup/infographic-1226/feedback.png).
 *
 * - 상태: 네 단계 줄(지금 단계 강조) + [다음 단계로] · [반려] + "적은 사람에게 알림 감"(title). 색 설명 문단 없음.
 * - 건너뛰기 · 앞 단계로는 ⋯ "상태 직접 지정"(기존 선택 칸 + 저장). 세 경로가 같은 상태 값을 저장한다.
 * - 공개 등록: 주황 태그 "등록하면 누구나 봄 · GitHub 에서만 수정" + 넣지 않는 네 가지 취소선 칩. 비공개 신고 안내는 버튼 title + 칩.
 *
 * 캡처는 `SHOT_DIR` 이 있을 때만. 제목은 지어낸 것이다(03-decisions 13-150).
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function submit(page: Page, kind: 'BUG' | 'SECURITY', title: string): Promise<string> {
  const res = await page.request.post('/api/feedback', {
    data: { kind, title, happened: '목록 화면의 표가 화면 밖으로 잘립니다.', expected: '표가 한 화면에 보여야 합니다.', screenPath: '/ko/assets' },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

test('세 경로(다음 단계 · 반려 · 상태 직접 지정)가 같은 상태 값을 저장하고, 반려 사유가 없으면 오류 (R-306)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const id = await submit(page, 'BUG', `E2E 단계 줄 ${tag} — 표가 잘림`)
  await page.goto(`/ko/feedback?id=${id}`)
  const detail = page.locator('.fb-detail')
  const steps = detail.getByRole('list', { name: '상태' })
  const head = detail.locator('.fb-detail__head > span')

  await expect(steps.locator('[aria-current="step"]')).toHaveText('접수')
  await detail.getByRole('button', { name: '다음 단계로' }).click()
  await expect(head).toHaveText('검토 중')
  await shot(page, 'feedback-1280')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  await shot(page, 'feedback-1280-dark')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

  await detail.getByRole('button', { name: '다음 단계로' }).click()
  await expect(head).toHaveText('Git 작업 등록')
  await detail.getByRole('button', { name: '다음 단계로' }).click()
  await expect(head).toHaveText('완료')
  await expect(steps.locator('li.is-done')).toHaveText(['접수', '검토 중', 'Git 작업 등록'])
  await expect(detail.getByRole('button', { name: '다음 단계로' })).toBeDisabled()
  await expect(detail.getByRole('button', { name: '다음 단계로' })).toHaveAttribute('title', /상태 직접 지정/)

  // 상태 직접 지정 — 완료에서 검토 중으로 바로잡음(앞 단계)
  await detail.getByRole('button', { name: '상태 메뉴' }).click()
  await detail.getByRole('button', { name: '상태 직접 지정' }).click()
  await detail.getByRole('combobox', { name: '상태 직접 지정' }).selectOption({ label: '검토 중' })
  await detail.getByRole('button', { name: '저장', exact: true }).click()
  await expect(head).toHaveText('검토 중')

  // 반려 — 사유가 비면 저장되지 않는다(브라우저가 막음), 서버도 사유 없는 반려를 받지 않는다
  await detail.getByRole('button', { name: '반려', exact: true }).click()
  await detail.getByRole('button', { name: '반려 저장' }).click()
  await expect(detail.getByRole('textbox', { name: '반려 사유' })).toHaveJSProperty('validity.valueMissing', true)
  await expect(head).toHaveText('검토 중')
  await detail.getByRole('textbox', { name: '반려 사유' }).fill('이번 범위가 아닙니다')
  await detail.getByRole('button', { name: '반려 저장' }).click()
  await expect(head).toHaveText('반려')
  expect(errors).toEqual([])
})

test('공개 경고 태그 · 칩과 비공개 신고 칩, 390px 에서 단계 줄 · 버튼이 밀리지 않음 (R-306)', async ({ page }) => {
  const tag = uniqueTag(6)
  const pubId = await submit(page, 'BUG', `E2E 공개 경고 ${tag} — 표가 잘림`)
  await page.goto(`/ko/feedback?id=${pubId}`)
  const detail = page.locator('.fb-detail')
  await expect(detail.locator('.fb-warn .tag--caution')).toHaveText('등록하면 누구나 봄 · GitHub 에서만 수정')
  await expect(detail.locator('.fb-warn').getByRole('listitem')).toHaveText(['이름', '이메일', '자산번호', '시리얼', '→ 서버가 한 번 더 마스킹'])

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  expect(await overflowsX(page), '의견 상세 390px').toBe(false)
  const box = await detail.locator('.fb-detail__status').boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(390)
  await shot(page, 'feedback-390')

  await page.setViewportSize({ width: 1280, height: 900 })
  const secId = await submit(page, 'SECURITY', `E2E 비공개 신고 ${tag} — 다른 조직 정보`)
  await page.goto(`/ko/feedback?id=${secId}`)
  await expect(detail.getByRole('list', { name: '상태' }).getByRole('listitem')).toHaveText(['접수', '검토 중', '완료'])
  await expect(detail.locator('.fb-detail__git').getByRole('listitem')).toHaveText(['이름', '이메일', '자산번호', '시리얼', '넣지 않음'])
  // 긴 안내는 읽기 프로그램용(sr-only) · 버튼 title 에만 — 보이는 문단은 GitHub 안내 줄 하나(13-146)
  await expect(detail.locator('.fb-detail__git p:not(.sr-only)').filter({ hasText: '보안 의견은 공개 이슈로 등록하지 않습니다' })).toHaveCount(0)
  await shot(page, 'feedback-security-1280')
})
