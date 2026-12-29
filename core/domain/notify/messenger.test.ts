import { describe, expect, it } from 'vitest'
import { MESSENGERS, isMessengerChoice, isSlackBotToken, messengerOfEnv, messengerPayload, parseWebhookUrl, pickMessenger, webhookTail } from './messenger'
import { messengerText } from './kinds'

// 예시 주소는 모두 지어낸 값이다 — 실제 메신저로 보내지 않는다
const SLACK = 'https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/abcdEXAMPLE1234'
const TEAMS = 'https://default0000example.00.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/0000example/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=EXAMPLEsig5678'
const TEAMS_LOGIC = 'https://prod-00.example-region.logic.azure.com:443/workflows/0000example/triggers/manual/paths/invoke?api-version=2016-06-01&sig=EXAMPLE9abc'
const GCHAT = 'https://chat.googleapis.com/v1/spaces/AAAAexample/messages?key=EXAMPLEkey&token=EXAMPLEtoken9def'

describe('메신저 웹훅 주소 꼴(03-decisions 13-281, 리뷰 R-234 · R-62)', () => {
  it('메신저 셋 · 사용 안 함', () => {
    expect(MESSENGERS).toEqual(['SLACK', 'TEAMS', 'GOOGLE_CHAT'])
    expect(isMessengerChoice('NONE')).toBe(true)
    expect(isMessengerChoice('TEAMS')).toBe(true)
    expect(isMessengerChoice('MAIL')).toBe(false)
  })

  it('받는 꼴 — 메신저마다 자기 호스트만, 앞뒤 공백은 떼고 빈 값은 지우기', () => {
    expect(parseWebhookUrl('SLACK', `  ${SLACK}\n`)).toBe(SLACK)
    expect(parseWebhookUrl('TEAMS', TEAMS)).toBe(TEAMS)
    expect(parseWebhookUrl('TEAMS', TEAMS_LOGIC)).toBe(TEAMS_LOGIC)
    expect(parseWebhookUrl('GOOGLE_CHAT', GCHAT)).toBe(GCHAT)
    for (const k of MESSENGERS) expect(parseWebhookUrl(k, '  ')).toBeNull()
  })

  it('다른 메신저의 주소는 받지 않는다', () => {
    expect(parseWebhookUrl('TEAMS', SLACK)).toBe('INVALID')
    expect(parseWebhookUrl('GOOGLE_CHAT', TEAMS)).toBe('INVALID')
    expect(parseWebhookUrl('SLACK', GCHAT)).toBe('INVALID')
  })

  it('받지 않는 꼴 — 다른 호스트 · http · 사용자 정보 · 조각 · 공백 · 끝난 커넥터 주소 · 비슷한 호스트', () => {
    const bad: [Parameters<typeof parseWebhookUrl>[0], string][] = [
      ['SLACK', 'https://hooks.example.com/services/T0/B0/x'],
      ['SLACK', 'http://hooks.slack.com/services/T0/B0/x'],
      ['SLACK', 'https://hooks.slack.com/services/T0/B0/x?redirect=https://evil.example'],
      ['SLACK', 'https://user@hooks.slack.com/services/T0/B0/x'],
      ['TEAMS', 'https://example0000.webhook.office.com/webhookb2/0000example'],
      ['TEAMS', 'https://logic.azure.com.evil.example/workflows/x'],
      ['TEAMS', 'https://evil.example/x.logic.azure.com/workflows/x'],
      ['TEAMS', 'https://prod-00.region.logic.azure.com:8443/workflows/x'],
      ['TEAMS', 'https://user@prod-00.region.logic.azure.com/workflows/x'],
      ['TEAMS', 'https://prod-00.region.logic.azure.com/workflows/x#frag'],
      ['TEAMS', 'http://prod-00.region.logic.azure.com/workflows/x'],
      ['GOOGLE_CHAT', 'https://chat.googleapis.com/v1/spaces/AAAA/messages'],
      ['GOOGLE_CHAT', 'https://chat.googleapis.com.evil.example/v1/spaces/AAAA/messages?key=k'],
      ['GOOGLE_CHAT', 'https://chat.googleapis.com/v1/spaces/AAAA/members?key=k'],
      ['GOOGLE_CHAT', 'https://chat.googleapis.com/v1/spaces/AAAA/messages?key=a b'],
      ['GOOGLE_CHAT', 'javascript:alert(1)'],
    ]
    for (const [k, url] of bad) expect(parseWebhookUrl(k, url), `${k} ${url}`).toBe('INVALID')
  })

  it('서버 설정 MESSENGER — 비었거나 slack 이면 Slack, 모르는 값이면 없음', () => {
    expect(messengerOfEnv(undefined)).toBe('SLACK')
    expect(messengerOfEnv(' Teams ')).toBe('TEAMS')
    expect(messengerOfEnv('google-chat')).toBe('GOOGLE_CHAT')
    expect(messengerOfEnv('mail')).toBeNull()
  })

  it('어느 메신저 · 주소를 쓰나 — 서버 설정이 먼저(예전 이름 SLACK_WEBHOOK_URL 도), 없으면 화면, 사용 안 함이면 보내지 않음', () => {
    expect(pickMessenger({ messenger: 'teams', url: TEAMS }, { messenger: 'SLACK', url: SLACK })).toEqual({ kind: 'TEAMS', url: TEAMS, source: 'ENV' })
    expect(pickMessenger({ legacyUrl: SLACK }, null)).toEqual({ kind: 'SLACK', url: SLACK, source: 'ENV' })
    expect(pickMessenger({ messenger: 'mail', url: TEAMS }, null)).toEqual({ kind: null, url: null, source: 'ENV' })
    expect(pickMessenger({ url: '  ' }, { messenger: 'GOOGLE_CHAT', url: GCHAT })).toEqual({ kind: 'GOOGLE_CHAT', url: GCHAT, source: 'SETTING' })
    expect(pickMessenger({}, { messenger: 'TEAMS', url: null })).toEqual({ kind: 'TEAMS', url: null, source: 'NONE' })
    expect(pickMessenger({}, { messenger: 'NONE', url: SLACK })).toEqual({ kind: null, url: null, source: 'NONE' })
    // 설정 줄이 아직 없으면 기본값 Slack(기존 설치와 같은 출발점)
    expect(pickMessenger({}, null)).toEqual({ kind: 'SLACK', url: null, source: 'NONE' })
  })

  it('Slack 봇 토큰의 꼴 — xoxb- 만. 사용자 · 앱 · 교체 토큰과 공백 · 줄바꿈은 받지 않는다(13-389)', () => {
    const body = 'EXAMPLE-EXAMPLE-notARealToken'
    expect(isSlackBotToken(`xoxb-${body}`)).toBe(true)
    for (const bad of ['', 'xoxb-', 'xoxb-short', `xoxp-${body}`, `xapp-${body}`, `xoxe.xoxb-${body}`, ` xoxb-${body}`, `xoxb-${body}\nx`, `xoxb-${body}\r\nX-Evil: 1`, `xoxb-${'a'.repeat(251)}`]) {
      expect(isSlackBotToken(bad), bad).toBe(false)
    }
  })

  it('화면에는 끝 네 자리만', () => {
    expect(webhookTail(GCHAT)).toBe('9def')
    expect(webhookTail(null)).toBeNull()
  })

  it('글 모양 — 같은 한 줄을 Slack · Google Chat 은 text, Teams 는 적응형 카드 글 상자에', () => {
    const text = messengerText('분실 신고', 2, 'https://ledger.example.com/ko/notifications')
    expect(messengerPayload('SLACK', text)).toEqual({ text })
    expect(messengerPayload('GOOGLE_CHAT', text)).toEqual({ text })
    const teams = messengerPayload('TEAMS', text) as { type: string; attachments: { contentType: string; content: { type: string; body: unknown[] } }[] }
    expect(teams.type).toBe('message')
    expect(teams.attachments).toHaveLength(1)
    expect(teams.attachments[0]!.contentType).toBe('application/vnd.microsoft.card.adaptive')
    expect(teams.attachments[0]!.content.type).toBe('AdaptiveCard')
    expect(teams.attachments[0]!.content.body).toEqual([{ type: 'TextBlock', text, wrap: true }])
    // 어느 모양에도 글 말고 다른 값(이름 · 이메일)이 들어갈 자리가 없다
    for (const k of MESSENGERS) expect(JSON.stringify(messengerPayload(k, 'x'))).not.toMatch(/@/)
  })
})
