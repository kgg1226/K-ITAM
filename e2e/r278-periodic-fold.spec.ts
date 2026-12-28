import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, watchErrors } from './helpers'
import { checkTarget } from '@/core/domain/periodic-check'
import { kstToday } from '@/core/domain/day'

/**
 * 리뷰 R-278 — 정기 점검 공통 규칙(03-flows 26 "대상 없음" · "완료 접기" · "대시보드", 03-decisions 13-326, 기준 그림 periodic-load-1222 1안).
 * ① 구획 안은 기한 지남 → 미완료, 완료한 줄은 "완료 n건" 접힌 한 줄 ② 대상이 없는 업무는 "대상 없음 n건" 접힌 한 줄(이름 · 사유)
 * ③ 대시보드 원은 기한 지남 · 14일 이하 미완료만, 기준은 title. ④ 대상이 이번 기간 안에 생긴 업무는 사유 "다음 기간부터"(13-346).
 * 완료 줄을 만들려고 "복구 리허설" 을 창구로 두 번(앞 분기 · 이번 분기) 기록하고 끝에 그 두 줄을 지운다 — 그 줄이 이미 완료면 그대로 쓴다.
 * 대상 없음은 보조저장매체 표시 분류가 하나도 없는 DB 에서만 본다(공용 테스트 DB 는 다른 테스트가 분류를 만든다). 캡처는 `SHOT_DIR` 이 있을 때만.
 */

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const todayCard = (page: Page) => page.getByRole('link', { name: /^\d+ 정기 점검/ })

async function view(page: Page, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/ko/settings/checks')
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

test('정기 점검 — 완료 접기 · 대상 없음 · 줄 순서 · 대시보드 원 기준 (R-278)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const c = db()
  const mine: string[] = []
  let madeTarget = false
  let madeClass: string | null = null
  try {
    // 완료 줄 하나 — 복구 리허설(분기). 앞 분기가 기한 지남이면 그것부터, 이어서 이번 분기
    const today = kstToday()
    for (let i = 0; i < 2; i++) {
      const done = new Set((await c.periodicCheck.findMany({ where: { task: 'RESTORE_REHEARSAL' }, select: { period: true } })).map((d) => d.period))
      const t = checkTarget('QUARTERLY', today, done)
      if (done.has(t.period)) break
      const res = await page.request.post('/api/settings/checks', { data: { task: 'RESTORE_REHEARSAL', period: t.period, result: 'OK', memo: '' } })
      expect(res.status(), await res.text()).toBeLessThan(300)
      const row = await c.periodicCheck.findUnique({ where: { task_period: { task: 'RESTORE_REHEARSAL', period: t.period } }, select: { id: true } })
      if (row) mine.push(row.id)
    }

    await view(page, 'light', 1280)
    const quarter = page.locator('tbody[data-cycle="QUARTERLY"]')
    // ① 완료한 줄은 접힌 한 줄 안 — 처음에는 접혀 있어 보이지 않는다
    const doneFold = quarter.locator('.checks__fold--done')
    await expect(doneFold.locator('summary')).toHaveText(/^완료 \d+건$/)
    const doneRow = doneFold.locator('tr.checks__row[data-task="RESTORE_REHEARSAL"]')
    await expect(doneRow).toBeHidden()
    const n = Number((await doneFold.locator('summary').textContent())!.match(/\d+/)![0])
    await expect(doneFold.locator('tr.checks__row')).toHaveCount(n)
    // 위 줄들은 모두 미완료 — 기한 지남이 먼저
    const open = quarter.locator(':scope > tr.checks__row')
    const states = await open.locator('.checks__state').allTextContents()
    const firstPlain = states.findIndex((s) => !s.startsWith('기한 지남'))
    expect(states.slice(firstPlain === -1 ? states.length : firstPlain).every((s) => !s.startsWith('기한 지남'))).toBe(true)
    expect(states.every((s) => !s.startsWith('완료'))).toBe(true)
    await shot(page, 'checks-folded-1280-light')

    await doneFold.locator('summary').click()
    await expect(doneRow).toBeVisible()
    await expect(doneRow.locator('.checks__state')).toHaveText(/^완료 · /)
    await expect(doneRow.getByRole('button', { name: '완료 기록' })).toHaveCount(0)
    // 펼친 표의 칸이 위 표와 같은 자리에 선다(colgroup 하나)
    const head = await page.locator('.checks__table thead th').nth(2).boundingBox()
    const cell = await doneRow.locator('.checks__state').boundingBox()
    expect(Math.abs(head!.x - cell!.x)).toBeLessThan(2)

    // ② 대상 없음 — 보조저장매체 표시 분류가 없는 DB 에서만
    const media = await c.classification.count({ where: { removableMedia: true } })
    const noneFold = page.locator('.checks__fold--none')
    if (media === 0) {
      await expect(page.locator('tr.checks__row[data-task="REMOVABLE_MEDIA_REVIEW"]')).toHaveCount(0)
      await expect(noneFold.locator('summary')).toHaveText('대상 없음 1건')
      await noneFold.locator('summary').click()
      await expect(noneFold.locator('li[data-task="REMOVABLE_MEDIA_REVIEW"]')).toHaveText('보조저장매체 실태 점검 · 보조저장매체 표시 분류 없음')
      await expect(noneFold.getByRole('button')).toHaveCount(0)
      await expect(noneFold.getByRole('link')).toHaveCount(0)
    } else {
      await expect(noneFold).toHaveCount(0)
      await expect(page.locator('tr.checks__row[data-task="REMOVABLE_MEDIA_REVIEW"]')).toHaveCount(1)
    }
    await shot(page, 'checks-open-1280-light')
    // ④ 대상이 이번 기간 안에 생긴 업무(13-346) — 매일 작업이 오늘 "없음" 을 남긴 뒤 표시 분류가 생긴 것처럼 둔다. 끝에 만든 줄을 지운다
    if (!(await c.periodicCheckTarget.findUnique({ where: { task: 'REMOVABLE_MEDIA_REVIEW' } }))) {
      await c.periodicCheckTarget.create({ data: { task: 'REMOVABLE_MEDIA_REVIEW', lastAbsentAt: new Date() } })
      madeTarget = true
      if (media === 0) madeClass = (await c.classification.create({ data: { level: 1, name: 'e2e 저장매체 R-278', code: 'E278', removableMedia: true } })).id
      await page.reload()
      await expect(page.locator('tr.checks__row[data-task="REMOVABLE_MEDIA_REVIEW"]')).toHaveCount(0)
      await noneFold.locator('summary').click()
      await expect(noneFold.locator('summary')).toHaveText('대상 없음 1건')
      await expect(noneFold.locator('li[data-task="REMOVABLE_MEDIA_REVIEW"]')).toHaveText('보조저장매체 실태 점검 · 다음 기간부터')
      await shot(page, 'checks-next-period-1280-light')
      await c.periodicCheckTarget.delete({ where: { task: 'REMOVABLE_MEDIA_REVIEW' } })
      madeTarget = false
      if (madeClass) { await c.classification.delete({ where: { id: madeClass } }); madeClass = null }
    }

    for (const [theme, width] of [['dark', 1280], ['light', 390], ['dark', 390]] as const) {
      await view(page, theme, width)
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      await page.locator('.checks__fold summary').first().click()
      if (media === 0) await page.locator('.checks__fold--none summary').click()
      expect(await overflowsX(page), `${theme} ${width}px 펼친 뒤 가로 넘침`).toBe(false)
      await shot(page, `checks-open-${width}-${theme}`)
    }

    // ③ 대시보드 원 — 세는 기준은 title. 숫자는 기한 지남 · 14일 이하 미완료(값은 DB 테스트가 본다)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko')
    const card = todayCard(page)
    if (await card.count()) {
      await expect(card).toHaveAttribute('title', '기한이 지났거나 14일 안에 기한인 미완료 점검')
      await shot(page, 'dashboard-1280-light')
    }
    expect(errors).toEqual([])
  } finally {
    if (mine.length) await c.periodicCheck.deleteMany({ where: { id: { in: mine } } })
    if (madeTarget) await c.periodicCheckTarget.delete({ where: { task: 'REMOVABLE_MEDIA_REVIEW' } })
    if (madeClass) await c.classification.delete({ where: { id: madeClass } })
    await c.$disconnect()
  }
})
