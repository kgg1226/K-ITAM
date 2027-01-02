import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-234 — 알림 외부 발송의 메신저 선택(03-decisions 13-281, 03-flows 17 "메신저 연결 상태와 테스트 발송").
 * 관리자 설정 › 알림 · 메신저: 메신저 선택 칸(Slack · Microsoft Teams · Google Chat · 사용 안 함) · 메신저마다 받는 웹훅 주소 꼴 ·
 * 만드는 법 링크 · 연결 상태 한 줄("발송 실패 · n일", 2일을 넘으면 주황) · 사용 안 함이면 주소 칸 · 테스트 발송이 없다.
 * 테스트 서버는 서버 설정 `MESSENGER_WEBHOOK_URL` · `SLACK_WEBHOOK_URL` 이 없어야 한다(칸이 열려 있어야). 예시 주소는 지어낸 값이고
 * 테스트 발송은 누르지 않는다. 끝에서 메신저를 Slack · 주소 없음으로 되돌린다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r234/).
 */

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.locator('#messenger').scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

const db = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function pick(page: Page, value: 'SLACK' | 'TEAMS' | 'GOOGLE_CHAT' | 'NONE') {
  const box = page.locator('#messenger')
  const select = box.getByLabel('메신저', { exact: true })
  if ((await select.inputValue()) === value) return
  await select.selectOption(value)
  await box.getByRole('button', { name: '변경', exact: true }).first().click()
  // 저장된 웹훅 주소 · 발송 채널이 있으면 확인 창이 먼저 열린다(confirm-0101, 리뷰 R-389)
  const done = box.getByRole('status').filter({ hasText: '메신저를 변경했습니다.' })
  const dialog = page.getByRole('dialog')
  await expect(done.or(dialog)).toBeVisible()
  if (await dialog.isVisible()) {
    await expect(dialog.getByRole('heading')).toHaveText(/^메신저를 .+ 변경합니까\?$/)
    await dialog.getByRole('button', { name: '변경', exact: true }).click()
  }
  await expect(done).toBeVisible()
}

test('메신저 선택 — Teams · Google Chat 주소 꼴 · 만드는 법 링크 · 발송 실패 n일 · 사용 안 함(리뷰 R-234)', async ({ page }) => {
  const errs = watchErrors(page)
  const prisma = db()
  const made: string[] = []
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/settings/admin/integrations')
    await expect(page.getByRole('tab', { name: '알림 · 메신저' }).or(page.getByRole('link', { name: '알림 · 메신저' })).first()).toBeVisible()
    const box = page.locator('#messenger')
    await expect(box).toContainText('메신저 연결')
    const select = box.getByLabel('메신저', { exact: true })
    await expect(select.locator('option')).toHaveText(['Slack', 'Microsoft Teams', 'Google Chat', '사용 안 함'])

    // ── Microsoft Teams — 워크플로 주소만, 안내 링크는 Microsoft 문서 ──
    await pick(page, 'TEAMS')
    const field = box.getByLabel('웹훅 주소')
    await expect(field).toHaveAttribute('type', 'password')
    await expect(field).toHaveAccessibleDescription(/Teams 채널의 Workflows/)
    await expect(box.getByRole('link', { name: /Microsoft Teams 안내 문서/ })).toHaveAttribute('href', /^https:\/\/support\.microsoft\.com\//)
    // Slack 주소는 Teams 칸에 넣을 수 없다
    await field.fill('https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/e2eEXAMPLEslack')
    await box.getByRole('button', { name: '주소 저장' }).click()
    await expect(box.getByRole('alert')).toHaveText('Microsoft Teams 에서 만든 웹훅 주소만 넣을 수 있습니다.')
    const hook = 'https://prod-00.example.logic.azure.com:443/workflows/e2eEXAMPLE/triggers/manual/paths/invoke?api-version=2016-06-01&sig=e2eEXAMPLEteam'
    await field.fill(hook)
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/notifications/messenger/url') && r.request().method() === 'PUT'),
      box.getByRole('button', { name: '주소 저장' }).click(),
    ])
    expect(res.status()).toBe(200)
    expect(await res.text()).not.toContain('logic.azure.com')
    await expect(box.locator('.messenger-box__url-line')).toContainText('…team')
    await expect(box.locator('.messenger-box__line')).toContainText('Microsoft Teams')
    expect(await page.content()).not.toContain('e2eEXAMPLE')

    // ── 발송 실패 · n일 — 마지막 성공 뒤의 실패한 메신저 알림 한 줄(테스트가 넣고 끝에 지운다) ──
    const sent = await prisma.notificationLog.count({ where: { channel: 'SLACK', result: 'SENT' } })
    const row = await prisma.notificationLog.create({
      data: { kind: 'LOSS_REPORT', channel: 'SLACK', title: 'e2e r234', body: 'e2e r234', result: 'FAILED', retryCount: 4, createdAt: new Date(Date.now() - 3 * 86_400_000) },
    })
    made.push(row.id)
    await page.reload()
    const tag = box.locator('.messenger-box__line .tag')
    if (sent === 0) {
      // 성공 기록이 없는 DB(캡처 DB) — 3일 지난 실패는 주황
      await expect(tag).toHaveText('발송 실패 · 3일')
      await expect(tag).toHaveClass(/tag--late/)
    } else {
      await expect(tag).toHaveText(/연결 안 됨|발송 기록 없음|발송 실패( · \d+일)?/)
    }
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'teams-failing-1280')

    // ── Google Chat — 바꾸면 넣어 둔 주소를 지운다, 주소 꼴은 chat.googleapis.com ──
    await pick(page, 'GOOGLE_CHAT')
    await expect(box.getByRole('status')).toHaveText('메신저를 변경했습니다. 웹훅 주소를 다시 넣으십시오.')
    await expect(box.getByLabel('웹훅 주소')).toBeVisible()
    await expect(box.getByRole('link', { name: /Google Chat 안내 문서/ })).toHaveAttribute('href', /^https:\/\/developers\.google\.com\//)
    await box.getByLabel('웹훅 주소').fill('https://chat.googleapis.com/v1/spaces/AAAAe2eEXAMPLE/messages?key=e2eEXAMPLEkey&token=e2eEXAMPLEchat')
    await box.getByRole('button', { name: '주소 저장' }).click()
    await expect(box.locator('.messenger-box__url-line')).toContainText('…chat')

    // 390 · 어두운
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'google-chat-390-dark')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await shot(page, 'google-chat-390')

    // ── 사용 안 함 — 주소 칸 · 테스트 발송이 없고 "연결 안 됨" ──
    await page.setViewportSize({ width: 1280, height: 900 })
    await pick(page, 'NONE')
    await expect(box.getByLabel('웹훅 주소')).toHaveCount(0)
    await expect(box.getByRole('button', { name: '테스트 발송' })).toHaveCount(0)
    await expect(box.locator('.messenger-box__line .tag')).toHaveText('연결 안 됨')
    await shot(page, 'none-1280')

    // 변경 이력 — 메신저 칸 이름과 바뀐 값만, 주소 값은 없다
    await page.goto('/ko/settings/changes')
    await expect(page.locator('main')).not.toContainText('e2eEXAMPLE')
  } finally {
    // 되돌린다 — Slack · 주소 없음(다음 테스트의 출발점)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/settings/admin/integrations')
    await pick(page, 'SLACK')
    if (made.length) await prisma.notificationLog.deleteMany({ where: { id: { in: made } } })
    await prisma.$disconnect()
  }
  // 틀린 주소를 넣은 저장 한 번은 400 이 맞다. 확인을 요구하는 첫 요청은 409 가 맞다(리뷰 R-389)
  expect(errs.filter((e) => !e.includes('400 (Bad Request)') && !e.includes('409 (Conflict)'))).toEqual([])
})
