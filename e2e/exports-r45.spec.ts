import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 내보내기 — 소프트웨어 · K-ITAM 사용자 · 비용과 "이번 달 · 지난달 · 올해"(03-decisions 13-107 ~ 13-110, 리뷰 R-45)를 **화면으로** 본다.
 * 테스트 계정은 최고 관리자라 K-ITAM 사용자 줄이 열려 있다(잠긴 모습은 DB 테스트가 본다). 빈 DB 를 전제하지 않는다.
 */

/** zip 의 중앙 목록에서 파일 이름을 읽는다(evidence.spec.ts 와 같은 방법) */
function zipNames(z: Buffer): string[] {
  const end = z.length - 22
  expect(z.readUInt32LE(end)).toBe(0x06054b50)
  let p = z.readUInt32LE(end + 16)
  const out: string[] = []
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const nameLen = z.readUInt16LE(p + 28)
    out.push(z.subarray(p + 46, p + 46 + nameLen).toString('utf8'))
    p += 46 + nameLen
  }
  return out
}

/** zip 의 파일 하나를 글자로(무압축 묶음) */
function zipText(z: Buffer, want: string): string {
  const end = z.length - 22
  let p = z.readUInt32LE(end + 16)
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const size = z.readUInt32LE(p + 24)
    const nameLen = z.readUInt16LE(p + 28)
    const local = z.readUInt32LE(p + 42)
    if (z.subarray(p + 46, p + 46 + nameLen).toString('utf8') === want) {
      const at = local + 30 + z.readUInt16LE(local + 26)
      return z.subarray(at, at + size).toString('utf8')
    }
    p += 46 + nameLen
  }
  throw new Error(`${want} 이 묶음에 없다`)
}

/** 한국 날짜 기준 지난달 1일 · 말일(화면 꼴 yyyy/mm/dd) */
function lastMonth(): { from: string; to: string } {
  const k = new Date(Date.now() + 9 * 3600_000)
  const first = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() - 1, 1))
  const last = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 0))
  const f = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '/')
  return { from: f(first), to: f(last) }
}

test('대상 셋이 있고, 기간이 걸리는 대상을 고르면 "이번 달 · 지난달 · 올해" 가 나와 두 날짜 칸을 채운다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await expect(form.getByRole('checkbox', { name: '소프트웨어', exact: true })).toBeEnabled()
  await expect(form.getByRole('checkbox', { name: 'K-ITAM 사용자 · 권한', exact: true })).toBeEnabled()
  await expect(form.getByRole('checkbox', { name: '비용', exact: true })).toBeEnabled()
  await expect(form.locator('.exports__target').filter({ hasText: 'K-ITAM 사용자' })).toContainText(/\d+명/)
  await expect(form.locator('.exports__target').filter({ hasText: /^비용/ })).toContainText('기간 적용')
  // 비용 파일에 달마다 한 칸이 붙는다는 보조 글(R-71, 디자인 합의 — 13px · --tx3, 좁으면 구분자 뒤에서만 줄 바꿈)
  await expect(form.locator('.exports__target').filter({ hasText: /^비용/ }).locator('.exports__target-note')).toHaveText('기간 적용 · 달마다 한 칸')
  if (process.env.SHOT_DIR) await form.locator('.exports__targets').screenshot({ path: `${process.env.SHOT_DIR}/r71-exports-light-1280.png` })

  // 처음은 자산 목록 · 계정 목록 — 기간이 걸리지 않으니 단추가 없다
  const quick = form.getByRole('group', { name: '기간 빠르게 선택' })
  await expect(quick).toHaveCount(0)
  await form.getByRole('checkbox', { name: '비용', exact: true }).check()
  await expect(quick.getByRole('button')).toHaveText(['이번 달', '지난달', '올해'])
  // 기본 기간은 이번 달 — "이번 달" 이 눌린 모습
  await expect(quick.getByRole('button', { name: '이번 달' })).toHaveAttribute('aria-pressed', 'true')
  await quick.getByRole('button', { name: '지난달' }).click()
  const want = lastMonth()
  await expect(form.getByRole('textbox', { name: '시작일' })).toHaveValue(want.from)
  await expect(form.getByRole('textbox', { name: '종료일' })).toHaveValue(want.to)
  await expect(quick.getByRole('button', { name: '지난달' })).toHaveAttribute('aria-pressed', 'true')
  await expect(quick.getByRole('button', { name: '이번 달' })).toHaveAttribute('aria-pressed', 'false')
  // 비용을 빼면 단추도 사라진다
  await form.getByRole('checkbox', { name: '비용', exact: true }).uncheck()
  await expect(quick).toHaveCount(0)
  expect(errors).toEqual([])
})

test('소프트웨어 · K-ITAM 사용자 · 비용을 한 묶음으로 — 파일 셋과 칸 머리', async ({ page }) => {
  await page.goto('/ko/exports')
  const form = page.locator('.exports__new')
  await form.getByRole('checkbox', { name: '자산 목록', exact: true }).uncheck()
  await form.getByRole('checkbox', { name: '계정 목록', exact: true }).uncheck()
  for (const n of ['소프트웨어', 'K-ITAM 사용자 · 권한', '비용']) await form.getByRole('checkbox', { name: n, exact: true }).check()
  await form.getByRole('group', { name: '기간 빠르게 선택' }).getByRole('button', { name: '올해' }).click()
  await form.getByRole('button', { name: '파일 생성' }).click()
  const result = page.locator('.exports__result')
  await expect(result).toContainText('생성 완료', { timeout: 30_000 })
  for (const n of ['소프트웨어.csv', 'K-ITAM 사용자.csv', '비용.csv']) await expect(result.locator('tbody tr').filter({ hasText: n })).toHaveCount(1)

  const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: '다운로드' }).click()])
  const zip = await readFile((await download.path())!)
  expect(zipNames(zip)).toEqual(['소프트웨어.csv', 'K-ITAM 사용자.csv', '비용.csv', '목록.txt'])
  const head = (name: string) => zipText(zip, name).replace(/^﻿/, '').split('\r\n')[0]
  expect(head('소프트웨어.csv')).toBe('"소프트웨어","종류","플랜","시트","이용자","갱신일","관리 책임자"')
  // 직책(03-decisions 13-134 · 리뷰 R-54) — 이름 다음
  expect(head('K-ITAM 사용자.csv')).toMatch(/^"로그인 계정","이름","직책","사용자 종류","권한 그룹","상태","마지막 로그인","만든 날","소속","IP 제한 대상","자산",.*,"근거"$/)
  // 플랜 단가 줄의 "좌석 n석 × 월 ₩x" · 덮인 계약의 "단가로 셈" 을 적는 비고 열(03-decisions 13-124, 리뷰 R-38),
  // 칸 이름 맞춤(13-242) · 계약 통화 · 계약 금액(계약 통화) · 기간 안의 달마다 한 칸(13-165)
  expect(head('비용.csv')).toMatch(
    /^"계약","대상","계약 기간","계약 금액\(원화\)","계약 개월 수","월간 비용","기간 합계","일회성","비고","계약 통화","계약 금액\(계약 통화\)"(,"\d{4}\/\d{2}")+$/,
  )
  // 가림이 기본 — 원장 사용자의 로그인 계정은 앞 3글자만
  expect(zipText(zip, 'K-ITAM 사용자.csv')).not.toContain('admin@asset-ledger.local')
  expect(zipText(zip, '목록.txt')).toContain('비용에 적용')
})

test('390px — 대상 여덟과 기간 단추가 옆으로 밀리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/exports')
  await page.locator('.exports__new').getByRole('checkbox', { name: '비용', exact: true }).check()
  await expect(page.getByRole('group', { name: '기간 빠르게 선택' })).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  // 보조 글은 말줄임 없이, 줄이 바뀌면 구분자 뒤에서만(R-71)
  const note = page.locator('.exports__target').filter({ hasText: /^비용/ }).locator('.exports__target-part')
  await expect(note).toHaveText(['기간 적용', ' · 달마다 한 칸'])
  if (process.env.SHOT_DIR) await page.locator('.exports__new').screenshot({ path: `${process.env.SHOT_DIR}/r71-exports-light-390.png` })
})

// 리뷰 83(PR #184) — 기간 날짜 칸이 "2026/12/" 에서 잘렸다. 넓은 화면 · 390px 둘 다 날짜 글자를 다 보인다
for (const width of [1440, 390]) {
  test(`${width}px — 기간 날짜 칸의 글자가 잘리지 않는다(yyyy/mm/dd 전부)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/exports')
    const form = page.locator('.exports__new')
    for (const name of ['시작일', '종료일']) {
      const box = form.getByRole('textbox', { name })
      await expect(box).toHaveValue(/^\d{4}\/\d{2}\/\d{2}$/)
      const fits = await box.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)
      expect(fits, `${name} 칸의 글자가 잘린다`).toBe(true)
    }
  })
}
