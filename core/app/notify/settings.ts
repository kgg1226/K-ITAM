// 관리자 설정 › 알림 · Slack — 발송 켜기 · 끄기, 연결 상태, 시험 발송(03-flows 17, 05-questions U6-3, 단계 U-6),
// 받는 계정 · Slack 발송을 한 번에 저장하기(S-13, 단계 U-12h). 받는 계정 따지기 · 적기는 알림함과 함께 ./inbox.ts 에 있다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canAssignNotification, canReadNotifySettings } from '@/core/domain/auth/policy'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { kstStamp } from '@/core/domain/day'
import { NOTIFY_KINDS, isNotifyKind, slackTestText, type NotifyKind } from '@/core/domain/notify/kinds'
import { writeChangeLog } from '@/core/app/record/change-log'
import { common } from '@/core/locales/ko'
import { inboxUrl, postSlack, readSlackKinds, type SlackSend } from './index'
import { checkReceivers, writeReceivers, type CheckedReceivers } from './inbox'

/**
 * Slack 연결 상태(03-flows 17 의 표). **알림 발송 기록만으로** 정한다 — 새 칸을 두지 않는다. 시험 발송은 기록하지 않으므로
 * 여기 들어가지 않는다.
 * - `NOT_SET` — 서버 설정 파일에 웹훅 주소가 없다
 * - `NO_HISTORY` — 주소는 있으나 Slack 으로 보낸 알림이 아직 없다
 * - `CONNECTED` — 마지막으로 보낸 Slack 알림이 성공했고 그 뒤에 실패한 것이 없다
 * - `FAILING` — 마지막 성공 뒤에 다시 보내는 중이거나 포기한 Slack 알림이 있다
 */
export type SlackState = 'NOT_SET' | 'NO_HISTORY' | 'CONNECTED' | 'FAILING'

/** Slack 연결 상자. 웹훅 주소는 싣지 않는다 — 비밀이다(03-decisions E-7). */
export type SlackStatusDto = {
  state: SlackState
  /** 마지막으로 보낸 Slack 알림의 시각. 한국 시각 'YYYY-MM-DD HH:mm'. 없으면 null. */
  lastSentAt: string | null
}

/** 웹훅 주소가 서버 설정에 있는가. 값은 읽어 넘기지 않는다. */
function slackConfigured(): boolean {
  return Boolean(process.env.SLACK_WEBHOOK_URL)
}

export async function getSlackStatus(ctx: Ctx): Promise<SlackStatusDto> {
  if (!canReadNotifySettings(ctx)) throw new Forbidden()
  const last = await prisma.notificationLog.findFirst({
    where: { channel: 'SLACK', result: 'SENT', sentAt: { not: null } },
    orderBy: { sentAt: 'desc' },
    select: { sentAt: true },
  })
  const lastAt = last?.sentAt ?? null
  // 다시 보내는 중인 알림은 언제 만들었든 지금 실패하는 중이다. 포기한 알림은 마지막 성공 뒤에 만든 것만 센다.
  const failing = await prisma.notificationLog.count({
    where: {
      channel: 'SLACK',
      OR: [
        { result: 'PENDING', retryCount: { gt: 0 } },
        { result: 'FAILED', ...(lastAt ? { createdAt: { gt: lastAt } } : {}) },
      ],
    },
  })
  const state: SlackState = !slackConfigured() ? 'NOT_SET' : failing > 0 ? 'FAILING' : lastAt ? 'CONNECTED' : 'NO_HISTORY'
  return { state, lastSentAt: lastAt ? kstStamp(lastAt) : null }
}

/**
 * 시험 발송 — 고정 문구를 **그 자리에서** 보낸다(`notify` 수정). 이름 · 이메일 · IP 를 넣지 않는다(`slackTestText`).
 * 알림이 아니므로 `notification_log` · 알림함에 넣지 않는다. 결과는 돌려준 값(성공) 또는 오류(실패)로 화면에 보인다.
 * 로그에는 결과만 남긴다 — 누른 사람의 이름 · 이메일과 웹훅 주소를 남기지 않는다(절대 규칙 9).
 */
export async function sendSlackTest(ctx: Ctx, send: SlackSend = postSlack): Promise<void> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  if (!slackConfigured()) {
    throw new Invalid('서버 설정 파일에 Slack 웹훅 주소가 없어 보낼 수 없습니다. 서버 관리자에게 웹훅 주소 등록을 요청하십시오.')
  }
  try {
    await send(slackTestText(inboxUrl()))
  } catch {
    log.warn({ ok: false }, 'Slack 시험 발송 실패')
    throw new Invalid('Slack 으로 보내지 못했습니다. 웹훅 주소가 맞는지, 서버에서 Slack 에 닿는지 확인하십시오.')
  }
  log.info({ ok: true }, 'Slack 시험 발송')
}

/**
 * 한 종류의 Slack 발송을 켜거나 끈다(`notify` 수정, 03-flows 17). 목록은 `app_setting.notifyChannels.slack` 한 곳에 있다(5-2).
 * 저장과 이력(`SETTING_UPDATE`, 전후 목록)이 한 트랜잭션이다(절대 규칙 6). **다음 알림부터** 그 채널로 간다 — 이미 만든 알림의
 * 채널은 바꾸지 않는다. 이미 그 상태면 아무것도 바꾸지 않고 이력도 남기지 않는다.
 */
export async function setSlackKind(ctx: Ctx, input: { kind: string; slack: boolean }): Promise<void> {
  if (!canAssignNotification(ctx)) throw new Forbidden()
  if (!isNotifyKind(input.kind)) throw new Invalid('모르는 알림 종류입니다.')
  const kind = input.kind
  await prisma.$transaction((tx) => writeSlackKinds(tx, ctx, [{ kind, slack: input.slack }]))
}

/**
 * 여러 종류의 Slack 발송을 한 번에 적고, 실제로 바뀐 것이 있으면 `SETTING_UPDATE` 한 줄을 남긴다. **부르는 쪽의 트랜잭션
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
    label: `Slack 발송 — ${changed.map((c) => `${common.notifyKind[c.kind]} ${c.slack ? '켬' : '끔'}`).join(' · ')}`,
    action: 'UPDATE',
    before: { slack: before },
    after: { slack: after },
  })
}

/** 관리자 설정 › 알림 · Slack 의 "저장" 한 번에 보내는 것 — 고친 종류만 담는다. */
export type NotifySettingsInput = {
  receivers: { kind: string; userIds: string[] }[]
  slack: { kind: string; slack: boolean }[]
}

/**
 * 관리자 설정 › 알림 · Slack 의 **"저장" 한 번**(03-decisions ⑩ S-13, 03-flows 17). 받는 계정 · Slack 발송을 여러 종류 고친 것을
 * **한 트랜잭션**으로 저장한다 — 한 종류라도 막히면 아무것도 바뀌지 않는다(절대 규칙 6). 바뀐 종류마다
 * `NOTIFICATION_RECEIVER_CHANGE`, Slack 발송이 바뀌었으면 `SETTING_UPDATE` 한 줄이 남는다. 받는 계정은 **모두 따져 본 뒤에**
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
