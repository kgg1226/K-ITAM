import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-235 — 접속 위치의 원본을 "원격 접속 기록"(VPN · 보안 접속 서비스)으로 일반화(03-decisions 13-281, 03-flows 30 "원본" · "가져오기").
 * ⋯ 메뉴 "원격 접속 기록 가져오기" · 예시 CSV 다운로드 · 첫 단계 출처 칸(다음부터 지난 값) · 기록 탭 "출처" 열(글자만) ·
 * 관리자 설정 › 외부 연동 "원격 접속 기록" 줄. 접속 위치 기록이 켜져 있어야 하므로 r195 뒤 같은 **빈 테스트 DB** 에서만 돈다(`E2E_EMPTY_DB=1`).
 * 이름은 지어낸 것, 메일은 example.com, IP 는 문서용 대역. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r235/).
 */
const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage })
}

function kstAgo(days: number, minute: number): string {
  const d = new Date(Date.now() + 9 * 3600_000 - days * 86400_000)
  return `${d.toISOString().slice(0, 10)} ${String(9 + (minute % 9)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

test('원격 접속 기록 — 출처 칸 · 예시 CSV · 출처 열 · 외부 연동 줄 (R-235)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1(r195 가 접속 위치 기록을 켠 뒤)')
  const errors = watchErrors(page)
  await page.goto('/ko/import?kind=access')
  test.skip(!(await page.getByRole('link', { name: '원격 접속 기록', exact: true }).count()), '접속 위치 기록이 꺼져 있다 — r195 를 먼저 돌린다')

  // ① ⋯ 메뉴 이름
  await page.goto('/ko/settings/access-location')
  await page.locator('.more__btn').first().click()
  const open = page.getByRole('menuitem', { name: '원격 접속 기록 가져오기' }).or(page.getByRole('link', { name: '원격 접속 기록 가져오기' }))
  await expect(open).toBeVisible()
  await open.click()
  await page.waitForURL(/\/ko\/import\?kind=access$/)
  await expect(page.getByRole('heading', { level: 1, name: 'CSV 가져오기' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '가져올 종류' }).locator('[aria-current="page"]')).toHaveText('원격 접속 기록')

  // ② 형식 안내 문장 대신 예시 CSV — 가져오기가 읽는 머리, 지어낸 값만
  const link = page.getByRole('link', { name: '예시 파일 다운로드' })
  await expect(link).toHaveAttribute('href', '/api/ip-guard/access-location/import/template')
  const tpl = await page.request.get('/api/ip-guard/access-location/import/template')
  expect(tpl.status()).toBe(200)
  expect(tpl.headers()['content-disposition']).toContain('attachment')
  const body = await tpl.text()
  expect(body).toContain('"일시","계정","출발지 IP","기기"')
  expect(body).toContain('@example.com')
  await expect(page.locator('main')).not.toContainText('열 —')

  // ③ 출처 칸 — 보안 접속 서비스로 한 줄 넣는다
  const tag = uniqueTag()
  const email = `r235-${tag}@example.com`
  const made = await page.request.post('/api/directory/people', { data: { name: `서하린 ${tag}`, email, orgId: null, jobRoleId: null } })
  expect(made.ok()).toBe(true)
  const person = (await made.json()) as { id: string }
  const file = ['일시,계정,출발지 IP,기기', `${kstAgo(1, randomInt(0, 600))},${email},198.51.100.${randomInt(1, 250)},`].join('\n')
  const source = page.locator('select[name="source"]')
  await expect(source.locator('option')).toHaveText(['선택', 'VPN', '보안 접속 서비스'])
  await page.locator('#access-import-file').setInputFiles({ name: 'remote.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
  await source.selectOption('SECURE_ACCESS')
  await page.setViewportSize({ width: 1280, height: 900 })
  await shot(page, 'import-1280')
  await page.getByRole('button', { name: '미리보기' }).click()
  await expect(page.locator('.access-import__counts')).toBeVisible()
  await page.getByRole('button', { name: '1건 적용' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1건을 넣었습니다.' })).toBeVisible()

  // ④ 다음 가져오기는 지난 출처가 미리 들어 있다
  await page.reload()
  await expect(source).toHaveValue('SECURE_ACCESS')

  // ⑤ 기록 탭 "출처" 열 — 글자만(태그 · 색 없음), 구획에는 없다
  await page.goto(`/ko/settings/access-location?person=${person.id}`)
  await expect(page.locator('.access-table thead th').nth(1)).toHaveText('출처')
  const row = page.locator('.access-table tbody tr').filter({ hasText: `서하린 ${tag}` })
  await expect(row.locator('td').nth(1)).toHaveText('보안 접속 서비스')
  await expect(row.locator('td').nth(1).locator('.tag')).toHaveCount(0)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'list-1280')
  await page.goto(`/ko/people/${person.id}`)
  await expect(page.locator('.access-section thead')).not.toContainText('출처')

  // ⑥ 관리자 설정 › 외부 연동 셋째 줄
  await page.goto('/ko/settings/admin/integrations')
  const line = page.locator('#integrations .settings__row', { hasText: '원격 접속 기록' })
  await expect(line).toContainText(/가져오기로 넣음 · 마지막 \d{4}\/\d{2}\/\d{2}/)
  await line.scrollIntoViewIfNeeded()
  await shot(page, 'integrations-1280')

  // ⑦ 390 · 어두운
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/settings/access-location?person=${person.id}`)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'list-390')
  await page.goto('/ko/settings/access-location/import')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'import-390-dark')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

  expect(errors).toEqual([])
})
