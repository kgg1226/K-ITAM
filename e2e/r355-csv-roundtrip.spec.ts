import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * **내보낸 자산 목록을 수정하지 않고 다시 가져오면 모든 행이 "그대로"**(리뷰 R-355, 03-decisions 13-402 · 03-flows 14 "내보낸 파일을 다시 가져올 때").
 * 분류(경로로 나감) · 사용자(이름으로 나감) · 폐기한 자산 · `-` 로 시작하는 모델(수식 방지 `'` 가 붙음) · 날짜가 있는 자산을 만들어
 * 그 자산만 내보내고, 같은 파일을 업로드해 신규 · 변경 · 충돌 · 오류가 모두 0 인지 마스킹 적용 · 해제에서 각각 본다.
 * 이름은 지어낸 것이다(03-decisions 13-150). 자료를 만들고 지우지 않는다(이름에 태그).
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

/** zip 의 파일 하나 — 중앙 목록을 거꾸로 읽는다(r96 · evidence.spec 과 같은 방법). 압축하지 않은 묶음이다 */
function zipFile(z: Buffer, want: string): Buffer {
  const end = z.length - 22
  let p = z.readUInt32LE(end + 16)
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const size = z.readUInt32LE(p + 24)
    const nameLen = z.readUInt16LE(p + 28)
    const local = z.readUInt32LE(p + 42)
    const name = z.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    if (name === want) {
      const at = local + 30 + z.readUInt16LE(local + 26)
      return z.subarray(at, at + size)
    }
    p += 46 + nameLen
  }
  throw new Error(`${want} 이 묶음에 없다`)
}

async function post(page: Page, url: string, data: object, status = 201) {
  const res = await page.request.post(url, { data })
  expect(res.status(), `${url} ${await res.text()}`).toBe(status)
  return res.status() === 204 ? null : res.json()
}

test('내보낸 자산 목록을 그대로 다시 가져오면 신규 · 변경 · 충돌 · 오류 0 — 마스킹 적용 · 해제(R-355)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const top = await post(page, '/api/classification/classes', { parentId: null, name: `왕복 장비 ${tag}`, code: await unusedClassCode(page, 'R') })
  const leaf = await post(page, '/api/classification/classes', { parentId: top.id, name: '노트북', code: await unusedClassCode(page, 'R') })
  const person = await post(page, '/api/directory/people', { email: `e2e-rt-${tag}@example.com`, name: `왕복사용자${tag}`, orgId: null, jobRoleId: null })

  const a = await post(page, '/api/lifecycle/assets', { ...blank, name: `왕복 노트북 ${tag}`, classId: leaf.id, serial: `RT-${tag}`, model: '-20 예시 모델', warrantyUntil: '2027-07-02' })
  const b = await post(page, '/api/lifecycle/assets', { ...blank, name: `왕복 폐기 ${tag}`, classId: leaf.id })
  const c = await post(page, '/api/lifecycle/assets', { ...blank, name: `왕복 재고 ${tag}`, classId: null, eolUntil: '2030-01-31' })
  await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'ASSIGN', holderId: person.id }, 204)
  const bNo = ((await (await page.request.get(`/api/lifecycle/assets/${b.id}`)).json()) as { assetNo: string }).assetNo
  await post(page, `/api/lifecycle/assets/${b.id}/action`, { action: 'DISPOSE', confirmAssetNo: bNo, confirmSerial: null, reason: 'e2e 왕복 — 폐기 자산' }, 204)

  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
  for (const mask of [true, false]) {
    const res = await page.request.post('/api/exports/instant', {
      data: { targets: ['assets'], assetIds: [a.id, b.id, c.id], assetQuery: null, period: { from: today, to: today }, changes: null, mask, ...(mask ? {} : { reason: 'AUDIT', memo: null }) },
    })
    expect(res.status(), await res.text().catch(() => '')).toBe(200)
    const csv = zipFile(await res.body(), '자산 목록.csv')
    const text = csv.toString('utf8')
    // 내보낸 파일 그대로 — 분류는 경로, 사용자는 이름(마스킹이면 가린 이름), 모델 앞에 수식 방지 `'`
    expect(text).toContain(`"왕복 장비 ${tag} > 노트북"`)
    expect(text).toContain(`"'-20 예시 모델"`)
    expect(text).toContain(mask ? '"왕*' : `"왕복사용자${tag}"`)
    expect(text.trim().split('\n')).toHaveLength(4)

    await page.goto('/ko/import')
    await page.setInputFiles('main input[type=file]', { name: `r355-${mask ? 'mask' : 'plain'}-${tag}.csv`, mimeType: 'text/csv', buffer: csv })
    await page.locator('main form.import__form button[type=submit]').click()
    await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)
    await expect(page.locator('main p.import__counts')).toHaveText('신규 0 · 변경 0 · 그대로 3 · 충돌 0 · 오류 0')
    await expect(page.locator('main .import__why--error')).toHaveCount(0)
    await expect(page.locator('main .import__changes')).toHaveCount(0)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r355-${mask ? 'mask' : 'plain'}.png`, fullPage: true })
  }
  expect(errors).toEqual([])
})
