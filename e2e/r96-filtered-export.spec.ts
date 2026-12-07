import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-96(03-decisions 13-183, 03-flows 15 "대상 선택") — 자산 목록에서 거른 결과를 그대로 내보낸다.
 *
 * 거르기가 걸리면 자산 목록 위에 "이 조건으로 내보내기 →" 가 보이고(없으면 안 보임), 누르면 내보내기 화면의 자산 목록 줄이
 * "자산 목록 — 거른 조건(…) n대" 가 된다. 만든 파일에는 그 조건의 자산만 들고, "조건 풀기" 를 누르면 자산 목록 전체로 돌아간다.
 * 자산 이름은 지어낸 것이다(03-decisions 13-150).
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

/** zip 의 파일 하나를 글자로 — 중앙 목록을 거꾸로 읽는다(evidence.spec 과 같은 방법) */
function zipText(z: Buffer, want: string): string {
  const end = z.length - 22
  let p = z.readUInt32LE(end + 16)
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const size = z.readUInt32LE(p + 24)
    const nameLen = z.readUInt16LE(p + 28)
    const local = z.readUInt32LE(p + 42)
    const name = z.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    if (name === want) {
      const at = local + 30 + z.readUInt16LE(local + 26)
      return z.subarray(at, at + size).toString('utf8')
    }
    p += 46 + nameLen
  }
  throw new Error(`${want} 이 묶음에 없다`)
}

test('자산 목록 — 운영 상태로 거르고 "이 조건으로 내보내기" 로 그 자산만 내보낸다 (R-96)', async ({ page }) => {
  const errors = watchErrors(page)
  const t = randomBytes(3).toString('hex')
  const word = `E2E 조건 ${t}`
  for (const n of ['가', '나', '다']) {
    expect((await page.request.post('/api/lifecycle/assets', { data: { name: `${word} ${n}`, classId: null, ...blank } })).status()).toBe(201)
  }

  // ── 거르기가 없으면 단추가 없다 ──
  await page.goto('/ko/assets')
  await expect(page.getByRole('link', { name: '이 조건으로 내보내기 →' })).toHaveCount(0)

  // ── 검색어 + 운영 상태 "재고" ──
  await page.goto(`/ko/assets?q=${encodeURIComponent(word)}`)
  await page.locator('nav.status-filter a.status-btn').filter({ hasText: '재고' }).click()
  await expect(page).toHaveURL(/status=IN_STOCK/)
  await expect(page.locator('.assets__table tbody tr')).toHaveCount(3)
  const go = page.getByRole('link', { name: '이 조건으로 내보내기 →' })
  await expect(go).toBeVisible()
  if (process.env.SHOT_DIR) await page.locator('.assets__result').screenshot({ path: `${process.env.SHOT_DIR}/r96-assets-button.png` })

  // ── 내보내기 화면 — 쪽 번호 · 쪽 크기 없이 거르기만 들고 온다 ──
  await go.click()
  await expect(page).toHaveURL(/\/ko\/exports\?target=assets&/)
  expect(new URL(page.url()).searchParams.get('page')).toBeNull()
  const form = page.locator('.exports__new')
  const line = form.getByRole('checkbox', { name: `자산 목록 — 거른 조건(운영 상태 재고 · AND 검색어 "${word}") 3대` })
  await expect(line).toBeChecked()
  // 변경 이력에서 왔을 때와 같은 꼴 — 다른 대상은 골라 두지 않는다
  await expect(form.getByRole('checkbox', { name: '계정 목록' })).not.toBeChecked()
  await expect(form.getByRole('button', { name: '조건 풀기' })).toBeVisible()
  if (process.env.SHOT_DIR) await page.locator('.exports__targets').screenshot({ path: `${process.env.SHOT_DIR}/r96-exports-line.png` })

  // ── 새로 고쳐도 남는다(조건은 주소에) ──
  await page.reload()
  await expect(line).toBeChecked()

  // ── 만들면 그 셋만 ──
  await form.getByRole('button', { name: '파일 생성' }).click()
  const result = page.locator('.exports__result')
  await expect(result).toContainText('생성 완료', { timeout: 30_000 })
  await expect(result.locator('tbody tr').filter({ hasText: '자산 목록.csv' })).toContainText('3')
  const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: '내려받기' }).click()])
  const zip = await readFile((await download.path())!)
  const csv = zipText(zip, '자산 목록.csv')
  for (const n of ['가', '나', '다']) expect(csv).toContain(`${word} ${n}`)
  expect(csv.trim().split('\n')).toHaveLength(4)
  expect(zipText(zip, '목록.txt')).toContain('자산 목록 — 거른 조건 3대')
  await expect(page.locator('.exports__recent tbody tr').first()).toContainText('자산(거른 조건 3대)')

  // ── 조건 풀기 — 자산 목록 전체로, 주소의 거르기도 지운다 ──
  await page.goto(page.url())
  await form.getByRole('button', { name: '조건 풀기' }).click()
  await expect(page).toHaveURL(/\/ko\/exports$/)
  await expect(form.getByRole('checkbox', { name: '자산 목록', exact: true })).toBeChecked()
  expect(errors).toEqual([])
})
