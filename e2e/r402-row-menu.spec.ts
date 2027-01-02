import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { uniqueTag } from './helpers'

/**
 * 리뷰 R-402(13-357 ⑧ · rulebook 04-ui "펼침 · 팝업") — 임직원 "확인 필요" 보기의 줄 끝 ⋯ 메뉴가 표의 가로 스크롤 상자(`.people__scroll`)에
 * 잘리지 않는다. 메뉴는 버튼 왼쪽 같은 높이에 열리고(속성 정의와 같은 `.more--row`), 마지막 줄에서도 [휴직] 을 누를 수 있다.
 * 확인할 사람 수는 조직 필터로 고정한다(다른 테스트가 남긴 확인 줄과 섞이지 않게). 지어낸 이름만 쓴다.
 */
test.describe.configure({ mode: 'serial' })

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
let tag = ''
const ids = { one: '', many: '', people: [] as string[] }
let confirmedBefore: Date | null = null

async function feature(page: Page, id: string, on: boolean) {
  return (await page.request.put('/api/settings/features', { data: { id, on, reason: '테스트 — 줄 메뉴 위치' } })).status()
}

test.beforeAll(async () => {
  tag = uniqueTag(5).toLowerCase()
  const c = db()
  try {
    confirmedBefore = (await c.appSetting.findUniqueOrThrow({ where: { id: 1 } })).peopleSyncConfirmedAt
    await c.appSetting.update({ where: { id: 1 }, data: { peopleSyncConfirmedAt: new Date() } })
    ids.one = (await c.org.create({ data: { name: `예시 확인팀 한 명 ${tag}` } })).id
    ids.many = (await c.org.create({ data: { name: `예시 확인팀 여러 명 ${tag}` } })).id
    const now = new Date()
    const names = [['one', '도하윤'], ['many', '배서아'], ['many', '염지호'], ['many', '탁은솔']] as const
    for (const [i, [org, name]] of names.entries()) {
      const p = await c.person.create({ data: { name, email: `r402-${i}-${tag}@example.com`, orgId: ids[org], syncCreatedAt: now } })
      ids.people.push(p.id)
      await c.peopleSyncCheck.create({ data: { personId: p.id, reason: 'SUSPENDED', provider: 'GOOGLE', since: now } })
    }
  } finally {
    await c.$disconnect()
  }
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  await feature(page, 'people-sync', false)
  await feature(page, 'seat-sync', false)
  await page.close()
  const c = db()
  try {
    await c.peopleSyncCheck.deleteMany({ where: { personId: { in: ids.people } } })
    await c.person.deleteMany({ where: { id: { in: ids.people } } })
    await c.org.deleteMany({ where: { id: { in: [ids.one, ids.many] } } })
    await c.appSetting.update({ where: { id: 1 }, data: { peopleSyncConfirmedAt: confirmedBefore } })
  } finally {
    await c.$disconnect()
  }
})

for (const width of [1280, 390]) {
  for (const which of ['one', 'many'] as const) {
    test(`${width}px · 확인할 사람 ${which === 'one' ? '1명' : '여러 명'} — 마지막 줄의 ⋯ 메뉴가 표 안에 보이고 [휴직] 을 누를 수 있다`, async ({ page }) => {
      expect(await feature(page, 'seat-sync', true)).toBe(200)
      expect(await feature(page, 'people-sync', true)).toBe(200)
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/ko/people?status=CHECK&orgId=${ids[which]}`)
      const rows = page.locator('.people__table tbody tr')
      await expect(rows).toHaveCount(which === 'one' ? 1 : 3)
      const last = rows.last()
      await last.locator('.more__btn').click()
      const menu = last.locator('.pop--more:not(.pop--closed)')
      await expect(menu).toBeVisible()
      // 비교 그림용(SHOT_DIR 이 있을 때만) — 표 상자와 그 위 필터 줄
      if (process.env.SHOT_DIR && which === 'many') {
        await page.waitForTimeout(300)
        const area = (await page.locator('.people__scroll').boundingBox())!
        await page.screenshot({ path: `${process.env.SHOT_DIR}/menu-${width}.png`, clip: { x: Math.max(0, area.x - 16), y: Math.max(0, area.y - 24), width: Math.min(width, area.width + 32), height: area.height + 48 } })
      }
      const box = (await page.locator('.people__scroll').boundingBox())!
      const m = (await menu.boundingBox())!
      expect(m.y, '메뉴 위쪽').toBeGreaterThanOrEqual(box.y)
      expect(m.y + m.height, '메뉴 아래쪽').toBeLessThanOrEqual(box.y + box.height)
      expect(m.x, '메뉴 왼쪽').toBeGreaterThanOrEqual(box.x)
      expect(m.x + m.width, '메뉴 오른쪽').toBeLessThanOrEqual(box.x + box.width)
      // 가장 위에 그려진 것이 메뉴 항목이어야 누를 수 있다(잘리거나 가려지면 다른 요소가 잡힌다)
      const item = menu.getByRole('button', { name: '휴직' })
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/directory/people/') && r.request().method() === 'PATCH'),
        item.click(),
      ])
      expect(res.ok()).toBe(true)
      // 다음 폭에서 같은 사람을 다시 쓰도록 되돌린다
      const personId = new URL(res.url()).pathname.split('/').pop()!
      const c = db()
      try { await c.person.update({ where: { id: personId }, data: { status: 'ACTIVE' } }) } finally { await c.$disconnect() }
    })
  }
}
