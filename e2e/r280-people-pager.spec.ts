import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-280 ② — 임직원 목록 쪽 나눔(03-decisions 13-329, 기준 그림 scale-screens-1222).
 * - 표 아래 자산 목록과 같은 쪽 표시 "n건 중 1–50" · 쪽 크기 선택 · 이전/다음. 한 쪽은 기본 50명
 * - 위 카드 숫자는 쪽과 관계없이 전체 기준 — 2쪽으로 넘겨도 같다
 * 건수 · 순서 · 쪽 크기 값 거르기는 DB 테스트 `modules/directory/tests/people-page.db.test.ts` 가 본다.
 * `SHOT_DIR` 이 있으면 캡처와 HTML 크기 · DOM 요소 수를 남긴다(docs/review/captures/r280/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const tag = uniqueTag(6)
let prisma: PrismaClient

test.beforeAll(async () => {
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  // 쪽이 둘 이상 되도록 60명을 더한다 — 이름은 지어낸 이름, 메일은 example.com
  await prisma.person.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({ email: `r280-${tag}-${i}@example.com`, name: `쪽테스트${tag}${String(i).padStart(2, '0')}` })),
  })
})

test.afterAll(async () => {
  await prisma.person.deleteMany({ where: { email: { startsWith: `r280-${tag}-` } } })
  await prisma.$disconnect()
})

const rows = (page: Page) => page.locator('.people__table tbody tr')
const cards = (page: Page) => page.locator('.people .info-card').first().innerText()

test('임직원 목록은 한 쪽 50명 · 쪽 표시 · 쪽 크기 선택, 위 카드는 전체 기준', async ({ page }) => {
  const errs = watchErrors(page)
  const total = await prisma.person.count()
  const res = await page.goto('/ko/people')
  const html = await res!.text()
  await expect(rows(page)).toHaveCount(50)
  const pager = page.locator('.people__list .pager')
  await expect(pager.locator('.pager__sum')).toHaveText(`${total.toLocaleString('ko-KR')}건 중 1–50`)
  await expect(pager.getByRole('combobox')).toHaveValue('50')
  const first = await cards(page)

  if (process.env.SHOT_DIR) {
    const dom = await page.evaluate(() => document.getElementsByTagName('*').length)
    await writeFile(`${process.env.SHOT_DIR}/r280-measure.txt`, `/ko/people 임직원 ${total}명 · HTML ${(Buffer.byteLength(html) / 1048576).toFixed(2)} MB · DOM 요소 ${dom}\n`, { flag: 'a' })
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 900 })
      expect(await overflowsX(page)).toBe(false)
      await page.locator('.people__list').screenshot({ path: `${process.env.SHOT_DIR}/r280-people-light-${w}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await page.locator('.people__list .pager').screenshot({ path: `${process.env.SHOT_DIR}/r280-pager-dark-1280.png` })
    await page.evaluate(() => { delete document.documentElement.dataset.theme })
  }

  // 다음 쪽 — 카드 숫자는 그대로
  await pager.getByRole('link', { name: '다음' }).click()
  await expect(page).toHaveURL(/[?&]page=2/)
  await expect(pager.locator('.pager__sum')).toHaveText(`${total.toLocaleString('ko-KR')}건 중 51–${Math.min(100, total)}`)
  expect(await cards(page)).toBe(first)

  // 쪽 크기 25 — 주소에 size 가 붙고 1쪽부터
  await pager.getByRole('combobox').selectOption('25')
  await expect(page).toHaveURL(/[?&]size=25/)
  await expect(rows(page)).toHaveCount(25)
  expect(errs).toEqual([])
})
