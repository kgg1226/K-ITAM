// 알림 메신저(03-decisions 13-281 — 설치처가 메신저를 고른다, 리뷰 R-234). 메신저 종류 · 웹훅 주소의 받는 꼴 · 어느 주소를 쓰나 ·
// 메신저마다 다른 웹훅 글 모양. 순수 함수만 둔다(절대 규칙 5). 값을 읽고 쓰는 곳 · 보내는 곳은 core/app/notify.
//
// 보내는 내용은 메신저와 관계없이 같은 한 줄이다 — 종류 · 건수 · 알림함 주소만(03-decisions 5-2). 메신저마다 다른 것은 웹훅 글의 모양뿐이다.

/** 알림을 보낼 수 있는 메신저. 순서는 화면 선택 칸의 순서다 */
export const MESSENGERS = ['SLACK', 'TEAMS', 'GOOGLE_CHAT'] as const
export type MessengerKind = (typeof MESSENGERS)[number]
/** 메신저 칸의 값 — 메신저 하나 또는 사용 안 함(알림함으로만) */
export type MessengerChoice = MessengerKind | 'NONE'

export function isMessengerChoice(v: unknown): v is MessengerChoice {
  return v === 'NONE' || (MESSENGERS as readonly unknown[]).includes(v)
}

/** 제품 이름 — 화면 · 알림함 태그 title 에 그대로 쓴다(제품 이름이라 옮기지 않는다) */
export const MESSENGER_LABEL: Record<MessengerKind, string> = {
  SLACK: 'Slack',
  TEAMS: 'Microsoft Teams',
  GOOGLE_CHAT: 'Google Chat',
}

/**
 * 서버 설정 `MESSENGER` 의 값(deploy/env.example) — `slack` · `teams` · `google-chat`. 비었으면 Slack(메신저 선택 이전의 설치가
 * `SLACK_WEBHOOK_URL` 만 넣어 둔 경우가 그대로 이어지게). 모르는 값이면 null — 부르는 쪽이 "연결 안 됨" 으로 다룬다.
 */
export function messengerOfEnv(raw: string | null | undefined): MessengerKind | null {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === '' || v === 'slack') return 'SLACK'
  if (v === 'teams') return 'TEAMS'
  if (v === 'google-chat') return 'GOOGLE_CHAT'
  return null
}

/**
 * 메신저마다 받는 웹훅 주소의 꼴. 서버가 아무 주소로나 요청을 보내지 않게 그 메신저의 호스트만 받는다(리뷰 R-62 와 같은 기준).
 * 사용자 정보(`@`) · 조각(`#`) · 공백은 어느 꼴에도 들어가지 않는다.
 * - Slack — `https://hooks.slack.com/services/…`(Incoming Webhook). 질의 문자열 없음
 * - Microsoft Teams — Workflows 앱의 "웹훅 요청을 받으면" 흐름 주소. Power Automate 호스트 `….logic.azure.com` 또는
 *   `….environment.api.powerplatform.com`, 포트 443 은 적어도 된다. 서명이 질의 문자열에 있다(`?api-version=…&sig=…`).
 *   예전 커넥터 주소(`webhook.office.com`)는 2026-05 에 끝나 받지 않는다(Microsoft Learn "Create an Incoming Webhook").
 * - Google Chat — `https://chat.googleapis.com/v1/spaces/{공간}/messages?key=…&token=…`(Google for Developers "Build a Google Chat app as a webhook")
 */
const HOOK: Record<MessengerKind, RegExp> = {
  SLACK: /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/,
  TEAMS: /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(logic\.azure\.com|environment\.api\.powerplatform\.com)(:443)?\/[A-Za-z0-9/_.-]+(\?[A-Za-z0-9_.~%=&-]+)?$/,
  GOOGLE_CHAT: /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]+\/messages\?[A-Za-z0-9_.~%=&-]+$/,
}

/**
 * 화면에서 넣은 주소를 다듬는다. 앞뒤 공백을 떼고 비었으면 지우기(`null`), 그 메신저가 받는 꼴이면 그 주소, 아니면 `'INVALID'`.
 * 거절 글에 넣은 값을 되풀이하지 않는다 — 부르는 쪽이 정해진 문구만 쓴다.
 */
export function parseWebhookUrl(kind: MessengerKind, raw: string): string | null | 'INVALID' {
  const v = raw.trim()
  if (v === '') return null
  return HOOK[kind].test(v) ? v : 'INVALID'
}

/**
 * Slack 앱의 봇 토큰 꼴(`xoxb-…`, 03-decisions 13-389 · 리뷰 R-326). 사용자 토큰(`xoxp-`) · 앱 토큰(`xapp-`) · 12시간마다 만료되는
 * 교체 토큰(`xoxe.xoxb-`)은 받지 않는다. 꼴만 보고, 쓰이는 토큰인지는 Slack 에 물어 확인한다(core/app/notify/slack)
 */
export function isSlackBotToken(v: string): boolean {
  return /^xoxb-[A-Za-z0-9-]{20,250}$/.test(v)
}

/** 어디서 온 설정인가 — 서버 설정(화면 칸을 잠근다) · 화면에서 넣은 값 · 없음 */
export type WebhookSource = 'ENV' | 'SETTING' | 'NONE'

/** 지금 쓸 메신저와 주소. `kind` 가 null 이면 보내지 않는다(사용 안 함 · 서버 설정 값이 틀림) */
export type MessengerTarget = { kind: MessengerKind | null; url: string | null; source: WebhookSource }

/**
 * 어느 메신저 · 주소를 쓰나 — **서버 설정 주소(`MESSENGER_WEBHOOK_URL`, 없으면 예전 이름 `SLACK_WEBHOOK_URL`)가 있으면 그것과
 * `MESSENGER` 의 메신저**, 없으면 화면의 메신저 칸과 주소(13-147 · 13-281). 서버 설정은 운영자가 넣은 값이라 꼴을 따지지 않는다
 * (운영 경보와 같은 값, 05-operations "외부 연동"). 화면에서 사용 안 함을 고르면 주소가 있어도 보내지 않는다.
 */
export function pickMessenger(
  env: { messenger?: string | null; url?: string | null; legacyUrl?: string | null },
  setting: { messenger: MessengerChoice; url: string | null } | null,
): MessengerTarget {
  const envUrl = env.url?.trim() || env.legacyUrl?.trim()
  if (envUrl) {
    const kind = messengerOfEnv(env.messenger)
    return { kind, url: kind ? envUrl : null, source: 'ENV' }
  }
  const choice = setting?.messenger ?? 'SLACK'
  if (choice === 'NONE') return { kind: null, url: null, source: 'NONE' }
  const url = setting?.url?.trim() || null
  return { kind: choice, url, source: url ? 'SETTING' : 'NONE' }
}

/** 화면에 보일 끝 네 자리 — 저장한 뒤에는 이것만 보인다(`…abcd`) */
export function webhookTail(url: string | null | undefined): string | null {
  return url ? url.slice(-4) : null
}

/**
 * 메신저 웹훅으로 보낼 글 모양. 글은 한 줄(종류 · 건수 · 알림함 주소만, `messengerText`)이고 모양만 다르다.
 * - Slack · Google Chat — `{ "text": … }`
 * - Microsoft Teams(Workflows) — 적응형 카드 한 장을 담은 메시지. 글 상자 하나(줄바꿈 허용)
 */
export function messengerPayload(kind: MessengerKind, text: string): unknown {
  if (kind === 'TEAMS') {
    return {
      type: 'message',
      attachments: [{
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          type: 'AdaptiveCard',
          version: '1.4',
          body: [{ type: 'TextBlock', text, wrap: true }],
        },
      }],
    }
  }
  return { text }
}
