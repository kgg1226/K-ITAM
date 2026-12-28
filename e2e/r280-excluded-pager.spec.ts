import { expect, test } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-280 ③ — 재무 개요 하드웨어 "계산 제외 n대" 펼침 목록 쪽 나눔(03-decisions 13-363).
 * - 처음에는 숫자만(목록 줄 없음). 누르면 주소에 `excluded=1` · 한 쪽 50건 · 아래 쪽 표시 "n건 중 1–50"
 * - 다음 쪽은 `page=2`, 뒤로 가기로 돌아오면 같은 쪽이 펼쳐진 채
 * 순서(빠진 항목이 적은 순)와 쪽 셈은 단위 테스트 `modules/cost/tests/excluded-page.test.ts` 가 본다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r280/).
 */
test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const tag = uniqueTag(6)
let prisma: PrismaClient
const classIds: string[] = []

test.beforeAll(async () => {
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  const top = await prisma.classification.create({ data: { level: 1, name: `쪽테스트${tag}`, code: `T${tag}` } })
  const leaf = await prisma.classification.create({ data: { level: 2, parentId: top.id, name: '노트북', code: `T${tag}N`, usefulLifeYears: 4 } })
  classIds.push(leaf.id, top.id)
  // 구매 정보가 없는 자산 60대 — 모두 계산 제외
  await prisma.asset.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({ assetNo: `R280-${tag}-${String(i).padStart(2, '0')}`, name: `제외 테스트 ${String(i).padStart(2, '0')}`, classId: leaf.id })),
  })
})

test.afterAll(async () => {
  await prisma.asset.deleteMany({ where: { assetNo: { startsWith: `R280-${tag}-` } } })
  for (const id of classIds) await prisma.classification.delete({ where: { id } })
  await prisma.$disconnect()
})

test('계산 제외 목록은 누를 때 펼치고 50건씩 쪽을 나눈다', async ({ page }) => {
  const errs = watchErrors(page)
  await page.goto(`/ko/finance/hardware?category=${classIds[1]}`)
  const list = page.locator('.fin-page__excluded-list li')
  await expect(list).toHaveCount(0)
  const btn = page.locator('.fin-page__excluded-btn')
  await expect(btn).toHaveAttribute('aria-expanded', 'false')

  await btn.click()
  await expect(page).toHaveURL(/[?&]excluded=1/)
  await expect(list).toHaveCount(50)
  await expect(btn).toHaveAttribute('aria-expanded', 'true')
  const pager = page.locator('#fin-excluded-list .pager')
  await expect(pager.locator('.pager__sum')).toHaveText('60건 중 1–50')
  if (process.env.SHOT_DIR) {
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 900 })
      expect(await overflowsX(page)).toBe(false)
      await pager.screenshot({ path: `${process.env.SHOT_DIR}/r280-excluded-pager-light-${w}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 900 })
  }

  await pager.getByRole('link', { name: '다음' }).click()
  await expect(page).toHaveURL(/[?&]page=2/)
  await expect(list).toHaveCount(10)
  await expect(pager.locator('.pager__sum')).toHaveText('60건 중 51–60')

  // 자산 상세로 갔다가 뒤로 — 같은 쪽이 펼쳐진 채
  await list.first().getByRole('link').click()
  await expect(page).toHaveURL(/\/assets\//)
  await page.goBack()
  await expect(list).toHaveCount(10)
  if (process.env.SHOT_DIR) {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await page.locator('.fin-page__excluded').screenshot({ path: `${process.env.SHOT_DIR}/r280-excluded-dark-1280.png` })
  }

  // 다시 누르면 접힌다
  await btn.click()
  await expect(list).toHaveCount(0)
  expect(errs).toEqual([])
})
