import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-314 — 외부 연동 상태 한 틀(03-decisions 13-383 ④ ⑤). 대시보드 오늘 할 일 맨 아래 외부 연동 오류 표시에 메신저 발송 실패 ·
 * 업데이트 확인 실패가 더해진다(둘 다 실패가 2일을 넘을 때만, 이름은 실패가 오래된 순서). 메신저 주소 · 실패한 메신저 알림 ·
 * 업데이트 확인 기록(release_check)은 매일 작업 · 발송이 쓰는 줄이라 테스트가 직접 넣고, 끝에 원래대로 돌린다. 주소는 지어낸 값이다.
 * 메신저 실패는 "마지막 성공 뒤의 실패" 로 세므로, 성공한 메신저 발송이 사흘 안에 있는 DB 에서는 메신저 부분을 건너뛴다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r314/).
 */

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)
const HOOK = 'https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/e2eEXAMPLEr314'

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.locator('.today').scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: false })
}

test('외부 연동 오류 표시에 메신저 · 업데이트 확인 실패 (R-314)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const c = db()
  const setting = await c.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { messenger: true, messengerWebhookUrl: true } })
  const release = await c.releaseCheck.findUnique({ where: { id: 1 } })
  const made: string[] = []
  try {
    const lastSent = await c.notificationLog.findFirst({ where: { channel: 'SLACK', result: 'SENT', sentAt: { not: null } }, orderBy: { sentAt: 'desc' } })
    test.skip(!!lastSent?.sentAt && lastSent.sentAt > daysAgo(4), '사흘 안에 성공한 메신저 발송이 있는 DB — 실패가 이어진 날 수를 만들 수 없다')
    await c.appSetting.update({ where: { id: 1 }, data: { messenger: 'SLACK', messengerWebhookUrl: HOOK } })

    const failFor = async (messengerDays: number, releaseDays: number) => {
      // 메신저 — 첫 실패 알림을 만든 날부터 센다. 업데이트 확인 — 실패가 처음 난 시각(failSince)부터 센다
      if (made.length) await c.notificationLog.deleteMany({ where: { id: { in: made.splice(0) } } })
      const row = await c.notificationLog.create({
        data: { kind: 'LOSS_REPORT', channel: 'SLACK', title: 'e2e r314', body: 'e2e r314', result: 'FAILED', retryCount: 4, createdAt: daysAgo(messengerDays) },
        select: { id: true },
      })
      made.push(row.id)
      const data = { checkedAt: new Date(), okAt: daysAgo(releaseDays + 1), failSince: daysAgo(releaseDays), releases: [] }
      await c.releaseCheck.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })
    }

    // 3일 — 메신저 4일 · 업데이트 확인 3일, 실패가 오래된 메신저가 앞
    await failFor(4, 3)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko')
    const line = page.locator('.today__errors')
    await expect(line).toHaveText(/^외부 연동 오류 2건 · 메신저 · 업데이트 확인 →$/)
    await expect(line).toHaveAttribute('href', '/ko/settings#integrations')
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'dashboard-1280')

    // 같은 실패를 설정 화면도 주황으로 읽는다 — 메신저 연결 · 업데이트 확인 줄
    await page.goto('/ko/settings/admin/notify')
    await expect(page.locator('#messenger .messenger-box__line .tag')).toHaveText('발송 실패 · 4일')
    await expect(page.locator('#messenger .messenger-box__line .tag')).toHaveClass(/tag--late/)
    await page.goto('/ko/settings/admin')
    await expect(page.locator('#update-check .tag--late')).toHaveText('확인 실패 · 3일')

    // 2일 — 메신저 2일 · 업데이트 확인 2일은 주황 기준(2일 넘음) 아래라 오류 표시에 오르지 않는다
    await failFor(2, 2)
    await page.goto('/ko')
    await expect(page.locator('.today')).toBeVisible()
    await expect(page.locator('.today__errors')).toHaveCount(0)
  } finally {
    if (made.length) await c.notificationLog.deleteMany({ where: { id: { in: made } } })
    await c.appSetting.update({ where: { id: 1 }, data: { messenger: setting.messenger, messengerWebhookUrl: setting.messengerWebhookUrl } })
    if (release) {
      await c.releaseCheck.update({ where: { id: 1 }, data: { checkedAt: release.checkedAt, okAt: release.okAt, failSince: release.failSince, releases: release.releases ?? [] } })
    } else {
      await c.releaseCheck.deleteMany({ where: { id: 1 } })
    }
    await c.$disconnect()
  }
  expect(errors).toEqual([])
})
