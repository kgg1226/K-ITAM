// 알림 종류와 메신저로 가는 글. 순수 함수만 둔다 — 외부 라이브러리를 import 하지 않는다(절대 규칙 5).
// 정본은 docs/design/03-flows.md 17 "알림" 의 표다.

/** 앱이 만드는 알림 19종(03-flows 17 — 의견 셋은 2026-12-01 리뷰 R-46, 이상 행위 셋은 2026-12-22 리뷰 R-263). `notify()` 는 이 가운데 하나만 받는다 — 목록 밖의 종류는 타입 검사가 막는다. */
export const NOTIFY_KINDS = [
  'LOST_REPORTED',
  'WIPE_REQUIRED',
  'AUDIT_ESCALATED',
  'IP_BLOCKED',
  'NEW_DEVICE',
  'EXPORT_FAILED',
  'EOL_SCHEMA',
  'EXPIRY_DAILY',
  'EXPORT_READY',
  'PERSON_RETENTION',
  'ACCOUNT_REQUEST',
  'MANAGER_ACTION',
  'MANAGER_TRANSFER',
  'FEEDBACK_NEW',
  'FEEDBACK_SECURITY',
  'FEEDBACK_STATUS',
  'PRIVILEGE_RAISED',
  'UNMASKED_EXPORT',
  'LOGIN_SPRAY',
] as const

export type NotifyKind = (typeof NOTIFY_KINDS)[number]

export function isNotifyKind(v: unknown): v is NotifyKind {
  return typeof v === 'string' && (NOTIFY_KINDS as readonly string[]).includes(v)
}

/**
 * **할 일이 있는** 6종(03-decisions 13-28, 03-flows 17 "처리 완료와 누르면 가는 곳"). 일을 끝낸 service 가 같은
 * 트랜잭션에서 처리 완료로 표시한다(`resolveNotices`). 나머지 7종은 알리기만 해서 읽으면 처리 완료다.
 */
export const NOTIFY_TASK_KINDS = [
  'LOST_REPORTED',
  'WIPE_REQUIRED',
  'AUDIT_ESCALATED',
  'MANAGER_TRANSFER',
  'ACCOUNT_REQUEST',
  'PERSON_RETENTION',
] as const satisfies readonly NotifyKind[]

export type NotifyTaskKind = (typeof NOTIFY_TASK_KINDS)[number]

export function isTaskKind(kind: string): kind is NotifyTaskKind {
  return (NOTIFY_TASK_KINDS as readonly string[]).includes(kind)
}

/** 알리기만 하는 종류(지금 13종) — 읽으면 처리 완료다. */
export const NOTIFY_INFO_KINDS: readonly NotifyKind[] = NOTIFY_KINDS.filter((k) => !isTaskKind(k))

/**
 * **이상 행위 알림 셋**(03-decisions 13-311 · 03-flows 17 "이상 행위 알림 셋", 리뷰 R-263). 보안 알림이라 끌 수 없다 —
 * 최고 관리자 전원이 받고(`RECEIVE_AREA` 의 `ALL_SUPERADMINS`), 메신저 발송 목록과 관계없이 메신저가 연결되어 있으면 메신저로도 간다.
 * 알림함 줄의 점은 주황이다(사고가 아니라 확인할 일).
 */
export const ANOMALY_KINDS = ['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'] as const satisfies readonly NotifyKind[]

export function isAnomalyKind(kind: string): boolean {
  return (ANOMALY_KINDS as readonly string[]).includes(kind)
}

/** 메신저로도 보낼 종류인가 — 설정 값의 목록에 있거나, 끌 수 없는 이상 행위 알림이다. */
export function sendsToMessenger(kind: NotifyKind, slackKinds: readonly NotifyKind[]): boolean {
  return isAnomalyKind(kind) || slackKinds.includes(kind)
}

/**
 * 알림의 발송 경로. `SYSTEM` 은 알림함으로 끝나고, `SLACK` 은 선택한 메신저로도 알린다(02-data-model notification_log).
 * 값 이름 `SLACK` 은 메신저 선택 이전(13-281)의 이름 그대로다 — 뜻은 "메신저 발송". 기존 알림 기록이 이어진다.
 */
export type NotifyChannel = 'SYSTEM' | 'SLACK'

/**
 * `app_setting.notifyChannels` 에서 메신저로도 보낼 종류를 읽는다(열쇠 이름은 `slack` 그대로). **목록은 그 설정 값 한 곳에 있다**(5-2) —
 * 여기에 기본값을 다시 적지 않는다. 모양이 틀리거나 모르는 종류가 섞여 있으면 그것만 뺀다.
 */
export function slackKindsOf(notifyChannels: unknown): NotifyKind[] {
  if (typeof notifyChannels !== 'object' || notifyChannels === null) return []
  const list = (notifyChannels as { slack?: unknown }).slack
  return Array.isArray(list) ? list.filter(isNotifyKind) : []
}

/**
 * 메신저로 가는 글 한 통(메신저와 관계없이 같은 한 줄 — 모양은 `messengerPayload`). **종류 · 건수 · 알림함 주소만** 담는다(03-decisions 5-2).
 *
 * 알림의 제목과 본문을 받는 자리가 아예 없다 — 분실 신고의 제목에는 자산 이름이, 새 기기 알림의 본문에는
 * IP 가 들어 있다. 받아서 거르지 않고 처음부터 받지 않는다. 보내면 메신저 회사가 개인정보 수탁자가 된다(step-9 Q5).
 */
export function messengerText(kindLabel: string, count: number, inboxUrl: string): string {
  return `[K-ITAM] ${kindLabel} ${count}건 — 알림함에서 확인하십시오: ${inboxUrl}`
}

/**
 * 메신저 연결 테스트 글(03-flows 17 "메신저 연결 상태와 테스트 발송", 05-questions U6-3). **고정 문구와 알림함 주소만** 담는다 —
 * 누른 사람의 이름 · 이메일 · IP 를 받는 자리가 없다. 머리는 알림 글(`messengerText`)과 같다.
 */
export function messengerTestText(inboxUrl: string): string {
  return `[K-ITAM] 메신저 연결 테스트 — 알림함에서 확인하십시오: ${inboxUrl}`
}

/**
 * 최고 관리자가 **대신 받았는지**(`notification_log.fallback`, 03-flows 17, 05-questions U6-1).
 * - `NONE` — 정해진 길로 받았다.
 * - `NO_RECEIVER` — 받을 수 있는 사람이 없었다(받는 계정을 정하지 않았거나 모두 권한이 줄었다, 지정된 사람의 계정이 없다).
 * - `ALL_MUTED` — 받을 수 있는 사람이 1명 이상 남았고 그 전원이 끄고 있었다.
 */
export const NOTIFY_FALLBACKS = ['NONE', 'NO_RECEIVER', 'ALL_MUTED'] as const
export type NotifyFallback = (typeof NOTIFY_FALLBACKS)[number]

export function isNotifyFallback(v: unknown): v is NotifyFallback {
  return typeof v === 'string' && (NOTIFY_FALLBACKS as readonly string[]).includes(v)
}

/** 대신 받을 사람. 받을 수 있는 사람(`eligible`)에서 끈 사람(`muted`)을 빼고, 비면 어느 이유로 대신 받는지 고른다. */
export function pickReceivers(
  eligible: readonly string[],
  muted: ReadonlySet<string>,
): { users: string[]; fallback: NotifyFallback } {
  if (eligible.length === 0) return { users: [], fallback: 'NO_RECEIVER' }
  const users = eligible.filter((u) => !muted.has(u))
  return users.length > 0 ? { users, fallback: 'NONE' } : { users: [], fallback: 'ALL_MUTED' }
}
