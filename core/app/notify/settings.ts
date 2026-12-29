// 관리자 설정 › 알림 · 메신저 — 메신저 선택 · 웹훅 주소 · 연결 상태 · 테스트 발송 · 종류마다 메신저 발송 켜기 · 끄기
// (03-flows 17, 03-decisions 13-281, 05-questions U6-3, 단계 U-6, 리뷰 R-234), 받는 계정 · 메신저 발송을 한 번에 저장하기(S-13, 단계 U-12h).
// 받는 계정 따지기 · 적기는 알림함과 함께 ./inbox.ts 에 있다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canAssignNotification, canReadNotifySettings } from '@/core/domain/auth/policy'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { daysBetween, kstStamp, kstToday } from '@/core/domain/day'
import { NOTIFY_KINDS, isAnomalyKind, isNotifyKind, messengerTestText, type NotifyKind } from '@/core/domain/notify/kinds'
import {
  MESSENGER_LABEL, isMessengerChoice, parseWebhookUrl, webhookTail, type MessengerChoice, type WebhookSource,
} from '@/core/domain/notify/messenger'
import { writeChangeLog } from '@/core/app/record/change-log'
import { common } from '@/core/locales/ko'
import { demoOn } from '@/core/infra/demo'
import { canSeal } from '@/core/infra/secret-box'
import { SlackApiError } from './slack'
import { slackErrorText } from './slack-channel'
import { inboxUrl, messengerTarget, postMessenger, readSlackKinds, type MessengerSend } from './index'
import { checkReceivers, writeReceivers, type CheckedReceivers } from './inbox'
import { INTEGRATION_FAIL_WARN_DAYS, integrationWarn } from '@/core/domain/integration'

/**
 * 메신저 연결 상태(03-flows 17 의 표). **알림 발송 기록만으로** 정한다 — 새 칸을 두지 않는다. 테스트 발송은 기록하지 않으므로
 * 여기 들어가지 않는다.
 * - `OFF` — 메신저를 "사용 안 함" 으로 골랐거나 서버 설정 `MESSENGER` 값이 틀렸다(화면 "연결 안 됨")
 * - `NOT_SET` — 메신저는 골랐으나 발송 채널도, 화면에서 넣은 웹훅 주소도, 서버 설정 주소도 없다(화면 "연결 안 됨")
 * - `NO_HISTORY` — 주소나 채널은 있으나 메신저로 보낸 알림이 아직 없다
 * - `CONNECTED` — 마지막으로 보낸 메신저 알림이 성공했고 그 뒤에 실패한 것이 없다
 * - `FAILING` — 마지막 성공 뒤에 다시 보내는 중이거나 포기한 메신저 알림이 있다(화면 "발송 실패 · n일" — 2일 넘으면 주황, 13-278 꼴)
 */
export type MessengerState = 'OFF' | 'NOT_SET' | 'NO_HISTORY' | 'CONNECTED' | 'FAILING'

/** "발송 실패 · n일" 이 주황이 되는 날 수(13-278 외부 연동 줄과 같은 2일) */
export const MESSENGER_FAIL_WARN_DAYS = INTEGRATION_FAIL_WARN_DAYS

/** 메신저 연결 상자. **웹훅 주소는 싣지 않는다** — 비밀이다(03-decisions E-7 · 13-147, 절대 규칙 2). 어디서 온 설정인지와 끝 네 자리만 */
export type MessengerStatusDto = {
  /** 메신저 칸의 값. 서버 설정이면 그 메신저(값이 틀렸으면 NONE) */
  messenger: MessengerChoice
  state: MessengerState
  /** 마지막으로 보낸 메신저 알림의 시각. 한국 시각 'YYYY-MM-DD HH:mm'. 없으면 null. */
  lastSentAt: string | null
  /** 발송 실패가 이어진 날 수(첫 실패 알림을 만든 날부터, 한국 날짜). FAILING 이 아니면 0 */
  failDays: number
  /** failDays 가 2일을 넘었나 — 태그를 주황으로 */
  warn: boolean
  /** 쓰는 설정이 어디서 왔나 — 서버 설정(칸을 잠근다) · 화면에서 넣은 값 · 없음(13-147, 리뷰 R-62) */
  source: WebhookSource
  /** 화면에서 넣은 주소의 끝 네 자리(`…abcd`). 서버 설정 주소 · 없음이면 null */
  tail: string | null
  /** Slack 발송 채널(13-389 · 리뷰 R-326) — 저장했을 때만. 채널 이름(# 제외)과 토큰 끝 네 자리뿐이다 */
  channel: { name: string; tokenTail: string } | null
  /** 서버에 암호화 키가 있어 Slack 토큰을 저장할 수 있는가 — 없으면 화면이 [채널 선택]을 막는다 */
  canSeal: boolean
}

export async function getMessengerStatus(ctx: Ctx, now: Date = new Date()): Promise<MessengerStatusDto> {
  if (!canReadNotifySettings(ctx)) throw new Forbidden()
  const target = await messengerTarget()
  const row = target.source === 'ENV' ? null : await prisma.appSetting.findUnique({ where: { id: 1 }, select: { messenger: true } })
  const messenger: MessengerChoice = target.source === 'ENV' ? (target.kind ?? 'NONE') : (row?.messenger ?? 'SLACK')
  const last = await prisma.notificationLog.findFirst({
    where: { channel: 'SLACK', result: 'SENT', sentAt: { not: null } },
    orderBy: { sentAt: 'desc' },
    select: { sentAt: true },
  })
  const lastAt = last?.sentAt ?? null
  // 다시 보내는 중인 알림은 언제 만들었든 지금 실패하는 중이다. 포기한 알림은 마지막 성공 뒤에 만든 것만 센다.
  const firstFail = await prisma.notificationLog.findFirst({
    where: {
      channel: 'SLACK',
      OR: [
        { result: 'PENDING', retryCount: { gt: 0 } },
        { result: 'FAILED', ...(lastAt ? { createdAt: { gt: lastAt } } : {}) },
      ],
    },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  })
  const state: MessengerState = !target.kind ? 'OFF' : !target.url && !target.channel ? 'NOT_SET' : firstFail ? 'FAILING' : lastAt ? 'CONNECTED' : 'NO_HISTORY'
  const failDays = state === 'FAILING' && firstFail ? daysBetween(kstToday(firstFail.createdAt), kstToday(now)) : 0
  return {
    messenger, state, lastSentAt: lastAt ? kstStamp(lastAt) : null, failDays, warn: integrationWarn(failDays),
    source: target.source, tail: target.source === 'SETTING' ? webhookTail(target.url) : null,
    channel: target.channel ? { name: target.channel.name, tokenTail: target.channel.tokenTail } : null, canSeal: canSeal(),
  }
}

/** 서버 설정이 있으면 화면에서 바꾸지 못한다 — 그것이 먼저라 저장해도 쓰이지 않는다 */
function lockedByEnv(): boolean {
  return Boolean(process.env.MESSENGER_WEBHOOK_URL?.trim() || process.env.SLACK_WEBHOOK_URL?.trim())
}
const ENV_LOCKED = '서버 설정으로 연결되어 있어 변경할 수 없습니다. 화면에서 선택하려면 서버 설정의 MESSENGER_WEBHOOK_URL · SLACK_WEBHOOK_URL 을 지우십시오.'

/**
 * 메신저 칸 저장(`notify` 수정, 03-decisions 13-281, 리뷰 R-234). 바꾸면 **넣어 둔 웹훅 주소를 함께 지운다** — 다른 메신저의 주소라
 * 쓰이지 않고, 남겨 두면 다른 메신저 칸에 끝 네 자리가 보여 헷갈린다. Slack 발송 채널 연결도 함께 지운다(13-389). 기다리는 메신저 알림(`SLACK` 줄)은 그대로 두어 새 메신저로 간다.
 * 저장과 이력(`SETTING_UPDATE` — "메신저 Slack → Microsoft Teams", 주소 값은 남기지 않는다)이 한 트랜잭션이다(절대 규칙 6).
 * 같은 값이면 아무것도 바꾸지 않는다. 시연 환경 · 서버 설정이 있으면 막는다.
 */
export async function saveMessenger(ctx: Ctx, raw: string): Promise<MessengerStatusDto> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  if (demoOn()) throw new Invalid('시연 환경에서는 변경할 수 없습니다.')
  if (lockedByEnv()) throw new Invalid(ENV_LOCKED)
  if (!isMessengerChoice(raw)) throw new Invalid('모르는 메신저입니다.')
  const next = raw
  await prisma.$transaction(async (tx) => {
    const row = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { messenger: true, messengerWebhookUrl: true } })
    if (row.messenger === next) return
    await tx.appSetting.update({ where: { id: 1 }, data: { messenger: next, messengerWebhookUrl: null } })
    const channel = await tx.slackConnection.deleteMany()
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting',
      entityId: 'messenger',
      type: 'SETTING_UPDATE',
      label: `메신저 ${choiceLabel(row.messenger)} → ${choiceLabel(next)}${row.messengerWebhookUrl ? ' · 웹훅 주소 지움' : ''}${channel.count > 0 ? ' · Slack 발송 채널 지움' : ''}`,
      action: 'UPDATE',
      before: { messenger: row.messenger },
      after: { messenger: next },
    })
  })
  log.info({ messenger: next }, '메신저 저장')
  return getMessengerStatus(ctx)
}

function choiceLabel(c: MessengerChoice): string {
  return c === 'NONE' ? '사용 안 함' : MESSENGER_LABEL[c]
}

/**
 * "웹훅 주소" 칸 저장(`notify` 수정, 03-decisions 13-147 · 13-281, 03-flows 17, 리뷰 R-62 · R-234). 앞뒤 공백을 떼고 **선택한 메신저가 받는 꼴**
 * 만 받는다(`parseWebhookUrl`) — 서버가 아무 주소로나 요청을 보내지 않게. 빈 값은 지우기. 사용 안 함 · 서버 설정 · 시연 환경이면 막는다.
 * 저장과 이력(`SETTING_UPDATE` — "웹훅 주소를 바꿨다 · 지웠다", **값은 남기지 않는다**)이 한 트랜잭션이다(절대 규칙 6).
 * 같은 값이면 아무것도 바꾸지 않는다. 주소는 로그 · 오류 글 · 돌려주는 값에 없다(절대 규칙 2 · 9).
 */
export async function saveWebhookUrl(ctx: Ctx, raw: string): Promise<MessengerStatusDto> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  if (demoOn()) throw new Invalid('시연 환경에서는 변경할 수 없습니다.')
  if (lockedByEnv()) throw new Invalid(ENV_LOCKED)
  await prisma.$transaction(async (tx) => {
    // 설정 한 줄은 처음 고칠 때 생긴다(회사 정보 · 공개 범위와 같은 방식)
    const row = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { messenger: true, messengerWebhookUrl: true } })
    if (row.messenger === 'NONE') throw new Invalid('메신저를 먼저 선택하십시오.')
    const url = parseWebhookUrl(row.messenger, raw)
    if (url === 'INVALID') throw new Invalid(`${MESSENGER_LABEL[row.messenger]} 에서 만든 웹훅 주소만 넣을 수 있습니다.`)
    const before = row.messengerWebhookUrl ?? null
    if (before === url) return
    // 발송 경로는 하나다 — 채널을 쓰는 동안 넣은 주소는 쓰이지 않는다(13-389 ⑤)
    if (url && row.messenger === 'SLACK' && (await tx.slackConnection.count()) > 0) {
      throw new Invalid('발송 채널을 사용하고 있어 웹훅 주소를 넣을 수 없습니다. 발송 채널을 먼저 지우십시오.')
    }
    await tx.appSetting.update({ where: { id: 1 }, data: { messengerWebhookUrl: url } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting',
      entityId: 'messengerWebhookUrl',
      type: 'SETTING_UPDATE',
      label: url ? `${MESSENGER_LABEL[row.messenger]} 웹훅 주소를 변경했다` : `${MESSENGER_LABEL[row.messenger]} 웹훅 주소를 삭제했다`,
      action: 'UPDATE',
    })
  })
  log.info({ set: raw.trim() !== '' }, '메신저 웹훅 주소 저장')
  return getMessengerStatus(ctx)
}

/**
 * 테스트 발송 — 고정 문구를 **그 자리에서** 선택한 메신저로 보낸다(`notify` 수정). 이름 · 이메일 · IP 를 넣지 않는다(`messengerTestText`).
 * 알림이 아니므로 `notification_log` · 알림함에 넣지 않는다. 결과는 돌려준 값(성공) 또는 오류(실패)로 화면에 보인다.
 * 로그에는 결과만 남긴다 — 누른 사람의 이름 · 이메일과 웹훅 주소를 남기지 않는다(절대 규칙 9).
 */
export async function sendMessengerTest(ctx: Ctx, send: MessengerSend = postMessenger): Promise<void> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  const target = await messengerTarget()
  if (!target.kind) throw new Invalid('메신저를 사용하지 않도록 되어 있어 보낼 수 없습니다.')
  if (!target.url && !target.channel) throw new Invalid('웹훅 주소가 없어 보낼 수 없습니다. 아래 "웹훅 주소" 칸에 주소를 넣으십시오.')
  const label = MESSENGER_LABEL[target.kind]
  try {
    await send(messengerTestText(inboxUrl()))
  } catch (e) {
    log.warn({ ok: false, messenger: target.kind, ...errFields(e) }, '메신저 테스트 발송 실패')
    // 채널 발송은 원인(앱 미참여 · 권한 부족 · 토큰 폐기)과 다음에 할 일을 알 수 있다(13-389)
    if (e instanceof SlackApiError) throw new Invalid(slackErrorText(e, target.channel?.name))
    throw new Invalid(`${label} 으로 보내지 못했습니다. 웹훅 주소가 맞는지, 서버에서 ${label} 에 닿는지 확인하십시오.`)
  }
  log.info({ ok: true, messenger: target.kind }, '메신저 테스트 발송')
}

/**
 * 한 종류의 메신저 발송을 켜거나 끈다(`notify` 수정, 03-flows 17). 목록은 `app_setting.notifyChannels.slack` 한 곳에 있다(5-2).
 * 저장과 이력(`SETTING_UPDATE`, 전후 목록)이 한 트랜잭션이다(절대 규칙 6). **다음 알림부터** 그 채널로 간다 — 이미 만든 알림의
 * 채널은 바꾸지 않는다. 이미 그 상태면 아무것도 바꾸지 않고 이력도 남기지 않는다.
 */
/** 이상 행위 알림의 메신저 발송은 끌 수도 켤 수도 없다 — 늘 보낸다(13-311). */
const ANOMALY_LOCKED = (kind: NotifyKind) => `"${common.notifyKind[kind]}" 알림은 보안 알림이라 메신저 발송을 변경할 수 없습니다.`

export async function setSlackKind(ctx: Ctx, input: { kind: string; slack: boolean }): Promise<void> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  if (!isNotifyKind(input.kind)) throw new Invalid('모르는 알림 종류입니다.')
  const kind = input.kind
  if (isAnomalyKind(kind)) throw new Invalid(ANOMALY_LOCKED(kind))
  await prisma.$transaction((tx) => writeSlackKinds(tx, ctx, [{ kind, slack: input.slack }]))
}

/**
 * 여러 종류의 메신저 발송을 한 번에 적고, 실제로 바뀐 것이 있으면 `SETTING_UPDATE` 한 줄을 남긴다. **부르는 쪽의 트랜잭션
 * 안에서만** 부른다(절대 규칙 6). 이력 이름은 바뀐 종류만 "분실 신고 켬 · 좌석 초과 끔" 처럼 적는다.
 */
async function writeSlackKinds(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  changes: { kind: NotifyKind; slack: boolean }[],
): Promise<void> {
  const before = await readSlackKinds(tx)
  const changed = changes.filter((c) => before.includes(c.kind) !== c.slack)
  if (changed.length === 0) return
  // 화면의 순서(03-flows 17 의 표)로 적어 둔다 — 전후 비교가 순서 때문에 달라 보이지 않게.
  const after = NOTIFY_KINDS.filter((k) => changed.find((c) => c.kind === k)?.slack ?? before.includes(k))
  const row = await tx.appSetting.findUniqueOrThrow({ where: { id: 1 }, select: { notifyChannels: true } })
  // 다른 채널 칸이 생겨도 지우지 않게 나머지는 그대로 둔다. 모양이 틀렸으면 slack 칸만 새로 적는다.
  const raw = row.notifyChannels
  const channels = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {}
  await tx.appSetting.update({ where: { id: 1 }, data: { notifyChannels: { ...channels, slack: after } } })
  await writeChangeLog(tx, ctx, {
    entity: 'app_setting',
    entityId: 'notifyChannels',
    type: 'SETTING_UPDATE',
    label: `메신저 발송 — ${changed.map((c) => `${common.notifyKind[c.kind]} ${c.slack ? '켬' : '끔'}`).join(' · ')}`,
    action: 'UPDATE',
    before: { slack: before },
    after: { slack: after },
  })
}

/** 관리자 설정 › 알림 · 메신저 의 "저장" 한 번에 보내는 것 — 고친 종류만 담는다(`slack` 은 메신저 발송 켜기 · 끄기). */
export type NotifySettingsInput = {
  receivers: { kind: string; userIds: string[] }[]
  slack: { kind: string; slack: boolean }[]
}

/**
 * 관리자 설정 › 알림 · 메신저 의 **"저장" 한 번**(03-decisions ⑩ S-13, 03-flows 17). 받는 계정 · 메신저 발송을 여러 종류 고친 것을
 * **한 트랜잭션**으로 저장한다 — 한 종류라도 막히면 아무것도 바뀌지 않는다(절대 규칙 6). 바뀐 종류마다
 * `NOTIFICATION_RECEIVER_CHANGE`, 메신저 발송이 바뀌었으면 `SETTING_UPDATE` 한 줄이 남는다. 받는 계정은 **모두 따져 본 뒤에**
 * 트랜잭션을 연다(없는 계정 · 받을 권한이 없는 계정, E-3). 다음 알림부터 새 설정이 적용된다(E-5).
 */
export async function saveNotifySettings(ctx: Ctx, input: NotifySettingsInput): Promise<void> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  const receiverKinds = input.receivers.map((r) => r.kind)
  const slackKinds = input.slack.map((s) => s.kind)
  if (new Set(receiverKinds).size !== receiverKinds.length || new Set(slackKinds).size !== slackKinds.length) {
    throw new Invalid('같은 알림 종류가 두 번 들어 있습니다.')
  }
  const slack: { kind: NotifyKind; slack: boolean }[] = []
  for (const s of input.slack) {
    if (!isNotifyKind(s.kind)) throw new Invalid('모르는 알림 종류입니다.')
    if (isAnomalyKind(s.kind)) throw new Invalid(ANOMALY_LOCKED(s.kind))
    slack.push({ kind: s.kind, slack: s.slack })
  }
  const receivers: CheckedReceivers[] = []
  for (const r of input.receivers) receivers.push(await checkReceivers(r))
  if (receivers.length === 0 && slack.length === 0) return

  await prisma.$transaction(async (tx) => {
    for (const r of receivers) await writeReceivers(tx, ctx, r)
    if (slack.length > 0) await writeSlackKinds(tx, ctx, slack)
  })
}
