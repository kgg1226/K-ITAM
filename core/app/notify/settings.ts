// 관리자 설정 › 알림 · Slack 의 Slack 부분 — 발송 켜기 · 끄기, 연결 상태, 시험 발송(03-flows 17, 05-questions U6-3, 단계 U-6).
// 받는 계정 정하기는 알림함과 함께 ./inbox.ts 에 있다.

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canAssignNotification, canReadNotifySettings } from '@/core/domain/auth/policy'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { kstStamp } from '@/core/domain/day'
import { NOTIFY_KINDS, isNotifyKind, slackTestText } from '@/core/domain/notify/kinds'
import { writeChangeLog } from '@/core/app/record/change-log'
import { common } from '@/core/locales/ko'
import { inboxUrl, postSlack, readSlackKinds, type SlackSend } from './index'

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
  await prisma.$transaction(async (tx) => {
    const before = await readSlackKinds(tx)
    if (before.includes(kind) === input.slack) return
    // 화면의 순서(03-flows 17 의 표)로 적어 둔다 — 전후 비교가 순서 때문에 달라 보이지 않게.
    const after = NOTIFY_KINDS.filter((k) => (k === kind ? input.slack : before.includes(k)))
    const row = await tx.appSetting.findUniqueOrThrow({ where: { id: 1 }, select: { notifyChannels: true } })
    // 다른 채널 칸이 생겨도 지우지 않게 나머지는 그대로 둔다. 모양이 틀렸으면 slack 칸만 새로 적는다.
    const raw = row.notifyChannels
    const channels = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {}
    await tx.appSetting.update({ where: { id: 1 }, data: { notifyChannels: { ...channels, slack: after } } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting',
      entityId: 'notifyChannels',
      type: 'SETTING_UPDATE',
      label: `Slack 발송 — ${common.notifyKind[kind]} ${input.slack ? '켬' : '끔'}`,
      action: 'UPDATE',
      before: { slack: before },
      after: { slack: after },
    })
  })
}
