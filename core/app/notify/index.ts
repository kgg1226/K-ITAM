// 알림. **기록과 발송을 분리한다** — 외부 발송이 못 가도 시스템 안에는 남아야 한다(05-operations).
//
// 여러 모듈이 알림을 쓰므로 모듈 안에 두지 않는다. 모듈 안에 두면 서로 부르게 되고
// 층 규칙이 깨진다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import { kstDayStart, kstToday, shiftDayYears } from '@/core/domain/day'
import { RECEIVE_AREA, canReceive } from '@/core/domain/auth/policy'
import { linkedUsersByPerson, permsOf } from '@/core/app/access/perms'
import {
  pickReceivers, slackKindsOf, messengerText, sendsToMessenger, type NotifyChannel, type NotifyFallback, type NotifyKind, type NotifyTaskKind,
} from '@/core/domain/notify/kinds'
import { writeSystemChangeLog } from '@/core/app/record/change-log'
import { isAppPath } from '@/core/domain/notify/href'
import { MESSENGER_LABEL, messengerPayload, pickMessenger, type MessengerTarget } from '@/core/domain/notify/messenger'
import { common } from '@/core/locales/ko'
import { postSlackChannel, savedSlackChannel, type SavedSlackChannel } from './slack'
import { lockedUserIds } from '@/core/app/account/locked'

export type NotifyInput = {
  /** 무슨 알림인지. 03-flows 17 의 10종 가운데 하나다 — 목록 밖의 종류는 타입 검사가 막는다. */
  kind: NotifyKind
  /** 한 줄 제목. 알림함 목록에 그대로 나간다. */
  title: string
  /** 본문. 보낸 글 그대로 남는다 — 나중에 다시 조립하지 않는다(02-data-model). */
  body: string
  /** 무엇에 대한 알림인지. 할 일 알림은 끝낼 때 이 값으로 찾는다(`resolveNotices`). 하루치 묶음 알림은 비운다. */
  targetId?: string | null
  /**
   * **누르면 갈 앱 안 경로**(03-decisions 13-29) — 언어 앞머리 없이 `/software/{id}` 처럼. 그 화면을 가진 곳이 적는다.
   * **`null` 은 갈 곳이 없다는 뜻이다** — 받는 사람이 열 화면이 없는 알림(의견 처리, 03-decisions 13-113). 알림함이 링크 없이 펼친다.
   * 앱 안 경로가 아니면(`isAppPath`) 주소만 버리고 알림은 남긴다 — 알림을 잃지 않는 쪽을 고른다(02-data-model).
   * 이동한 화면이 객체 단위 인가를 다시 한다(절대 규칙 7).
   */
  href: string | null
  /**
   * 같은 알림을 두 번 만들지 않기 위한 열쇠. `expiry:2026-11-06` 처럼
   * **작업과 날짜**로 만든다. 이미 있으면 조용히 건너뛴다.
   */
  dedupeKey?: string | null
  /**
   * 받을 사람(임직원 id). 받는 사람을 객체가 정하는 종류만 읽는다 — 할당·해제 요청은 그 소프트웨어의 관리 책임자,
   * 관리 책임 이관 요청은 지정된 사람(03-flows 17, 05-questions U5-4). core 가 사람에게 이어진 로그인 계정을 찾는다.
   */
  toPersonIds?: readonly string[]
  /**
   * 받을 **로그인 계정**(`user.id`). `WRITER` 종류만 읽는다 — 의견을 적은 계정(03-decisions 13-113). 계정이 없어졌으면
   * 최고 관리자 전원이 대신 받는다(`NO_RECEIVER`) — 알림이 아무의 알림함에도 없는 일을 막는다.
   */
  toUserIds?: readonly string[]
  /** 할 일 종류이지만 받는 사람이 할 일이 없는 알림 — 만들 때부터 처리 완료다(공용 계정 책임자 바로 지정, 03-flows 17) */
  resolved?: boolean
}

/**
 * 알림을 남긴다. **항상 성공한다** — 발송은 나중에 스케줄러가 한다.
 *
 * 알림 한 건과 **받는 계정마다의 알림함 줄**을 한 트랜잭션에서 만든다(03-flows 17) — 알림은 있는데
 * 아무의 알림함에도 없는 상태가 생기지 않는다. 받는 계정은 그 종류에 정해진 계정 가운데 지금도 받을 수
 * 있는 권한인 계정에서 그 종류를 끈 사람을 뺀 계정이고, 없으면 최고 관리자 전원이 **대신 받는다** —
 * 왜 대신 받았는지를 알림 한 줄(`fallback`)에 남긴다(03-decisions E-3 · E-4 · 7-4, 05-questions U6-1).
 *
 * 외부 발송과는 한 트랜잭션에 묶지 않는다. 받는 쪽이 느리면 트랜잭션이 그만큼 열려 있고,
 * 발송이 실패하면 기록까지 롤백되어 "알림이 있었다는 사실" 자체가 사라진다.
 *
 * @returns 만들었으면 id, 같은 열쇠가 이미 있으면 `null`(알림함 줄도 만들지 않는다)
 */
export async function notify(input: NotifyInput): Promise<string | null> {
  // 앱 밖으로 나가는 주소는 저장하지 않는다 — 저장 · 그릴 때 두 번 거르는 첫째(03-decisions 13-29). 주소는 로그에 남기지 않는다.
  const href = input.href !== null && isAppPath(input.href) ? input.href : null
  if (href === null && input.href !== null) log.error({ kind: input.kind }, '알림 주소가 앱 안 경로가 아니라 버렸다')
  try {
    return await prisma.$transaction(async (tx) => {
      // 메신저로도 보낼 종류인가 — 목록은 설정 값 한 곳에 있다(5-2). 이상 행위 알림 셋은 끌 수 없어 늘 보낸다(13-311).
      // 메신저를 "사용 안 함" 으로 두면 알림함으로만 간다(13-281).
      const toMessenger = sendsToMessenger(input.kind, await readSlackKinds(tx)) && (await messengerTarget(tx)).kind !== null
      const channel: NotifyChannel = toMessenger ? 'SLACK' : 'SYSTEM'
      // 받는 사람을 먼저 고른다 — 대신 받았는지가 알림 줄에 함께 들어간다.
      const to = await recipientsOf(tx, input)
      const row = await tx.notificationLog.create({
        data: {
          kind: input.kind,
          title: input.title,
          body: input.body,
          targetId: input.targetId ?? null,
          dedupeKey: input.dedupeKey ?? null,
          channel,
          result: 'PENDING',
          nextTryAt: new Date(),
          fallback: to.fallback,
          href,
          ...(input.resolved ? { resolvedAt: new Date() } : {}),
        },
        select: { id: true },
      })
      if (to.users.length > 0) {
        await tx.notificationInbox.createMany({ data: to.users.map((userId) => ({ notificationId: row.id, userId })) })
      }
      return row.id
    })
  } catch (e) {
    // 부분 유니크가 막았으면 이미 같은 알림이 있다는 뜻이다. 정상 경로다.
    if (isDuplicate(e)) {
      log.debug({ kind: input.kind, dedupeKey: input.dedupeKey }, '같은 알림이 이미 있다')
      return null
    }
    throw e
  }
}

/**
 * **할 일이 끝났다** — 그 종류 · 그 대상의 끝나지 않은 알림을 처리 완료로 바꾼다(03-decisions 13-28, 03-flows 17).
 * 일을 끝낸 service 가 **자기 트랜잭션 안에서** 부른다 — 일과 표시가 함께 되거나 함께 되돌아간다(절대 규칙 6).
 * `targetId` 가 null 이면 그 종류의 끝나지 않은 알림 전부다 — 하루치 묶음 알림(초기화 필요 · 실사 조사 대상 ·
 * 보유기간 경과)에만 쓰고, **남은 일이 0일 때만** 부른다. 한 건을 끝냈다고 부르면 남은 일이 숨는다.
 * 화면 표시라 `change_log` 에 남기지 않는다 — 일 자체가 그 모듈의 이력에 남는다(02-data-model).
 * @returns 처리 완료로 바꾼 알림 수
 */
export async function resolveNotices(
  db: Prisma.TransactionClient,
  kind: NotifyTaskKind,
  targetId: string | null,
  now: Date = new Date(),
): Promise<number> {
  const r = await db.notificationLog.updateMany({
    where: { kind, resolvedAt: null, ...(targetId === null ? {} : { targetId }) },
    data: { resolvedAt: now },
  })
  return r.count
}

function isDuplicate(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === 'P2002'
}

type Db = Prisma.TransactionClient | typeof prisma

/**
 * 메신저로도 보낼 종류. `app_setting.notifyChannels.slack` 한 곳에서 읽는다(5-2, 열쇠 이름은 메신저 선택 이전 그대로) — 기본 5종은
 * 마이그레이션이 그 칸의 기본값으로 넣었다. 설정 줄이 아직 없으면 기본값으로 만든다.
 */
export async function readSlackKinds(db: Db = prisma): Promise<NotifyKind[]> {
  const row =
    (await db.appSetting.findUnique({ where: { id: 1 }, select: { notifyChannels: true } })) ??
    (await db.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { notifyChannels: true } }))
  return slackKindsOf(row.notifyChannels)
}

/** 받는 사람과, 최고 관리자가 대신 받았다면 그 이유(`notification_log.fallback`). */
type Recipients = { users: string[]; fallback: NotifyFallback }

/**
 * 이 종류의 알림을 받을 계정(03-flows 17 "누가 받나").
 * 1. 그 종류에 정해진 받는 계정 가운데 **로그인이 차단되지 않았고 지금도 받을 수 있는 권한**인 계정 — 실제 권한(`permsOf`)으로 판정한다
 *    (05-questions X-3). 정한 뒤 권한이 줄었거나 계정이 없어졌으면 건너뛴다.
 * 2. 거기서 **그 종류를 끈 사람**(`notification_mute`)을 뺀다(03-decisions 7-4).
 * 3. 남은 사람이 없으면 최고 관리자 전원이 대신 받는다 — 1 에서 아무도 없었으면 `NO_RECEIVER`, 2 에서 모두 빠졌으면
 *    `ALL_MUTED`. **최고 관리자의 끈 설정은 보지 않는다** — 알림이 사라지는 길을 막는다(E-4, 05-questions U6-1).
 */
export async function receiversOf(db: Db, kind: NotifyKind): Promise<Recipients> {
  const set = await db.notificationReceiver.findMany({ where: { kind }, select: { userId: true } })
  // 퇴사 · 파기 · 삭제로 로그인이 차단된 계정은 건너뛴다 — 알림함을 볼 수 없다(13-467 · 리뷰 R-433)
  const locked = await lockedUserIds(db, set.map((r) => r.userId))
  const open = set.map((r) => r.userId).filter((id) => !locked.has(id))
  let eligible: string[] = []
  if (open.length > 0) {
    const ctxs = await permsOf(db, open)
    eligible = [...ctxs.values()].filter((c) => canReceive(c, kind)).map((c) => c.userId)
  }
  const muted = eligible.length === 0
    ? new Set<string>()
    : new Set((await db.notificationMute.findMany({ where: { kind, userId: { in: eligible } }, select: { userId: true } })).map((m) => m.userId))
  const picked = pickReceivers(eligible, muted)
  return picked.users.length > 0 ? picked : { users: await superadmins(db), fallback: picked.fallback }
}

/** 로그인이 차단되지 않은 최고 관리자 전원(03-flows 17 "누가 받나", 13-467 · 리뷰 R-433) */
async function superadmins(db: Db): Promise<string[]> {
  const locked = [...(await lockedUserIds(db))]
  return (await db.user.findMany({ where: { role: 'SUPERADMIN', id: { notIn: locked } }, select: { id: true }, orderBy: { id: 'asc' } })).map((u) => u.id)
}

/**
 * 이 알림을 받을 계정 — 종류의 규칙(`RECEIVE_AREA`)을 따른다(03-flows 17).
 * - 최고 관리자 전원(`MANAGER_ACTION`) — 받는 계정 설정과 관계없다.
 * - 관리 책임자가 먼저(`ACCOUNT_REQUEST`) — `toPersonIds` 에 이어진 계정이 있으면 그 계정. 없으면(관리 책임자가 없거나,
 *   계정이 없거나, 재직이 아니면) 아래 기본 순서로 넘어간다(05-questions U5-4).
 * - 적은 계정(`FEEDBACK_STATUS`, `WRITER`) — `toUserIds` 의 로그인 계정. 없어졌으면 최고 관리자 전원(`NO_RECEIVER`).
 * - 지정된 사람(`MANAGER_TRANSFER`) — 그 사람의 계정. 지정할 때 자격을 보므로 보통 있다. 그래도 없으면 최고 관리자
 *   전원에게 보내 알림이 아무의 알림함에도 없는 일을 막는다(`NO_RECEIVER`).
 * - 그 밖 — `receiversOf`(끈 알림을 보는 길은 여기 하나다 — 관리 책임자 · 지정된 사람 · 최고 관리자 전원은 끄지 못한다).
 */
async function recipientsOf(db: Db, input: NotifyInput): Promise<Recipients> {
  const rule = RECEIVE_AREA[input.kind]
  if (rule === 'ALL_SUPERADMINS') return { users: await superadmins(db), fallback: 'NONE' }
  if (rule === 'WRITER') {
    const ids = [...new Set(input.toUserIds ?? [])]
    const users = ids.length === 0 ? [] : (await db.user.findMany({ where: { id: { in: ids } }, select: { id: true }, orderBy: { id: 'asc' } })).map((u) => u.id)
    return users.length > 0 ? { users, fallback: 'NONE' } : { users: await superadmins(db), fallback: 'NO_RECEIVER' }
  }
  if (rule === 'TARGET' || (typeof rule === 'object' && 'manager' in rule)) {
    const linked = input.toPersonIds?.length ? await linkedUsersByPerson(db, input.toPersonIds) : new Map<string, string[]>()
    const users = [...new Set([...linked.values()].flat())].sort()
    if (users.length > 0) return { users, fallback: 'NONE' }
    if (rule === 'TARGET') return { users: await superadmins(db), fallback: 'NO_RECEIVER' }
  }
  return receiversOf(db, input.kind)
}

/** 1분 → 5분 → 30분. 네 번째 실패는 포기한다. */
const BACKOFF_MIN = [1, 5, 30]
export const MAX_TRIES = BACKOFF_MIN.length + 1
/** 집은 행을 다른 실행이 다시 집지 못하는 시간. 발송 하나가 이보다 오래 걸리지 않는다. */
const CLAIM_MS = 5 * 60_000

/** 메신저로 글 한 통을 보낸다. 테스트는 이 자리에 받은 글을 모으는 함수를 끼운다. */
export type MessengerSend = (text: string) => Promise<void>

/**
 * 보낼 것을 집어 내보낸다. 스케줄러가 1분마다 부른다.
 *
 * - `SYSTEM` — 보낼 곳이 없다. 알림함에는 만들 때 이미 들어갔으므로 기록으로 끝난다.
 * - `SLACK`(메신저 발송) — **종류별로 묶어 한 통씩** 선택한 메신저로 보낸다. 메신저를 바꿔도 기다리는 줄은 그대로 새 메신저로 간다. 글에는 종류 · 건수 · 알림함 주소만 들어간다(03-decisions 5-2).
 *   그래서 이 함수는 알림의 제목과 본문을 **읽지도 않는다**(아래 `select`). 메일은 보내지 않는다(05-operations "외부 연동").
 *
 * 실패하면 묶음의 행마다 1분 → 5분 → 30분 뒤 다시 보내고, 네 번째 실패는 `FAILED` 로 둔다(05-operations "알림 재시도").
 */
export async function flushNotifications(
  now = new Date(),
  send: MessengerSend = postMessenger,
): Promise<{ sent: number; failed: number }> {
  const rows = await prisma.notificationLog.findMany({
    where: { result: 'PENDING', OR: [{ nextTryAt: null }, { nextTryAt: { lte: now } }] },
    orderBy: { createdAt: 'asc' },
    take: 200,
    select: { id: true, kind: true, channel: true, nextTryAt: true, retryCount: true },
  })

  // **보내기 전에 집는다.** 겹친 다른 실행이 같은 행을 이미 집었으면 건너뛴다 — 보낸 뒤에 상태를
  // 고치는 것으로는 두 번째 발송을 막지 못한다(step-9 Q7). 집은 채 죽으면 CLAIM_MS 뒤 다시 집힌다.
  const groups = new Map<string, typeof rows>()
  for (const r of rows) {
    const claimed = await prisma.notificationLog.updateMany({
      where: { id: r.id, result: 'PENDING', nextTryAt: r.nextTryAt },
      data: { nextTryAt: new Date(now.getTime() + CLAIM_MS) },
    })
    if (claimed.count === 0) continue
    // 메신저는 종류마다 한 통. 그 밖의 채널은 행마다 따로 다룬다.
    const key = r.channel === 'SLACK' ? `SLACK:${r.kind}` : `${r.channel}:${r.id}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }

  let sent = 0
  let failed = 0
  for (const group of groups.values()) {
    const { channel, kind } = group[0]!
    const ids = group.map((r) => r.id)
    try {
      await deliver(channel, kind, group.length, send)
      await prisma.notificationLog.updateMany({
        where: { id: { in: ids }, result: 'PENDING' },
        data: { result: 'SENT', sentAt: now, nextTryAt: null },
      })
      sent += group.length
    } catch (e) {
      let gaveUp = 0
      for (const r of group) {
        const tries = r.retryCount + 1
        const giveUp = tries >= MAX_TRIES
        await prisma.notificationLog.updateMany({
          where: { id: r.id, result: 'PENDING' },
          data: {
            retryCount: tries,
            result: giveUp ? 'FAILED' : 'PENDING',
            nextTryAt: giveUp ? null : new Date(now.getTime() + BACKOFF_MIN[tries - 1]! * 60_000),
          },
        })
        if (giveUp) gaveUp += 1
      }
      failed += gaveUp
      // 본문에 이름·이메일이 들어갈 수 있다. 로그에는 무엇이 실패했는지만 남긴다(규칙 9). 웹훅 주소도 남기지 않는다.
      log.warn({ channel, kind, count: group.length, gaveUp, ...errFields(e) }, '알림 발송 실패')
    }
  }
  return { sent, failed }
}

/**
 * 채널별 발송. `SYSTEM` 은 알림함이 읽는 것으로 끝난다. `SLACK`(메신저) 은 종류 · 건수 · 알림함 주소만 보낸다 —
 * 제목과 본문을 넘겨받는 자리가 없다(`messengerText`).
 */
async function deliver(channel: string, kind: string, count: number, send: MessengerSend): Promise<void> {
  if (channel === 'SYSTEM') return
  if (channel === 'SLACK') return send(messengerText(kindLabel(kind), count, inboxUrl()))
  throw new Error(`아직 붙이지 않은 발송 경로: ${channel}`)
}

/** 종류의 화면 말. 목록 밖의 옛 종류가 남아 있으면 이름 그대로 적는다. */
function kindLabel(kind: string): string {
  return (common.notifyKind as Record<string, string>)[kind] ?? kind
}

/** 알림함 주소. 앱의 공개 주소(`BETTER_AUTH_URL`) 아래 `/ko/notifications` 다. */
export function inboxUrl(): string {
  const base = (process.env.BETTER_AUTH_URL ?? '').replace(/\/+$/, '')
  return `${base}/ko/notifications`
}

/** 메신저가 답을 주지 않을 때 기다리는 시간. 1분 작업이 다음 실행과 겹치지 않게 짧게 둔다. */
const MESSENGER_TIMEOUT_MS = 10_000

/**
 * 지금 쓸 메신저와 웹훅 주소 — **선택은 이 한 곳**(03-decisions 13-147 · 13-281, 리뷰 R-62 · R-234). 서버 설정
 * `MESSENGER_WEBHOOK_URL`(없으면 예전 이름 `SLACK_WEBHOOK_URL`)이 있으면 그것과 `MESSENGER`, 없으면 관리자 설정의 메신저 칸과 웹훅 주소
 * (`app_setting.messenger` · `messengerWebhookUrl`). 알림 만들기 · 발송(`postMessenger`) · 테스트 발송 · 연결 상태가 모두 이것을 부른다.
 * **주소는 비밀이다** — 부르는 쪽은 보내는 데만 쓰고 화면 · 로그 · 오류 글 · 이력에 싣지 않는다(끝 네 자리만 화면에).
 * 운영 경보(`deploy/ops/alert.sh`)는 앱이 멈춰도 가야 하므로 서버 설정만 쓴다 — 여기를 거치지 않는다.
 *
 * **메신저가 Slack 이고 발송 채널을 저장했으면(`channel`) 그 채널이 먼저다** — 서버 설정 웹훅이 있어도 같다(03-decisions 13-389 ⑥,
 * 리뷰 R-326). `source` 는 메신저 · 웹훅 주소가 어디서 왔는지 그대로다.
 */
export async function messengerTarget(db: Db = prisma): Promise<NotifyTarget> {
  const env = { messenger: process.env.MESSENGER, url: process.env.MESSENGER_WEBHOOK_URL, legacyUrl: process.env.SLACK_WEBHOOK_URL }
  const byEnv = Boolean(env.url?.trim() || env.legacyUrl?.trim())
  const row = byEnv ? null : await db.appSetting.findUnique({ where: { id: 1 }, select: { messenger: true, messengerWebhookUrl: true } })
  const target = pickMessenger(env, row ? { messenger: row.messenger, url: row.messengerWebhookUrl } : null)
  return { ...target, channel: target.kind === 'SLACK' ? await savedSlackChannel(db) : null }
}

/** 지금 쓸 메신저와 웹훅 주소, 그리고 Slack 발송 채널(저장했을 때만 — 있으면 웹훅 대신 쓴다) */
export type NotifyTarget = MessengerTarget & { channel: SavedSlackChannel | null }

/** 지금 선택한 메신저의 제품 이름 — 알림함 "메신저 발송" 태그의 title(13-281). 사용 안 함이면 null. 주소는 읽기만 하고 내보내지 않는다 */
export async function messengerLabel(): Promise<string | null> {
  const { kind } = await messengerTarget()
  return kind ? MESSENGER_LABEL[kind] : null
}

/**
 * 선택한 메신저의 웹훅으로 한 통 보낸다. 글 모양만 메신저마다 다르다(`messengerPayload`). **웹훅 주소는 비밀이다** — `messengerTarget` 이
 * 정한 주소로만 보내고(서버 설정이 먼저, backup 과 같은 값 03-decisions E-7 · 13-147), 오류 글에도 담지 않는다(step-9 Q5 · 규칙 9).
 * 주소가 없거나 사용 안 함이면 실패로 다루어 다시 보낸다. Slack 발송 채널을 저장했으면 웹훅 대신 그 채널로 보낸다(`postSlackChannel`) —
 * 채널로 보내지 못해도 웹훅으로 대신 보내지 않는다. 선택하지 않은 채널에 알림이 가지 않게(13-389).
 */
export async function postMessenger(text: string): Promise<void> {
  const { kind, url, channel } = await messengerTarget()
  if (channel) return postSlackChannel(text)
  if (!kind || !url) throw new Error('메신저 웹훅 주소가 없어 보내지 못했다')
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(messengerPayload(kind, text)),
      signal: AbortSignal.timeout(MESSENGER_TIMEOUT_MS),
      // 리디렉션을 따르지 않는다 — 화면에서 넣은 주소는 그 메신저의 호스트만 받지만, 거기서 다른 곳으로 돌려보내도
      // 서버가 따라가 요청을 보내지 않게(리뷰 R-62 security-audit). 세 메신저의 웹훅은 리디렉션 없이 바로 답한다(Teams 는 202)
      redirect: 'error',
    })
  } catch {
    // fetch 의 오류에는 주소가 섞일 수 있다. 원인을 그대로 올리지 않는다.
    throw new Error(`${MESSENGER_LABEL[kind]} 웹훅에 닿지 못했다`)
  }
  if (!res.ok) throw new Error(`${MESSENGER_LABEL[kind]} 웹훅이 ${res.status} 로 답했다`)
}

/** `notification_log` 의 보관 기간(05-operations "보관 기간 정리 작업"). */
const RETAIN_YEARS = 1

/**
 * 보관 기간 정리 — 만든 지 1년이 지난 알림을 한 번에 지우고, 지운 사실을 `change_log` 에 한 줄 남긴다.
 * 본문에 이름·이메일이 들어 있을 수 있다 — 지운 기록이 없으면 파기했다는 것을 보일 수 없다.
 *
 * 이 표는 core 의 것이라(모듈은 `notify()` 로만 쓴다) 여기서 지운다. 기준은 오늘(한국 날짜)에서
 * 1년 전 같은 날의 00:00 이다. 그날 다시 돌면 기준이 같아 지울 것이 없고, 없으면 남기지 않는다.
 * 보내지 못한 채 1년을 넘긴 행은 없다 — 네 번 실패하면 `FAILED` 로 끝난다.
 */
export async function purgeNotifications(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    const r = await tx.notificationLog.deleteMany({ where: { createdAt: { lt: kstDayStart(before) } } })
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'notification_log', entityId: before, type: 'NOTIFICATION_PURGE',
      label: `알림 기록 ${r.count}건 삭제 — ${before} 이전(보관 ${RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}
