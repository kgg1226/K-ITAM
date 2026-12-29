import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-321 — 가져오기 진행 화면 공통 틀(screens/integrity "가져오기 공통", 13-387 ③). 원격 접속 기록의 오류가 50행을 넘으면 목록 끝에 "외 n건"
 * (12px · `--tx3`), 적용 버튼은 "오류 n행을 빼고 m건 적용". 건수 줄은 오류만 붉은색, 해외는 주황. 단계 이름은 다섯 종류가 같다.
 * 접속 위치 기록이 켜져 있어야 하므로 r195 뒤 같은 **빈 테스트 DB** 에서만 돈다(`E2E_EMPTY_DB=1`). 이름은 지어낸 것, 메일은 example.com,
 * IP 는 문서용 대역. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r321/).
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

function kstAgo(days: number, minute: number): string {
  const d = new Date(Date.now() + 9 * 3600_000 - days * 86400_000)
  return `${d.toISOString().slice(0, 10)} ${String(9 + (minute % 9)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

test('원격 접속 기록 — 오류 50행 초과는 "외 n건", 적용 버튼에 뺄 행 수 (R-321)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1(r195 가 접속 위치 기록을 켠 뒤)')
  const errors = watchErrors(page)
  await page.goto('/ko/import?kind=access')
  test.skip(!(await page.getByRole('link', { name: '원격 접속 기록', exact: true }).count()), '접속 위치 기록이 꺼져 있다 — r195 를 먼저 돌린다')

  const tag = uniqueTag()
  const email = `r321-${tag}@example.com`
  const made = await page.request.post('/api/directory/people', { data: { name: `채윤서 ${tag}`, email, orgId: null, jobRoleId: null } })
  expect(made.ok()).toBe(true)
  const m = randomInt(0, 600)
  const file = [
    '일시,계정,출발지 IP,기기',
    `${kstAgo(2, m)},${email},198.51.100.${randomInt(1, 250)},`,
    `${kstAgo(1, m + 1)},${email},198.51.100.${randomInt(1, 250)},`,
    ...Array.from({ length: 60 }, (_, i) => `어제 ${i},${email},198.51.100.7,`), // 4행 ~ 63행 — 일시 형식 오류
  ].join('\n')

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/access-location/import')
  const steps = page.getByRole('list', { name: '진행 단계' })
  await expect(steps.locator('li')).toHaveText(['1예시 파일 다운로드', '2파일 업로드', '3미리보기', '4적용'])
  await expect(page.getByRole('link', { name: '예시 파일 다운로드' })).toHaveAttribute('href', '/api/ip-guard/access-location/import/template')
  await expect(page.locator('#access-import-limit')).toHaveText('CSV UTF-8 · 5MB · 20,000행까지')
  await page.locator('select[name="source"]').selectOption('VPN')
  await page.locator('#access-import-file').setInputFiles({ name: 'vpn.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()

  const preview = page.getByRole('region', { name: '미리보기' })
  await expect(steps.locator('[aria-current="step"]')).toHaveText('3미리보기')
  const counts = preview.locator('.access-import__counts')
  await expect(counts).toHaveText(/국내\s*2\s*해외\s*0\s*미등록\s*0\s*오류\s*60/)
  // 오류만 붉은색, 0 인 해외는 색 없음
  await expect(counts.locator('.is-error')).toHaveText(/오류\s*60/)
  await expect(counts.locator('.is-warn')).toHaveCount(0)
  const red = await counts.locator('.is-error b').evaluate((e) => getComputedStyle(e).color)
  const row = await preview.locator('.import-flow__row').first().evaluate((e) => getComputedStyle(e).color)
  expect(red).toBe(row) // 건수와 행 번호가 같은 붉은색

  // 목록은 50행까지, 끝에 "외 10건"
  await expect(preview.locator('.access-import__errors li')).toHaveCount(50)
  await expect(preview.locator('.access-import__errors li').first()).toContainText('4행')
  const more = preview.locator('.import-flow__more')
  await expect(more).toHaveText('외 10건')
  await expect(more).toHaveCSS('font-size', '12px')
  expect(await more.evaluate((e) => e.previousElementSibling?.matches('ul.access-import__errors'))).toBe(true)
  const apply = preview.getByRole('button', { name: '오류 60행을 빼고 2건 적용' })
  await expect(apply).toBeEnabled()
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'access-preview-light-1280')

  await apply.click()
  await expect(page.getByRole('status').filter({ hasText: '2건을 넣었습니다.' })).toBeVisible()
  await expect(steps.locator('[aria-current="step"]')).toHaveText('4적용')

  // 오류가 없으면 버튼은 "m건 적용", 목록 대신 "오류인 행이 없습니다."
  const clean = ['일시,계정,출발지 IP,기기', `${kstAgo(3, m + 2)},${email},198.51.100.${randomInt(1, 250)},`].join('\n')
  await page.locator('#access-import-file').setInputFiles({ name: 'vpn2.csv', mimeType: 'text/csv', buffer: Buffer.from(clean) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(preview.locator('.access-import__counts .is-error')).toHaveCount(0)
  await expect(preview.getByText('오류인 행이 없습니다.')).toBeVisible()
  await expect(preview.locator('.import-flow__more')).toHaveCount(0)
  await expect(preview.getByRole('button', { name: '1건 적용', exact: true })).toBeEnabled()
  expect(errors).toEqual([])
})
