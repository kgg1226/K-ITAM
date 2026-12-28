import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-264 — 정기 점검 "서버 OS 업데이트" 줄(03-flows 26 "서버 OS 업데이트 줄", 03-decisions 13-312, 기준 그림 server-os-patch-1222 1안).
 * ① 그 달 적용 기록이 없으면 상태 칸이 주황 "적용 기록 없음" ② 적용 기록이 있으면 완료 창에 "적용 결과(자동) 이전 판 → 새 판 · 성공"
 * 서버 명령 `npm run os:record` 는 DB 테스트가 본다. 완료는 저장하지 않는다(창을 닫는다) — 공용 테스트 DB 의 그 달 줄을 남겨 두려고.
 * 테스트가 넣은 적용 기록은 끝에 지운다. 판 번호는 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r264/).
 */

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}
const row = (page: Page) => page.locator('tr.checks__row[data-task="SERVER_OS_UPDATE"]')

async function view(page: Page, theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/ko/settings/checks')
  if (theme === 'dark') {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
  }
}

/** 한국 날짜 기준 지난달 `YYYY-MM` 과 그 달 범위 안의 한 시각(지난달 20일 10:00 KST) */
function lastMonth(): { period: string; inside: Date; gte: Date; lt: Date } {
  const k = new Date(Date.now() + 9 * 3_600_000)
  const y = k.getUTCMonth() === 0 ? k.getUTCFullYear() - 1 : k.getUTCFullYear()
  const m = k.getUTCMonth() === 0 ? 12 : k.getUTCMonth()
  const mm = String(m).padStart(2, '0')
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return {
    period: `${y}-${mm}`, inside: new Date(`${y}-${mm}-20T10:00:00+09:00`),
    gte: new Date(`${y}-${mm}-01T00:00:00+09:00`), lt: new Date(`${next}-11T00:00:00+09:00`),
  }
}

test('서버 OS 업데이트 줄 — 적용 기록 없음(주황) · 완료 창 자동 줄 (R-264)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const c = db()
  const mine: string[] = []
  const lm = lastMonth()
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/settings/checks')
    const r = row(page)
    await expect(r.locator('.checks__task')).toHaveText('서버 OS 업데이트')
    await expect(r.locator('.checks__period')).toHaveText(lm.period.replace('-', '/'))
    // 줄 끝 링크 없음 — 적용은 서버에서 한다
    await expect(r.getByRole('link')).toHaveCount(0)
    test.skip(await r.getByRole('button', { name: '완료 기록' }).count() === 0, '공용 테스트 DB 에서 그 달 줄이 이미 완료됐다')

    // ① 그 달 적용 기록이 없으면 주황 "적용 기록 없음"(다른 테스트 · 사람이 넣은 기록이 있으면 이 단언은 건너뛴다)
    const others = await c.osUpdateRecord.count({ where: { at: { gte: lm.gte, lt: lm.lt } } })
    if (others === 0) {
      await expect(r.locator('.checks__state .checks__overdue')).toHaveText(/(^|· )적용 기록 없음$/)
      await r.getByRole('button', { name: '완료 기록' }).click()
      const dlg = page.getByRole('dialog')
      await expect(dlg.locator('.log-review__auto-line')).toHaveText('적용 결과(자동) 적용 기록 없음')
      await expect(dlg.locator('.log-review__auto-val')).toHaveClass(/is-warn/)
      await shot(page, 'checks-dialog-missing-1280-light')
      await dlg.getByRole('button', { name: '취소' }).click()
      await shot(page, 'checks-missing-1280-light')
    }

    // ② 적용 기록(지난달 20일, 지어낸 판) — 상태 칸의 "적용 기록 없음" 이 사라지고 완료 창에 미리 채워진다
    const rec = await c.osUpdateRecord.create({
      data: { at: new Date(lm.inside.getTime() + 60_000), fromVersion: '2023.9.20260901', toVersion: '2023.9.20261201', result: 'OK' },
    })
    mine.push(rec.id)
    await page.reload()
    await expect(r.locator('.checks__state')).not.toContainText('적용 기록 없음')
    await r.getByRole('button', { name: '완료 기록' }).click()
    const dlg = page.getByRole('dialog', { name: `서버 OS 업데이트 · ${lm.period.replace('-', '/')} 완료 기록` })
    await expect(dlg).toBeVisible()
    await expect(dlg.locator('.log-review__auto-line')).toHaveText('적용 결과(자동) 2023.9.20260901 → 2023.9.20261201 · 성공')
    await expect(dlg.locator('.log-review__auto-val')).not.toHaveClass(/is-warn/)
    // 판 번호는 고정폭
    expect(await dlg.locator('.log-review__auto-val').evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/Coding|monospace/)
    // 결과 두 값 + 메모는 다른 업무와 같다
    await expect(dlg.getByRole('radio')).toHaveCount(2)
    await shot(page, 'checks-dialog-1280-light')
    await dlg.getByRole('button', { name: '취소' }).click()

    for (const [theme, width] of [['dark', 1280], ['light', 390]] as const) {
      await view(page, theme, width)
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      await row(page).getByRole('button', { name: '완료 기록' }).click()
      await expect(page.getByRole('dialog').locator('.log-review__auto-line')).toContainText('→ 2023.9.20261201 · 성공')
      await shot(page, `checks-dialog-${width}-${theme}`)
      await page.getByRole('dialog').getByRole('button', { name: '취소' }).click()
    }

    expect(errors).toEqual([])
  } finally {
    if (mine.length) await c.osUpdateRecord.deleteMany({ where: { id: { in: mine } } })
    await c.$disconnect()
  }
})
