// 리뷰 R-301 — 원장에 없는 업무 도구(03-flows 47 · 03-decisions 13-359 · screens 소프트웨어 현황 "등록되지 않은 앱" · "소프트웨어로 등록").
// - 꺼짐: 소프트웨어 목록 위에 구획이 없다
// - 켜짐: 접힌 "등록되지 않은 앱 n" · 정기 점검 재검토 줄 링크(`?apps=open`)로 오면 펼친 채 · 사용자 "전체" · 공급자 회색 태그
// - [소프트웨어로 등록] 창: 비슷한 이름이 맨 위(" — 이름이 비슷함") · [연결] 하면 줄이 사라짐 · "새로 등록" 이면 같은 창 안에 등록 폼(이름 미리 채움)
// - [대상 아님]은 확인 창 없이 숨김. 판정 안 한 줄이 0 이면 구획 없음 → 화면 머리 ⋯ "대상 아님 n개 보기" → 대상 아님 줄만 펼친 구획 → [복원](13-359 ⑦)
// Microsoft 는 부르지 않는다 — 앱 줄은 이 테스트가 DB 에 직접 넣는다. 이름은 지어낸 값.
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag, watchErrors } from './helpers'

test.describe.configure({ mode: 'serial' })
test.use({ deviceScaleFactor: 2 })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
async function both(page: Page, name: string) {
  await shot(page, `${name}-light`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await shot(page, `${name}-dark`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
}
async function feature(page: Page, id: string, on: boolean) {
  const r = await page.request.put('/api/settings/features', { data: { id, on, reason: '테스트 — 원장에 없는 업무 도구' } })
  return r.status()
}

let tag = ''
const key = (n: number) => `a2e30100-0000-4000-8000-${String(n).padStart(12, '0')}`
const made = { software: [] as string[] }

test.beforeAll(async () => {
  tag = uniqueTag(5)
  const c = db()
  try {
    const now = new Date()
    const day = (d: number) => new Date(now.getTime() - d * 86_400_000)
    made.software.push((await c.software.create({ data: { name: `Sketchline ${tag} Pro`, type: 'SAAS' } })).id)
    await c.unlistedApp.deleteMany({ where: { appKey: { startsWith: 'a2e30100' } } })
    await c.unlistedApp.createMany({
      data: [
        { provider: 'MICROSOFT', appKey: key(1), name: `Sketchline ${tag}`, userCount: 12, allUsers: false, firstSeenAt: day(3), lastSeenAt: now },
        { provider: 'MICROSOFT', appKey: key(2), name: `Talkbase ${tag}`, userCount: 0, allUsers: true, firstSeenAt: day(10), lastSeenAt: now },
        { provider: 'MICROSOFT', appKey: key(3), name: `Pixelwave Notes ${tag}`, userCount: 4, allUsers: false, firstSeenAt: day(1), lastSeenAt: now },
      ],
    })
  } finally {
    await c.$disconnect()
  }
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, 'unlisted-apps', false)
  await feature(page, 'seat-sync', false)
  await page.close()
  const c = db()
  try {
    const linked = await c.unlistedApp.findMany({ where: { appKey: { startsWith: 'a2e30100' } }, select: { softwareId: true } })
    await c.unlistedApp.deleteMany({ where: { appKey: { startsWith: 'a2e30100' } } })
    const ids = [...made.software, ...linked.map((r) => r.softwareId).filter((x): x is string => !!x)]
    await c.changeLog.deleteMany({ where: { entityId: { in: ids } } })
    await c.licensePlan.deleteMany({ where: { softwareId: { in: ids } } })
    await c.software.deleteMany({ where: { id: { in: ids } } })
  } finally {
    await c.$disconnect()
  }
})

test('꺼짐 — 소프트웨어 목록에 구획이 없다', async ({ page }) => {
  await feature(page, 'unlisted-apps', false)
  await page.goto('/ko/software')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.locator('details.unlisted')).toHaveCount(0)
})

test('켜짐 — 접힌 구획 · 재검토 줄 링크로 펼침 · 등록 창 · 대상 아님 · 복원', async ({ page }) => {
  const errors = watchErrors(page)
  expect(await feature(page, 'seat-sync', true)).toBe(200)
  expect(await feature(page, 'unlisted-apps', true)).toBe(200)
  await page.setViewportSize({ width: 1280, height: 900 })

  await page.goto('/ko/software')
  const box = page.locator('details.unlisted')
  await expect(box).not.toHaveAttribute('open', '')
  await expect(box.locator('summary')).toHaveText(/^등록되지 않은 앱 \d+$/)
  await both(page, 'r301-collapsed')

  // 정기 점검 재검토 줄 — 판정 안 한 줄이 있으면 "등록되지 않은 앱 n" 링크(완료 전 줄에만 보인다)
  await page.goto('/ko/settings/checks')
  const link = page.locator('.checks__row[data-task="SOFTWARE_REVIEW"] .checks__note-link')
  if (await link.count()) {
    await expect(link).toHaveText(/^등록되지 않은 앱 \d+$/)
    await expect(link).toHaveAttribute('href', '/ko/software?apps=open')
    await page.locator('.checks__row[data-task="SOFTWARE_REVIEW"]').scrollIntoViewIfNeeded()
    await both(page, 'r301-checks-note')
  }

  await page.goto('/ko/software?apps=open')
  await expect(box).toHaveAttribute('open', '')
  const row = (n: number) => box.locator(`tr[data-app="${key(n)}"]`)
  await expect(row(1)).toContainText(`Sketchline ${tag}`)
  await expect(row(1).locator('td').nth(0)).toHaveText('12')
  await expect(row(2).locator('td').nth(0)).toHaveText('전체')
  await expect(row(1).locator('.tag.tag--quiet')).toHaveText('Microsoft')
  await box.scrollIntoViewIfNeeded()
  await both(page, 'r301-open')

  // [소프트웨어로 등록] — 비슷한 이름이 맨 위 · 자동으로 고르지만 잇지는 않는다
  await row(1).getByRole('button', { name: '소프트웨어로 등록' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('heading')).toContainText(`Sketchline ${tag}`)
  const pick = dlg.getByLabel('등록된 소프트웨어')
  await expect(pick).toBeFocused()
  await expect(pick.locator('option').nth(1)).toHaveText(`Sketchline ${tag} Pro — 이름이 비슷함`)
  await expect(pick.locator('option').last()).toHaveText('새로 등록')
  await both(page, 'r301-dialog')

  // "새로 등록" — 같은 창 안에 등록 폼, 이름 미리 채움
  await pick.selectOption('__new')
  await expect(dlg.locator('#sw-name')).toHaveValue(`Sketchline ${tag}`)
  await both(page, 'r301-dialog-new')
  await pick.selectOption({ index: 1 })
  await dlg.getByRole('button', { name: '연결' }).click()
  await expect(dlg).toBeHidden()
  await expect(row(1)).toHaveCount(0)

  // [대상 아님] — 확인 창 없이 숨김. 구획 아래 "대상 아님 n" 링크는 없다(13-359 ⑦)
  await row(3).getByRole('button', { name: '대상 아님' }).click()
  await expect(row(3)).toHaveCount(0)
  await expect(box.getByText(/^대상 아님 \d+$/)).toHaveCount(0)
  // 남은 판정 안 한 줄도 대상 아님 → 판정 안 한 줄 0 · 구획 없음
  await row(2).getByRole('button', { name: '대상 아님' }).click()
  await expect(row(2)).toHaveCount(0)
  await page.reload()
  await expect(page.locator(`tr[data-app="${key(2)}"]`)).toHaveCount(0)
  // 화면 머리 ⋯ "대상 아님 n개 보기" → 대상 아님 줄만 펼친 구획 · [복원]
  await page.locator('.page-head .more__btn').click()
  const menuItem = page.getByRole('link', { name: /^대상 아님 \d+개 보기$/ })
  await expect(menuItem).toBeVisible()
  await both(page, 'r301-hidden-menu')
  await menuItem.click()
  await expect(page).toHaveURL(/apps=hidden/)
  const hiddenBox = page.locator('details.unlisted--hidden')
  await expect(hiddenBox).toHaveAttribute('open', '')
  await expect(hiddenBox.locator('summary')).toHaveText(/^대상 아님 \d+$/)
  const ex = hiddenBox.locator(`tr[data-app="${key(3)}"]`)
  await expect(ex).toBeVisible()
  await expect(ex.getByRole('button', { name: '소프트웨어로 등록' })).toHaveCount(0)
  await hiddenBox.scrollIntoViewIfNeeded()
  await both(page, 'r301-hidden')
  await ex.getByRole('button', { name: '복원' }).click()
  await expect(ex).toHaveCount(0)
  // 새로 고침해도 펼친 상태 유지(주소 값) · [닫기] 하면 판정 안 한 줄로
  await page.reload()
  await expect(page.locator('details.unlisted--hidden')).toHaveAttribute('open', '')
  await page.locator('details.unlisted--hidden').getByRole('link', { name: '닫기' }).click()
  await expect(page).not.toHaveURL(/apps=hidden/)
  await page.goto('/ko/software?apps=open')
  await expect(page.locator(`details.unlisted tr[data-app="${key(3)}"]`)).toBeVisible()

  // 390px 에서 표는 가로 스크롤 영역 안에서만 넘친다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/software?apps=open')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '390px 가로 넘침').toBe(true)
  await shot(page, 'r301-open-390-light')
  expect(errors).toEqual([])
})
