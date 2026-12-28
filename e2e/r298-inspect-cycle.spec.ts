import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-298 — 보호설비 점검 주기 필수(03-flows 23 템플릿 표 · 26 "보호설비 점검 줄", 03-decisions 13-354).
 * - 기본 템플릿 "보호설비" 로 만든 분류의 등록 칸: 점검 주기에 필수 표시(*), 비우면 저장되지 않는다(브라우저 필수 검사)
 * 빈 값 채우기 마이그레이션 · 서버의 필수 거절은 DB 테스트 `tests/app/protective-equipment.db.test.ts` 가 본다.
 * 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r298/).
 */
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.locator('.asset-form').screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

test('관리자 — 보호설비 등록에서 점검 주기는 필수, 비우면 저장되지 않는다 (R-298)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
  // 기본 템플릿 "보호설비" 의 칸(03-flows 23 표 — 템플릿과 표는 구조 테스트 attr-templates 가 맞댄다)
  const tpl = { attrs: [
    { key: 'equip_kind', label: '종류', type: 'select', required: false, options: ['UPS', '항온항습', '화재감지', '소화', '누수감지', '비상발전기', '기타'] },
    { key: 'install_location', label: '설치 위치', type: 'text', required: false, options: null },
    { key: 'capacity', label: '용량', type: 'text', required: false, options: null },
    { key: 'inspect_cycle', label: '점검 주기', type: 'select', required: true, options: ['분기', '반기', '연 1회'] },
    { key: 'last_inspected', label: '마지막 점검일', type: 'date', required: false, options: null },
  ] }
  const c = db()
  let classId = ''
  try {
    const cls = await c.classification.create({ data: { level: 1, name: `보호설비 ${tag}`, code: `P${letters()}` } })
    classId = cls.id
    await c.attrDef.createMany({
      data: tpl.attrs.map((a, i) => ({ classId: cls.id, key: a.key, label: a.label, type: a.type, required: a.required, options: a.options ?? undefined, order: i + 1 })),
    })
  } finally {
    await c.$disconnect()
  }

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/assets/new')
  await page.getByLabel('이름', { exact: true }).fill(`전산실 UPS ${tag}`)
  await page.getByLabel('분류', { exact: true }).selectOption(classId)
  const cycle = page.getByLabel(/^점검 주기/)
  await expect(cycle).toHaveAttribute('required', '')
  await expect(page.locator('label', { hasText: /^점검 주기 \*$/ })).toBeVisible()
  await page.getByLabel(/^종류/).selectOption('UPS')
  await page.getByRole('button', { name: '저장' }).click()
  // 저장되지 않고 등록 칸에 남는다 — 점검 주기 칸이 유효하지 않다
  await expect(page).toHaveURL(/\/ko\/assets\/new/)
  expect(await cycle.evaluate((el) => (el as HTMLSelectElement).validity.valueMissing)).toBe(true)
  await shot(page, 'new-light-1280')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  await shot(page, 'new-dark-1280')
  await page.evaluate(() => { delete document.documentElement.dataset.theme })

  // 고르면 저장된다
  await cycle.selectOption('반기')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  expect(errors).toEqual([])
})
