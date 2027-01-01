import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-326 — Slack 발송 채널 선택(03-decisions 13-389, 03-flows 17 "발송 채널", screens core-settings).
 * 관리자 설정 › 외부 연동 › 메신저 연결: 토큰 입력 → 채널 조회 → 채널 선택 → 저장 → 테스트 발송 → 채널 변경 → 지우기.
 * Slack 으로 나가지 않게 `/api/notifications/messenger…` 응답을 이 테스트가 대신 준다 — DB 는 바뀌지 않는다. 서버 쪽 동작(권한 · 암호화 ·
 * 변경 이력 · 발송)은 tests/app/slack-channel.db.test.ts 가 본다. 토큰 · 채널 이름은 지어낸 값이다.
 */
const TOKEN = ['xoxb', 'EXAMPLE', 'e2eNotARealToken', 'wxyz'].join('-')
const BASE = { messenger: 'SLACK', state: 'NO_HISTORY', lastSentAt: null, failDays: 0, warn: false, source: 'NONE', tail: null, channel: null, canSeal: true }
const CHANNELS = [{ id: 'C0IT', name: 'it-알림', isPrivate: false }, { id: 'C0SEC', name: 'security', isPrivate: true }]

/**
 * 화면의 연결 상태를 정한다 — 메신저 [변경]의 응답을 대신 준다. 테스트 서버에 암호화 키가 있는지와 관계없이 같은 화면에서 시작한다
 */
async function start(page: Page, status: object) {
  await page.route('**/api/notifications/messenger', (r) => r.fulfill({ json: status }))
  await page.goto('/ko/settings/admin/integrations')
  const box = page.locator('#messenger')
  const select = box.getByLabel('메신저', { exact: true })
  await select.selectOption((await select.inputValue()) === 'TEAMS' ? 'GOOGLE_CHAT' : 'TEAMS')
  await box.getByRole('button', { name: '변경', exact: true }).first().click()
  await expect(box.getByRole('status')).toContainText('메신저를 변경했습니다.')
  return box
}

test('발송 채널 — 토큰 입력 · 채널 선택 · 저장 · 테스트 발송 · 변경 · 지우기(리뷰 R-326)', async ({ page }) => {
  const errs = watchErrors(page)
  const asked: { path: string; method: string; body: unknown }[] = []
  let channels = CHANNELS
  let channel: { name: string; tokenTail: string } | null = null
  await page.route('**/api/notifications/messenger/slack**', async (r) => {
    const body = r.request().postDataJSON() as { token?: string; channelId?: string } | null
    asked.push({ path: new URL(r.request().url()).pathname.replace(/^.*\/messenger/, ''), method: r.request().method(), body })
    // 삭제는 서버처럼 먼저 확인을 요구한다(confirm-0101, 리뷰 R-389) — 확인 표시(?confirm=1)가 붙어야 지운다
    if (r.request().method() === 'DELETE' && !r.request().url().includes('confirm=1')) {
      await r.fulfill({ status: 409, json: { message: '영향이 있어 확인이 필요합니다.', confirm: { lines: ['Slack 토큰도 삭제됩니다.', '메신저로 알림을 발송하지 않습니다.'] } } })
      return
    }
    if (r.request().method() === 'DELETE') channel = null
    else channel = { name: CHANNELS.find((c) => c.id === body!.channelId)!.name, tokenTail: 'wxyz' }
    await r.fulfill({ json: { ...BASE, channel, state: channel ? 'NO_HISTORY' : 'NOT_SET' } })
  })
  await page.route('**/api/notifications/messenger/slack/channels', async (r) => {
    asked.push({ path: '/slack/channels', method: r.request().method(), body: r.request().postDataJSON() })
    await r.fulfill({ json: { channels } })
  })
  await page.route('**/api/notifications/messenger/test', (r) => r.fulfill({ status: 204, body: '' }))

  await page.setViewportSize({ width: 1280, height: 900 })
  const box = await start(page, { ...BASE, source: 'SETTING', tail: 'hook' })
  await expect(box).toContainText('웹훅을 만들 때 선택한 채널')

  // ── 토큰 입력 — 칸으로 초점이 가고, 가린 입력이며, 필요한 권한을 함께 읽는다 ──
  await box.getByRole('button', { name: '채널 선택' }).click()
  const token = box.getByLabel('Slack 토큰')
  await expect(token).toBeFocused()
  await expect(token).toHaveAttribute('type', 'password')
  await expect(token).toHaveAccessibleDescription(/chat:write, channels:read/)
  await expect(box.getByRole('link', { name: /Slack 안내 문서/ }).last()).toHaveAttribute('href', /^https:\/\/docs\.slack\.dev\//)
  await token.fill(TOKEN)

  // ── 앱이 참여한 채널이 없으면 초대 방법과 [다시 조회] ──
  channels = []
  await box.getByRole('button', { name: '채널 조회' }).click()
  await expect(box).toContainText('Slack 앱이 참여한 채널이 없습니다.')
  channels = CHANNELS
  await box.getByRole('button', { name: '다시 조회' }).click()

  // ── 채널 선택 — 비공개 표시 · 웹훅 주소 삭제 안내 · 고르기 전에는 저장되지 않는다 ──
  const select = box.getByLabel('발송 채널', { exact: true })
  await expect(select).toBeFocused()
  await expect(select.locator('option')).toHaveText(['채널 선택', '#it-알림', '#security (비공개)'])
  await expect(select).toHaveAccessibleDescription(/저장하면 웹훅 주소는 삭제됩니다/)
  const puts = () => asked.filter((a) => a.method === 'PUT')
  await box.getByRole('button', { name: '저장', exact: true }).click()
  expect(puts()).toEqual([])
  await select.selectOption({ label: '#it-알림' })
  await box.getByRole('button', { name: '저장', exact: true }).click()
  await expect(box.getByRole('status')).toHaveText('저장했습니다. 알림이 #it-알림 채널로 발송됩니다.')
  expect(puts()).toEqual([{ path: '/slack', method: 'PUT', body: { token: TOKEN, channelId: 'C0IT' } }])

  // ── 저장 뒤 — 채널 이름과 토큰 끝 네 자리만, 웹훅 주소 칸은 없다 ──
  await expect(box).toContainText('#it-알림')
  await expect(box).toContainText('…wxyz')
  await expect(box).not.toContainText('웹훅 주소')
  expect(await page.content()).not.toContain('e2eNotARealToken')
  await box.getByRole('button', { name: '테스트 발송' }).click()
  await expect(box.getByRole('status')).toHaveText('#it-알림 채널로 테스트 글을 보냈습니다.')
  expect(await overflowsX(page)).toBe(false)

  // ── 채널만 변경 — 토큰을 다시 보내지 않고 지금 채널이 선택되어 있다. 취소하면 그대로 ──
  await box.getByRole('button', { name: '발송 채널 변경' }).click()
  await expect(select.locator('option:checked')).toHaveText('#it-알림')
  await box.getByRole('button', { name: '취소' }).click()
  await expect(box.getByRole('button', { name: '발송 채널 변경' })).toBeFocused()
  await box.getByRole('button', { name: '발송 채널 변경' }).click()
  await select.selectOption({ label: '#security (비공개)' })
  await box.getByRole('button', { name: '저장', exact: true }).click()
  await expect(box).toContainText('#security')
  expect(puts().at(-1)!.body).toEqual({ channelId: 'C0SEC' })

  // 390px 에서 옆으로 넘치지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowsX(page)).toBe(false)
  await page.setViewportSize({ width: 1280, height: 900 })

  // ── 지우기 — 토큰과 채널을 함께, 웹훅 주소 칸이 다시 보인다 ──
  await box.getByRole('button', { name: '발송 채널 삭제' }).click()
  // 토큰과 함께 삭제된다는 확인 창(confirm-0101, 리뷰 R-389)
  await expect(page.getByRole('dialog')).toContainText('Slack 토큰도 삭제됩니다.')
  await page.getByRole('dialog').getByRole('button', { name: '삭제', exact: true }).click()
  await expect(box.getByRole('status')).toHaveText('발송 채널과 Slack 토큰을 삭제했습니다.')
  await expect(box.getByLabel('웹훅 주소')).toBeVisible()
  // 확인을 요구하는 첫 삭제 요청은 409 가 맞다(리뷰 R-389)
  expect(errs.filter((e) => !e.includes('409 (Conflict)'))).toEqual([])
})

test('발송 채널 — 실패하면 원인을 보이고 넣은 토큰은 칸에 남는다 · 암호화 키가 없으면 막는다(리뷰 R-326)', async ({ page }) => {
  const message = 'Slack 앱의 권한이 부족합니다. OAuth & Permissions 에서 chat:write 권한을 추가하고 앱을 다시 설치하십시오.'
  await page.route('**/api/notifications/messenger/slack/channels', (r) => r.fulfill({ status: 400, json: { message } }))
  const box = await start(page, BASE)
  await expect(box).toContainText('선택한 채널이 없습니다.')
  await box.getByRole('button', { name: '채널 선택' }).click()
  await box.getByLabel('Slack 토큰').fill(TOKEN)
  await box.getByRole('button', { name: '채널 조회' }).click()
  await expect(box.getByRole('alert')).toHaveText(message)
  await expect(box.getByLabel('Slack 토큰')).toHaveValue(TOKEN)
  await box.getByRole('button', { name: '취소' }).click()
  await expect(box.getByRole('alert')).toHaveCount(0)
  // 취소하면 넣은 토큰을 비운다
  await box.getByRole('button', { name: '채널 선택' }).click()
  await expect(box.getByLabel('Slack 토큰')).toHaveValue('')

  const blocked = await start(page, { ...BASE, canSeal: false })
  await expect(blocked.getByRole('button', { name: '채널 선택' })).toBeDisabled()
  await expect(blocked).toContainText('서버에 암호화 키(DATA_ENCRYPTION_KEY)가 없어 Slack 토큰을 저장할 수 없습니다.')

  // Slack 이 아니면 발송 채널 줄이 없다
  const teams = await start(page, { ...BASE, messenger: 'TEAMS' })
  await expect(teams).not.toContainText('발송 채널')
})
