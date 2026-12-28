import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-195 — 접속 위치 기록(screens "접속 위치", 03-flows 30, 03-decisions 13-257, 기준 그림 external-access-1217).
 * 공지 첨부 없이 켜지지 않음 → 공지 세 칸으로 켬 → 근무지 "재택 · 서울" → 임직원에 근무지 → 원격 접속 기록 CSV(출처 VPN, 서울 한 줄 · 일본 한 줄)
 * 가져오기 → 임직원 · 자산 상세 구획에 미확인 → 오늘 할 일 "해외 접속" → 확인 → 오늘 할 일에서 빠짐.
 * 서버는 `ACCESS_GEO_CSV=e2e/fixtures/geo-doc.csv`(문서용 대역 198.51.100.0/24 = KR · 203.0.113.0/24 = JP 두 줄)로 띄운다 — 실제 IP 위치 DB 를
 * 싣지 않는다. 켜기는 설치마다 한 번이라 **빈 테스트 DB 에서만 돈다**(`E2E_EMPTY_DB=1`). 이름은 지어낸 것, 메일은 example.com.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage })
}

/** 한국 시각 n일 전의 "YYYY-MM-DD HH:mm" — 줄마다 분을 달리해 다시 돌려도 겹치지 않게 */
function kstAgo(days: number, minute: number): string {
  const d = new Date(Date.now() + 9 * 3600_000 - days * 86400_000)
  const day = d.toISOString().slice(0, 10)
  return `${day} ${String(9 + (minute % 9)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

// 내용 없는 한 쪽짜리 PDF — 공지문 자리(실제 공지가 아니다)
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')

test('접속 위치 기록 — 공지 첨부로 켜고, 가져온 해외 접속을 확인한다 (R-195)', async ({ page }) => {
  test.skip(process.env.E2E_EMPTY_DB !== '1', '빈 테스트 DB 에서만 — E2E_EMPTY_DB=1')
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag()
  await page.setViewportSize({ width: 1280, height: 900 })

  // ① 꺼진 상태 — 공지 없이 "켜기" 는 세 칸 모두 "필요합니다". 앞선 실행이 켜 두었으면 사유를 적어 끄고 시작한다
  await page.goto('/ko/admin/access-location')
  const state = page.locator('.access-setting__state')
  const fresh = !(await state.textContent())?.startsWith('켜짐')
  if (!fresh) {
    expect((await page.request.delete('/api/ip-guard/access-location/setting', { data: { reason: '테스트 다시 돌림' } })).status()).toBeLessThan(300)
    await page.reload()
  }
  await expect(state).toHaveText('꺼짐')
  await shot(page, 'r195-setting-off')
  const prefilled = (await page.getByLabel('공지일').inputValue()) !== ''
  await page.getByRole('button', { name: '켜기' }).click()
  // 다시 켤 때는 공지일 · 방법이 앞의 값으로 차 있고, 공지문은 새로 올려야 한다
  await expect(page.locator('.access-setting__form .field-error')).toHaveCount(prefilled ? 1 : 3)
  await expect(state).toHaveText('꺼짐')

  // ② 공지문 · 공지일 · 공지 방법을 채워 켠다
  await page.getByLabel('공지문 파일').setInputFiles({ name: '접속 위치 기록 안내.pdf', mimeType: 'application/pdf', buffer: PDF })
  await page.getByLabel('공지일').fill(kstAgo(3, 0).slice(0, 10))
  await page.getByLabel('공지 방법').selectOption('NOTICE')
  await page.getByRole('button', { name: '켜기' }).click()
  await expect(state).toContainText('켜짐')
  await expect(state).toContainText('사내 공지')
  await expect(page.getByRole('link', { name: '공지문 보기' })).toBeVisible()

  // ③ 근무지 "재택 · 서울"(대한민국 · Seoul)
  const placeName = `재택 · 서울 ${tag.slice(-3)}`
  await page.getByRole('button', { name: '추가' }).click()
  await page.getByLabel('이름', { exact: true }).fill(placeName)
  await page.getByLabel('국가', { exact: true }).selectOption('KR')
  await page.getByLabel('도시', { exact: true }).fill('Seoul')
  await page.getByRole('button', { name: '저장' }).click()
  const place = page.locator('.access-setting__place').filter({ hasText: placeName })
  await expect(place).toContainText('대한민국 · Seoul')
  await shot(page, 'r195-setting-on')

  // ④ 임직원 · 자산 — 지어낸 이름
  const email = `r195-${tag}@example.com`
  const made = await page.request.post('/api/directory/people', { data: { name: `한지우 ${tag}`, email, orgId: null, jobRoleId: null } })
  expect(made.ok()).toBe(true)
  const person = (await made.json()) as { id: string }
  const device = `노트북 ${tag}`
  const code = await unusedClassCode(page, 'N')
  const cls = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `노트북 ${tag}`, code } })
  expect(cls.ok(), await cls.text()).toBe(true)
  const classId = ((await cls.json()) as { id: string }).id
  const asset = await page.request.post('/api/lifecycle/assets', {
    data: { name: device, classId, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(asset.ok(), await asset.text()).toBe(true)
  const assetId = ((await asset.json()) as { id: string }).id

  // 근무지 없는 사람은 머리에 "근무지 없음" 꼬리표 → 정보 수정에서 고른다
  await page.goto(`/ko/people/${person.id}`)
  await expect(page.locator('.person__place')).toHaveText('근무지 없음')
  await page.goto(`/ko/people/${person.id}?edit=1`)
  await page.getByLabel('근무지').selectOption({ label: placeName })
  await page.locator('.person-action__form button[type=submit]').click()
  await expect(page.locator('.person__place')).toHaveText(`근무지 ${placeName}`)

  // ⑤ 가져오기 — 서울 한 줄 · 일본 한 줄 · 등록 안 된 계정 한 줄
  const m = randomInt(0, 600)
  const file = [
    '일시,계정(이메일),출발지 IP,기기 이름 또는 자산번호',
    `${kstAgo(2, m)},${email},198.51.100.${randomInt(1, 250)},${device}`,
    `${kstAgo(1, m + 1)},${email},203.0.113.${randomInt(1, 250)},${device}`,
    `${kstAgo(1, m + 2)},nobody-${tag}@example.com,198.51.100.9,`,
  ].join('\n')
  await page.goto('/ko/settings/access-location/import')
  await page.locator('#access-import-file').setInputFiles({ name: 'vpn.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
  // 출처(리뷰 R-235) — 처음 가져올 때는 비어 있어 골라야 한다
  await page.locator('select[name="source"]').selectOption('VPN')
  await page.getByRole('button', { name: '미리보기' }).click()
  const counts = page.locator('.access-import__counts')
  await expect(counts).toHaveText(/국내\s*1\s*해외\s*1\s*미등록\s*1\s*오류\s*0/)
  await expect(page.getByText('IP 위치 DB 가 없어')).toHaveCount(0)
  await expect(counts.locator('.is-warn')).toHaveText(/해외/)
  await shot(page, 'r195-import-preview')
  await page.getByRole('button', { name: '2건 적용' }).click()
  await expect(page.getByRole('status').filter({ hasText: '2건을 넣었습니다. 미확인 1건' })).toBeVisible()

  // ⑥ 임직원 상세 · 자산 상세 구획 — 최근 줄, 일본은 "미확인"
  await page.goto(`/ko/people/${person.id}`)
  const sec = page.locator('.access-section')
  await expect(sec.locator('tbody tr')).toHaveCount(2)
  await expect(sec.locator('tbody tr').first()).toContainText('일본 · Tokyo')
  await expect(sec.locator('tbody tr').first().locator('.tag--late')).toHaveText('미확인')
  await expect(sec.locator('.access-credit a')).toHaveAttribute('href', 'https://db-ip.com')
  await shot(page, 'r195-person-section')
  await page.goto(`/ko/assets/${assetId}`)
  await expect(page.locator('.access-section tbody tr')).toHaveCount(2)
  await expect(page.locator('.access-section .access-credit a')).toHaveAttribute('href', 'https://db-ip.com')
  await shot(page, 'r195-asset-section')

  // ⑦ 오늘 할 일 "해외 접속" → 기록 탭(미확인 필터)
  // 앞선 실행이 남긴 미확인이 있을 수 있어 수를 읽어 둔다 — 확인하면 하나 줄거나(0 이면) 카드가 사라진다
  const unconfirmed = async () => {
    await page.goto('/ko')
    const card = page.locator('a').filter({ hasText: '해외 접속' })
    return (await card.count()) === 0 ? 0 : Number(/(\d+)/.exec((await card.textContent()) ?? '')?.[1] ?? NaN)
  }
  const before = await unconfirmed()
  expect(before).toBeGreaterThanOrEqual(1)
  const today = page.locator('a').filter({ hasText: '해외 접속' })
  await today.click()
  await expect(page).toHaveURL(/\/ko\/settings\/access-location\?filter=unconfirmed$/)
  const row = page.locator('.access-table tbody tr').filter({ hasText: `한지우 ${tag}` })
  await expect(row).toHaveCount(1)
  await expect(page.locator('.access-credit a')).toHaveText('IP Geolocation by DB-IP')
  // 가져오기는 머리 ⋯ 안(screens "접속 위치" — 다른 가져오기와 같은 꼴). 보이는 버튼으로 두지 않는다
  await expect(page.locator('.page-head').getByRole('link', { name: '원격 접속 기록 가져오기' })).toBeHidden()
  await page.locator('.more__btn').first().click()
  await expect(page.getByRole('menuitem', { name: '원격 접속 기록 가져오기' }).or(page.getByRole('link', { name: '원격 접속 기록 가져오기' }))).toBeVisible()
  await page.keyboard.press('Escape')

  // ⑧ 확인 — 업무 승인됨
  await row.getByRole('button', { name: '확인' }).click()
  const dlg = page.getByRole('dialog', { name: '접속 위치 확인' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('radio', { name: '업무 승인됨' })).toBeChecked()
  await dlg.getByRole('textbox').fill('출장 신고 확인')
  await shot(page, 'r195-review-dialog', false)
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
  await page.goto(`/ko/people/${person.id}`)
  await expect(page.locator('.access-section tbody tr').first()).toContainText('업무 승인됨')
  expect(await unconfirmed()).toBe(before - 1)

  // ⑨ 390px — 기록 탭은 표만 가로로 밀리고 화면은 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/settings/access-location?person=${person.id}`)
  await expect(page.locator('.access-table tbody tr')).toHaveCount(2)
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r195-list-390')
  await page.goto('/ko/admin/access-location')
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r195-setting-390')

  expect(errors).toEqual([])
})
