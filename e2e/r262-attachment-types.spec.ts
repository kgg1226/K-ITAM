import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 첨부 허용 형식(03-decisions 13-310 · 리뷰 R-262) — 자산 상세 첨부 칸.
 *
 * - 이중 확장자(`계약서 사본.pdf.exe`)와 위장 파일(이름은 pdf, 내용은 실행 파일)을 같은 붉은 한 줄로 거절하고, 목록에 남지 않는다.
 * - 받는 형식은 업로드 버튼 · 거절 줄의 title 과 파일 선택 창 accept 로만 보인다(평소 화면 글 없음).
 * - 진짜 pdf 는 그대로 올라간다.
 */

const DIR = 'docs/review/captures/r262'
const MZ = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00])
const TYPES = 'pdf · 이미지 · 오피스 · csv · zip'

async function newAsset(page: Page, name: string): Promise<string> {
  const made = await page.request.post('/api/lifecycle/assets', {
    data: { name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(made.status()).toBe(201)
  return ((await made.json()) as { id: string }).id
}

async function upload(page: Page, name: string, buffer: Buffer) {
  const panel = page.locator('.attachments')
  await panel.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })
  await panel.locator('button:has-text("업로드")').click()
}

test('r262 이중 확장자 · 위장 파일은 같은 한 줄로 거절하고, pdf 는 받는다', async ({ page }) => {
  mkdirSync(DIR, { recursive: true })
  const errors = watchErrors(page)
  const t = uniqueTag(6)
  const id = await newAsset(page, `E2E 첨부 형식 ${t}`)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/assets/${id}`)
  const panel = page.locator('.attachments')

  // 받는 형식은 title · accept 로만 — 화면 글에는 없다
  await expect(panel.locator('button:has-text("업로드")')).toHaveAttribute('title', TYPES)
  await expect(panel.locator('input[type=file]')).toHaveAttribute('accept', '.pdf,.png,.jpg,.jpeg,.gif,.webp,.heic,.docx,.xlsx,.pptx,.csv,.zip')
  await expect(panel).not.toContainText(TYPES)

  // 이중 확장자 — 끝이 exe
  await upload(page, `계약서 사본 ${t}.pdf.exe`, MZ)
  const line = panel.locator('.field-error')
  await expect(line).toHaveText(`받지 않는 형식입니다 · 계약서 사본 ${t}.pdf.exe`)
  await expect(line).toHaveAttribute('title', TYPES)
  await expect(line).toHaveCount(1)
  await panel.screenshot({ path: `${DIR}/rejected-1280-light.png` })

  // 위장 파일 — 이름은 pdf, 내용은 실행 파일. 같은 문구(사유를 나누지 않음)
  await upload(page, `견적서 ${t}.pdf`, MZ)
  await expect(line).toHaveText(`받지 않는 형식입니다 · 견적서 ${t}.pdf`)
  await expect(panel.locator('.attachments__list a')).toHaveCount(0)

  // 진짜 pdf 는 올라가고 거절 줄은 사라진다
  await upload(page, `견적서 ${t}.pdf`, Buffer.from('%PDF-1.7\n%%EOF\n'))
  await expect(panel.locator('.attachments__list a').filter({ hasText: `견적서 ${t}.pdf` })).toHaveCount(1, { timeout: 15_000 })
  await expect(line).toHaveCount(0)
  await upload(page, `설치 ${t}.exe`, MZ)
  await expect(line).toHaveText(`받지 않는 형식입니다 · 설치 ${t}.exe`)
  await panel.screenshot({ path: `${DIR}/list-rejected-1280-light.png` })
  // 거절 응답(400)의 콘솔 줄은 기대한 것이다
  expect(errors.filter((e) => !/status of 400/.test(e))).toEqual([])
})

for (const [w, theme] of [[390, 'light'], [1280, 'dark']] as const) {
  test(`r262 거절 줄 ${w} ${theme}`, async ({ page }) => {
    mkdirSync(DIR, { recursive: true })
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: w, height: 900 })
    const id = await newAsset(page, `E2E 첨부 형식 화면 ${uniqueTag(6)}`)
    await page.goto(`/ko/assets/${id}`)
    const panel = page.locator('.attachments')
    await upload(page, '계약서 사본.pdf.exe', MZ)
    await expect(panel.locator('.field-error')).toHaveText('받지 않는 형식입니다 · 계약서 사본.pdf.exe')
    expect(await overflowsX(page)).toBe(false)
    await panel.screenshot({ path: `${DIR}/rejected-${w}-${theme}.png` })
  })
}
