// Slack 주소(웹훅) — 받는 꼴 · 어느 주소를 쓰나 · 화면에 보일 끝 네 자리(03-decisions 13-147, 03-flows 17, 리뷰 R-62).
// 순수 함수만 둔다. 값을 읽고 쓰는 곳은 core/app/notify.

/** 받는 주소의 앞부분 — Slack 에서 만든 Incoming Webhook 만. 서버가 아무 주소로나 요청을 보내지 않게 한다 */
export const SLACK_HOOK_PREFIX = 'https://hooks.slack.com/services/'

/** 앞부분 뒤에 올 수 있는 글자 — 영문 · 숫자 · `/` · `_` · `-` 만(질의 문자열 · `#` · 공백 · `@` 가 섞이지 않게) */
const HOOK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/

/**
 * 화면에서 넣은 주소를 다듬는다. 앞뒤 공백을 떼고 비었으면 지우기(`null`), 받는 꼴이면 그 주소, 아니면 `'INVALID'`.
 * 거절 글에 넣은 값을 되풀이하지 않는다 — 부르는 쪽이 정해진 문구만 쓴다.
 */
export function parseSlackUrl(raw: string): string | null | 'INVALID' {
  const v = raw.trim()
  if (v === '') return null
  return HOOK.test(v) ? v : 'INVALID'
}

/** 어디서 온 주소인가 — 서버 설정 · 화면에서 넣은 값 · 없음 */
export type SlackSource = 'ENV' | 'SETTING' | 'NONE'

/**
 * 어느 주소를 쓰나 — **서버 설정 `SLACK_WEBHOOK_URL` 이 있으면 그것**, 없으면 화면에서 넣은 주소(13-147).
 * 서버 설정은 운영자가 넣은 값이라 꼴을 따지지 않는다(운영 경보와 같은 값, 05-operations "외부 연동").
 */
export function pickSlackUrl(envUrl: string | null | undefined, settingUrl: string | null | undefined): { url: string | null; source: SlackSource } {
  const env = envUrl?.trim()
  if (env) return { url: env, source: 'ENV' }
  const setting = settingUrl?.trim()
  if (setting) return { url: setting, source: 'SETTING' }
  return { url: null, source: 'NONE' }
}

/** 화면에 보일 끝 네 자리 — 저장한 뒤에는 이것만 보인다(`…abcd`). 받는 꼴의 주소는 늘 앞부분보다 길다 */
export function slackUrlTail(url: string | null | undefined): string | null {
  return url ? url.slice(-4) : null
}
