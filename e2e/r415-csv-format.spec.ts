import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'
import { encodeCp949 } from '../tests/cp949'

/**
 * 리뷰 R-415 — CSV 가져오기의 파일 형식 인정과 안내 축소(03-decisions 13-445, screens/integrity "제외되는 열의 안내").
 * 엑셀의 "CSV(쉼표로 분리)" 파일(CP949, BOM 없음)을 다섯 종류 모두 받고, 이름이 다른 열은 주황 한 줄로 알린다. 자산은 "변경하지 않는 필드 n" 숫자 태그가
 * 업로드 화면(13)과 미리보기(파일에 있는 열만)에 있다. 이름은 지어낸 것, 메일은 example.com, IP 는 문서용 대역.
 */

const cp949 = (lines: string[]) => Buffer.from(encodeCp949(lines.join('\r\n') + '\r\n'))

async function previewFlow(page: Page, kind: string, lines: string[]) {
  await page.goto(`/ko/import?kind=${kind}`)
  await page.locator(`#${kind}-import-file`).setInputFiles({ name: `${kind}.csv`, mimeType: 'text/csv', buffer: cp949(lines) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  return page.getByRole('region', { name: '미리보기' })
}

test('네 종류(임직원 · 교육 이수 · 구매 정보 · 원격 접속 기록) — CP949 파일을 해석하고 이름이 다른 열을 한 줄로 알린다 (R-415)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  const tag = uniqueTag()

  // 임직원 — 확장 한글 이름("똠"), 외부 인력 열을 다른 이름으로 적은 파일(조사 csv-roundtrip 5절)
  let preview = await previewFlow(page, 'people', [
    '이름,이메일,조직,직책,직무,구분,업체명,종료일,비고',
    `박똠 ${tag},r415-${tag}@example.com,,,,외부,예시파트너스,2027-06-30,메모`,
  ])
  await expect(preview.locator('.import-flow__counts')).toContainText('신규')
  const unknown = preview.locator('.import-guide__unknown')
  await expect(unknown).toHaveText('모르는 열 4개 · 구분 · 업체명 · 종료일 외 1개 — 가져오지 않습니다.')
  // 13px · --amber
  const style = await unknown.evaluate((e) => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--amber)'
    document.body.append(probe)
    const amber = getComputedStyle(probe).color
    probe.remove()
    return { size: getComputedStyle(e).fontSize, color: getComputedStyle(e).color, amber }
  })
  expect(style.size).toBe('13px')
  expect(style.color).toBe(style.amber)

  // 교육 이수 — 모르는 열이 없으면 줄이 없다
  preview = await previewFlow(page, 'training', ['이메일,이수일', `nobody-${tag}@example.com,2026-03-14`])
  await expect(preview.locator('.import-flow__counts')).toHaveText(/미등록\s*1/)
  await expect(preview.locator('.import-guide__unknown')).toHaveCount(0)
  preview = await previewFlow(page, 'training', ['이메일,이수일,교육 과정명', `nobody-${tag}@example.com,2026-03-14,정보보호 기본`])
  await expect(preview.locator('.import-guide__unknown')).toHaveText('모르는 열 1개 · 교육 과정명 — 가져오지 않습니다.')

  // 구매 정보 — 예시 파일의 확인용 "이름" 열은 알리지 않는다
  preview = await previewFlow(page, 'purchase', ['자산번호,이름,구매가,취득일,구매처명', `R415-${tag},똠방 노트북,1000,2026-01-02,예시상사`])
  await expect(preview.locator('.import-flow__counts')).toHaveText(/오류\s*1/)
  await expect(preview.locator('.import-guide__unknown')).toHaveText('모르는 열 1개 · 구매처명 — 가져오지 않습니다.')

  // 원격 접속 기록 — 접속 위치 기록이 켜져 있을 때만 종류가 보인다(r195)
  await page.goto('/ko/import')
  if (await page.getByRole('navigation', { name: '가져올 종류' }).getByRole('link', { name: '원격 접속 기록' }).count()) {
    preview = await previewFlow(page, 'access', ['일시,계정,출발지 IP,접속 지역', `2026-12-01 09:00,nobody-${tag}@example.com,198.51.100.9,서울`])
    await expect(preview.locator('.import-flow__counts')).toHaveText(/미등록\s*1/)
    await expect(preview.locator('.import-guide__unknown')).toHaveText('모르는 열 1개 · 접속 지역 — 가져오지 않습니다.')
  }

  // 해석할 수 없는 파일
  await page.goto('/ko/import?kind=training')
  await page.locator('#training-import-file').setInputFiles({ name: 'broken.csv', mimeType: 'text/csv', buffer: Buffer.from([0x41, 0x2c, 0xb0]) })
  await page.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(page.locator('p.field-error[role=alert]')).toHaveText('CSV 파일을 읽을 수 없습니다. 엑셀에서 CSV 형식으로 다시 저장하십시오.')
  // 거절한 업로드의 400 응답만 콘솔에 남는다
  expect(errors.filter((e) => !/status of 400/.test(e))).toEqual([])
})

test('자산 — 업로드 화면은 "변경하지 않는 필드 13", 미리보기는 파일에 있는 열만 위치별로 묶어 버튼 줄 아래에 (R-415)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/import')
  const upload = page.locator('#asset-import-limit')
  await expect(upload.locator('summary')).toHaveText(['변경하지 않는 필드 13', '운영 상태 값 4'])
  await expect(upload.locator(':scope > li').first()).toHaveText('1MB · 2,000행')

  // 내보낸 자산 목록 모양(CP949) — 구매가가 없고 OS 상세 버전 기록일이 있다
  const tag = uniqueTag()
  const head = '자산번호,이름,분류,시리얼,모델,운영 상태,사고 상태,실사 미확인,사용자,사용자 조직,사용자 직책,관리 책임자,기밀성,무결성,가용성,OS,OS 상세 버전,OS 상세 버전 기록일,무상 수리 만료,내용연수 만료,속성,취득일,시리얼번호'
  await page.setInputFiles('.import__form input[type=file]', {
    name: 'assets.csv', mimeType: 'text/csv', buffer: cp949([head, `,똠방 노트북 ${tag},,R415-${tag},,,,,,,,,,,,,,,,,,,S-${tag}`]),
  })
  await page.click('.import__form button[type=submit]')
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)
  const ignored = page.locator('#import-ignored')
  await expect(ignored.locator('summary')).toHaveText('변경하지 않는 필드 12')
  await ignored.locator('summary').click()
  const groups = ignored.locator('.import-guide__group')
  await expect(groups).toHaveCount(7)
  await expect(groups.first()).toHaveText(/사고 상태 · 관리 책임자\s*자산 상세에서 변경/)
  await expect(groups.nth(1)).toHaveText(/^취득일\s*구매 정보 가져오기에서 변경$/)
  await expect(groups.nth(3)).toHaveText(/OS 상세 버전 기록일\s*상세 버전을 변경하면 자동 기록/)
  await expect(page.locator('.import-guide__unknown')).toHaveText('모르는 열 1개 · 시리얼번호 — 가져오지 않습니다.')
  // 버튼 줄 아래 · 표 위 왼쪽
  const bar = await page.locator('.import__apply').boundingBox()
  const box = await ignored.boundingBox()
  const table = await page.locator('.import__table').boundingBox()
  expect(box!.y).toBeGreaterThan(bar!.y)
  expect(box!.y).toBeLessThan(table!.y)
  expect(Math.abs(box!.x - table!.x)).toBeLessThan(2)
  await expect(page.locator('.import__table tbody')).toContainText(`똠방 노트북 ${tag}`)
  // 안내 띠(8줄)는 없다
  await expect(page.locator('.import .band--info')).toHaveCount(0)

  // 390px — 위치는 이름 아래 줄, 가로로 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 900 })
  const first = groups.first()
  const name = await first.locator('span').first().boundingBox()
  const where = await first.locator('.import-guide__where').boundingBox()
  expect(where!.y).toBeGreaterThan(name!.y + name!.height - 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
