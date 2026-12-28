import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-279 — 즉시 내보내기 "위험 평가 자료"(03-flows 15, 03-decisions 13-327, 기준 그림 risk-export-1222).
 * - 기능 "위험 평가 자료"(보안과 심사)가 켜졌을 때만 자산 목록 바로 아래 줄 · 보조 글 "자산별 · 판단 칸 4개 비움" · 칸 목록 title
 * - 골라서 만들면 묶음에 `위험 평가 자료.csv` — 머리 열여섯(판단 칸 넷이 끝), 판단 칸은 빈 칸
 * 값 · 권한(사고 칸 빼기) · 기록은 DB 테스트 `modules/evidence/tests/risk-export.db.test.ts` 가 본다. 기능은 저장 api 로 켜고 끝에서 끈다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r279/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

async function feature(page: Page, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id: 'risk-export', on, reason: '테스트 — 위험 평가 자료' } })
  expect(r.status()).toBe(200)
}

async function theme(page: Page, t: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  if (t === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

/** zip 의 파일 하나를 글자로(무압축 묶음 — exports-r45.spec.ts 와 같은 방법) */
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

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, false)
  await page.close()
})

test('기능이 꺼지면 줄이 없고, 켜면 자산 목록 바로 아래 — 만든 묶음에 위험 평가 자료.csv (R-279)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const form = page.locator('.exports__new')
  // 자산 둘 — 지어낸 이름. 하나는 최근 신고 한 건(사고 칸 1)
  const tag = uniqueTag(5)
  const c = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const sv = await c.asset.create({ data: { assetNo: `RK-SV-${tag}`, name: `E2E 파일 서버 ${tag}`, ciaC: 3, ciaI: 3, ciaA: 3 } })
    await c.asset.create({ data: { assetNo: `RK-NB-${tag}`, name: `E2E 업무용 노트북 ${tag}`, ciaC: 2, ciaI: 2, ciaA: 2 } })
    await c.assetEvent.create({ data: { assetId: sv.id, type: 'LOST_REPORT' } })
  } finally {
    await c.$disconnect()
  }

  await feature(page, false)
  await page.goto('/ko/exports')
  await expect(form.getByRole('checkbox', { name: '자산 목록', exact: true })).toBeVisible()
  await expect(form.getByRole('checkbox', { name: '위험 평가 자료', exact: true })).toHaveCount(0)

  await feature(page, true)
  await page.goto('/ko/exports')
  const labels = await form.locator('.exports__target label').allInnerTexts()
  expect(labels.slice(0, 2).map((s) => s.trim())).toEqual([expect.stringMatching(/^자산 목록/), '위험 평가 자료'])
  const row = form.locator('.exports__target').filter({ has: page.getByRole('checkbox', { name: '위험 평가 자료', exact: true }) })
  await expect(row.locator('.exports__target-note')).toHaveText('자산별 · 판단 칸 4개 비움')
  await expect(row.locator('.exports__target-note')).toHaveAttribute('title', /^자산번호 · 이름 · 분류 .* · 위협 · 취약성 · 위험도 · 보호대책$/)
  await expect(form.getByRole('checkbox', { name: '위험 평가 자료', exact: true })).not.toBeChecked()

  for (const [t, w] of [['light', 1280], ['dark', 1280], ['light', 390]] as const) {
    await page.goto('/ko/exports')
    await theme(page, t, w)
    expect(await overflowsX(page)).toBe(false)
    if (process.env.SHOT_DIR) await form.locator('.exports__targets').screenshot({ path: `${process.env.SHOT_DIR}/r279-targets-${t}-${w}.png` })
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/exports')

  await form.getByRole('checkbox', { name: '자산 목록', exact: true }).uncheck()
  await form.getByRole('checkbox', { name: '계정 목록', exact: true }).uncheck()
  await form.getByRole('checkbox', { name: '위험 평가 자료', exact: true }).check()
  await form.getByRole('button', { name: '파일 생성' }).click()
  const result = page.locator('.exports__result')
  await expect(result).toContainText('생성 완료', { timeout: 30_000 })
  await expect(result.locator('tbody tr').filter({ hasText: '위험 평가 자료.csv' })).toHaveCount(1)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r279-result-light-1280.png`, fullPage: true })

  const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: '다운로드' }).click()])
  const zip = await readFile((await download.path())!)
  const lines = zipText(zip, '위험 평가 자료.csv').replace(/^\uFEFF/, '').split('\r\n').filter(Boolean)
  expect(lines[0]).toBe('"자산번호","이름","분류","상태","사용 조직","관리 책임자","C·I·A","보안 등급","보안 지원 종료","PC 보안","클라우드 대조","사고(1년)","위협","취약성","위험도","보호대책"')
  const sv = lines.find((l) => l.startsWith(`"RK-SV-${tag}"`))!
  // 값이 없는 칸은 빈칸(13-361 ③) — 테스트 서버는 연동이 꺼져 있어 PC 보안 · 클라우드 대조가 비고 목록.txt 에 한 줄(④)
  expect(sv).toContain('"3·3·3","1등급",,,,1,,,,')
  // 판단 칸 넷은 빈 칸 — 줄 끝이 빈 값 넷
  for (const l of lines.slice(1)) expect(l.endsWith(',,,,')).toBe(true)
  expect(zipText(zip, '목록.txt')).toContain('위험 평가 자료')
  expect(zipText(zip, '목록.txt')).toContain('    PC 보안 상태 · 클라우드 대조: 연동 꺼짐')
  expect(errors).toEqual([])
})
