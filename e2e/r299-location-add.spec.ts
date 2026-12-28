import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-299 — 설치 위치 추가의 같은 이름 판정(03-flows 26 "설치 위치 목록" 목록 줄, 03-decisions 13-355).
 * - 대소문자만 다른 이름을 추가하면 저장되지 않고 붉은 한 줄 "'기존 이름' 와 같은 이름입니다"(저장된 글 그대로)
 * 서버 판정(앞뒤 공백 · 이력 없음)은 DB 테스트 `tests/app/install-location.db.test.ts` 가 본다.
 * 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r299/).
 */
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('관리자 — 대소문자만 다른 이름은 추가되지 않고 겹친 기존 이름을 알린다 (R-299)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(4).toUpperCase()
  const existing = `IDC-${tag}`
  const c = db()
  try {
    await c.installLocation.create({ data: { name: existing, protectedZone: true } })
  } finally {
    await c.$disconnect()
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/locations?new=1')
  const add = page.getByRole('form', { name: '위치 추가' })
  await add.getByLabel('위치 이름').fill(` ${existing.toLowerCase()} `)
  await add.getByRole('button', { name: '저장' }).click()
  await expect(add.getByRole('alert')).toHaveText(`'${existing}' 와 같은 이름입니다`)
  await expect(page).toHaveURL(/\?new=1/)
  await expect(page.locator('tr[data-location]').filter({ hasText: new RegExp(`^${existing}`, 'i') })).toHaveCount(1)
  await shot(page, 'add-light-1280')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  await shot(page, 'add-dark-1280')
  expect(errors.filter((e) => !/409/.test(e))).toEqual([])
})
