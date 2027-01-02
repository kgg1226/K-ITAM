// 알림함과 받는 계정 정하기(03-flows 17, 2026-11-19 03-decisions E-1~E-6).
//
// 알림 표는 core 의 것이라(모듈은 notify() 로만 쓴다) 알림함도 여기 둔다. 화면은 app/[locale]/notifications.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  RECEIVE_AREA, canAssignNotification, canReadInbox, canReadNotifySettings, canReceive, isAssignableKind,
} from '@/core/domain/auth/policy'
import { permsOf } from '@/core/app/access/perms'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { kstStamp } from '@/core/domain/day'
import {
  NOTIFY_INFO_KINDS, NOTIFY_KINDS, isAnomalyKind, isNotifyFallback, isNotifyKind, isTaskKind, sendsToMessenger, type NotifyFallback, type NotifyKind,
} from '@/core/domain/notify/kinds'
import { isAppPath } from '@/core/domain/notify/href'
import { listAccountLabels } from '@/core/app/account/names'
import { writeChangeLog } from '@/core/app/record/change-log'
import { AREA_LABEL, LEVEL_LABEL, ROLE_LABEL, common } from '@/core/locales/ko'
import { readSlackKinds } from './index'
import { lockedUserIds } from '@/core/app/account/locked'

/** 알림함 한 줄. 서버가 화면에 보내는 칸은 이것뿐이다(절대 규칙 2). */
export type InboxItemDto = {
  /** 알림함 줄의 id. 읽음 표시에 쓴다. */
  id: string
  kind: string
  title: string
  body: string
  /** 받은 시각. 한국 시각 'YYYY-MM-DD HH:mm'. */
  receivedAt: string
  read: boolean
  /** 메신저로도 알린 종류인가. 화면에 "메신저 발송" 태그를 단다(13-281). */
  slack: boolean
  /** 최고 관리자가 대신 받았는지(03-flows 17, 05-questions U6-1). `NONE` 이 아니면 화면이 "대신 받음" 꼬리표를 단다. */
  fallback: NotifyFallback
  /**
   * 누르면 갈 앱 안 경로(언어 앞머리 없이, 03-decisions 13-29). 앱 안 경로가 아니거나 예전 알림이면 null — 화면이 펼쳐 읽게
   * 그린다. 화면이 그릴 때 한 번 더 거른다(`inboxHref`).
   */
  href: string | null
  /** 할 일이 끝났는가(`notification_log.resolvedAt`, 03-decisions 13-28). 화면이 "처리 완료" 꼬리표를 단다. */
  resolved: boolean
}

export type InboxDto = {
  items: InboxItemDto[]
  /** 지금 안 읽은 내 알림 수(거르기와 상관없이). */
  unread: number
}

/** 한 화면에 보이는 줄 수. 넘으면 오래된 것부터 잘린다 — 안 읽은 것만 거르면 다 볼 수 있다. */
const INBOX_TAKE = 200

function requireInbox(ctx: Ctx) {
  if (!canReadInbox(ctx)) throw new Forbidden()
}

/**
 * 나에게 온 알림. **늘 `ctx.userId` 로 좁힌다** — 다른 사람의 알림함은 읽지 못한다(절대 규칙 7 조회).
 */
/**
 * 알림함 필터 버튼의 건수(03-decisions 13-5) — 전체 · 안 읽음. **목록과 같은 조건**(자기 줄 · 고른 종류)으로 센다.
 * 머리의 "안 읽음 n" 은 종류와 무관한 전체 수라 `listInbox` 의 `unread` 를 그대로 쓴다.
 */
/**
 * **처리 완료**(03-decisions 13-28, 03-flows 17) — 일이 끝난 알림 + 읽은 알리기 종류 + 읽은 예전 할 일 알림(`href` 가 없는 —
 * 끝났는지 모른다). 알림함 줄(받는 사람마다)에 거는 조건이라 읽음은 그 사람의 것이다. 목록 · 건수가 같은 것을 쓴다.
 */
const DONE_WHERE: Prisma.NotificationInboxWhereInput = {
  OR: [
    { notification: { resolvedAt: { not: null } } },
    { readAt: { not: null }, notification: { kind: { in: [...NOTIFY_INFO_KINDS] } } },
    { readAt: { not: null }, notification: { href: null } },
  ],
}

/** 종류 거르기 — 하나(`kind`) 또는 여럿(`kinds`, R-36 — 한 알림은 종류가 하나라 늘 OR). 목록 · 건수가 같은 것을 쓴다 */
function kindWhere(f: { kind?: NotifyKind; kinds?: NotifyKind[] }) {
  if (f.kind) return { notification: { kind: f.kind } }
  return f.kinds?.length ? { notification: { kind: { in: f.kinds } } } : {}
}

export async function countInbox(
  ctx: Ctx, f: { kind?: NotifyKind; kinds?: NotifyKind[] } = {},
): Promise<{ total: number; unread: number; done: number }> {
  requireInbox(ctx)
  const where = { userId: ctx.userId, ...kindWhere(f) }
  const [total, unread, done] = await Promise.all([
    prisma.notificationInbox.count({ where }),
    prisma.notificationInbox.count({ where: { ...where, readAt: null } }),
    prisma.notificationInbox.count({ where: { ...where, AND: [DONE_WHERE] } }),
  ])
  return { total, unread, done }
}

export async function listInbox(
  ctx: Ctx,
  /** `unreadOnly` — 안 읽음 탭, `doneOnly` — 처리 완료 탭(03-decisions ⑩ S-10 · 13-28). 둘 다 없으면 전체 */
  f: { unreadOnly?: boolean; doneOnly?: boolean; kind?: NotifyKind; kinds?: NotifyKind[] } = {},
): Promise<InboxDto> {
  requireInbox(ctx)
  const [rows, unread] = await Promise.all([
    prisma.notificationInbox.findMany({
      where: {
        userId: ctx.userId,
        ...(f.unreadOnly ? { readAt: null } : {}),
        ...kindWhere(f),
        ...(f.doneOnly ? { AND: [DONE_WHERE] } : {}),
      },
      select: {
        id: true,
        readAt: true,
        createdAt: true,
        notification: {
          select: { kind: true, title: true, body: true, channel: true, fallback: true, href: true, resolvedAt: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: INBOX_TAKE,
    }),
    prisma.notificationInbox.count({ where: { userId: ctx.userId, readAt: null } }),
  ])
  return {
    items: rows.map((r) => ({
      id: r.id,
      kind: r.notification.kind,
      title: r.notification.title,
      body: r.notification.body,
      receivedAt: kstStamp(r.createdAt),
      read: r.readAt !== null,
      slack: r.notification.channel === 'SLACK',
      fallback: isNotifyFallback(r.notification.fallback) ? r.notification.fallback : 'NONE',
      // 저장 때 거른 값이라도 다시 거른다 — 그릴 때 거르는 둘째(03-decisions 13-29)
      href: isAppPath(r.notification.href) ? r.notification.href : null,
      resolved: isTaskKind(r.notification.kind) && r.notification.resolvedAt !== null,
    })),
    unread,
  }
}

/** 종 버튼 팝업의 한 줄 — 종류 · 제목 · 받은 시각(05-questions U1-6). 본문은 싣지 않는다. */
export type BellItemDto = { id: string; kindLabel: string; title: string; receivedAt: string; read: boolean }

export type BellDto = {
  /** 최근 알림. 최신순으로 `BELL_TAKE` 건까지. */
  items: BellItemDto[]
  /** 지금 안 읽은 내 알림 수. 화면이 99 를 넘으면 "99+" 로 적는다. */
  unread: number
}

/** 종 버튼 팝업에 보이는 줄 수(05-questions U1-6). */
export const BELL_TAKE = 5

/**
 * 우상단 종 버튼의 최근 알림과 안 읽은 수. **늘 `ctx.userId` 로 좁힌다**(절대 규칙 7 조회).
 * 팝업은 읽음 처리를 하지 않는다 — 줄을 누르면 알림함으로 간다(05-questions U1-6).
 */
export async function bellOf(ctx: Ctx): Promise<BellDto> {
  requireInbox(ctx)
  const [rows, unread] = await Promise.all([
    prisma.notificationInbox.findMany({
      where: { userId: ctx.userId },
      select: { id: true, readAt: true, createdAt: true, notification: { select: { kind: true, title: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: BELL_TAKE,
    }),
    prisma.notificationInbox.count({ where: { userId: ctx.userId, readAt: null } }),
  ])
  return {
    items: rows.map((r) => ({
      id: r.id,
      kindLabel: isNotifyKind(r.notification.kind) ? common.notifyKind[r.notification.kind] : r.notification.kind,
      title: r.notification.title,
      receivedAt: kstStamp(r.createdAt),
      read: r.readAt !== null,
    })),
    unread,
  }
}

/**
 * 읽음으로 표시한다(E-2). 고른 줄, 또는 안 읽은 내 줄 전부. **늘 `ctx.userId` 로 좁힌다** — 남의 줄 id 를
 * 보내도 고쳐지지 않는다(절대 규칙 7 수정). 읽음은 그 사람의 표시라 change_log 에 남기지 않는다(03-flows 17).
 *
 * @returns 이번에 읽음이 된 줄 수. 이미 읽은 줄은 세지 않는다.
 */
export async function markInboxRead(
  ctx: Ctx,
  input: { ids: string[] } | { all: true },
  now = new Date(),
): Promise<{ marked: number }> {
  requireInbox(ctx)
  const only = 'ids' in input ? { id: { in: [...new Set(input.ids)] } } : {}
  const r = await prisma.notificationInbox.updateMany({
    where: { userId: ctx.userId, readAt: null, ...only },
    data: { readAt: now },
  })
  return { marked: r.count }
}

// ── 받는 계정 정하기 — 관리자 설정 › 알림 · 메신저(`notify`, 단계 U-6) ─────────────────

/** 받는 계정 정하기 표의 한 줄 — 알림 종류 하나. */
export type ReceiverRowDto = {
  kind: NotifyKind
  /** 메신저로도 보내는 종류인가 — 설정 값 `notifyChannels.slack` 에 있거나 끌 수 없는 이상 행위 알림(`sendsToMessenger`). */
  slack: boolean
  /** 메신저 발송을 변경할 수 없는가 — 이상 행위 알림 셋(13-311). 스위치를 켠 채로 잠근다. */
  slackLocked: boolean
  /**
   * 수신 계정이 고정된 종류인가 — 최고 관리자 전원에게 가는 5종(13-391 · 리뷰 R-333). 표 맨 아래 구분선 뒤에 두고
   * 받는 계정 칸은 "최고 관리자 전원" 만 보인다(고를 거리 · 변경 버튼 없음). 메신저 발송만 이 표에서 변경한다.
   */
  fixed: boolean
  /** 이 종류를 받을 수 있는 권한(E-3) — "분실 판정 수정" · "최고 관리자" 처럼 화면에 그대로 적는다. */
  need: string
  /**
   * 소프트웨어별 관리 책임자가 먼저 받는 종류인가(할당 · 해제 요청, 05-questions U6-2) — 이 리스트는 관리 책임자가 없는
   * 소프트웨어의 요청만 받는다. 화면이 줄 아래에 그 규칙을 한 줄로 적는다(정본 Ex15 "소프트웨어별 관리 책임자").
   */
  managerFirst: boolean
  /**
   * 고를 수 있는 계정 — 받을 수 있는 권한이 있는 계정만. 화면에는 "이름 (이메일)" 로 보인다.
   * **`notify` 수정 권한이 있을 때만** 싣는다 — 조회만 가능한 사람은 정해진 계정(`receivers`)만 본다.
   */
  candidates: { userId: string; label: string }[]
  /** 지금 정해진 받는 계정. 비어 있으면 최고 관리자 전원이 받는다(E-4). */
  receiverIds: string[]
  /** 지금 정해진 받는 계정의 화면 이름("이름 (이메일)"). 조회만 가능한 사람에게도 보인다. */
  receivers: { userId: string; label: string }[]
}

function requireAssign(ctx: Ctx) {
  if (!canAssignNotification(ctx)) throw new Forbidden()
}

function requireReadSettings(ctx: Ctx) {
  if (!canReadNotifySettings(ctx)) throw new Forbidden()
}

/**
 * 받을 수 있는 권한을 화면의 말로. 관리 책임자가 먼저 받는 종류는 그 말을 앞에 붙인다(03-flows 17 — 이 목록은
 * 관리 책임자가 없는 소프트웨어의 요청을 받는다, 05-questions U6-2).
 */
function needLabel(kind: NotifyKind): string {
  const need = RECEIVE_AREA[kind]
  if (need === 'SUPERADMIN' || need === 'ALL_SUPERADMINS') return ROLE_LABEL.SUPERADMIN
  if (need === 'TARGET') return '지정된 사람'
  if (need === 'WRITER') return '작성자'
  const area = `${AREA_LABEL[need.area]} ${LEVEL_LABEL[need.level]}`
  return 'manager' in need ? `관리 책임자 → 없으면 ${area}` : area
}

/** 관리 책임자가 먼저 받는 종류인가(05-questions U6-2) */
function managerFirst(kind: NotifyKind): boolean {
  const need = RECEIVE_AREA[kind]
  return typeof need === 'object' && 'manager' in need
}

/**
 * 어떤 알림이든 받을 수 있는 계정의 후보 — 최고 관리자와 받은 권한이 하나라도 있는 계정. 아무 권한도 없는 일반 임직원은
 * 어떤 알림도 받지 않으므로(E-3) 고를 거리에도 올리지 않는다. 실제 권한은 `permsOf` 로 읽는다(05-questions X-3).
 */
async function receiverCandidates(): Promise<Ctx[]> {
  const [supers, members, grants] = await Promise.all([
    prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } }),
    prisma.userPermGroup.findMany({ select: { userId: true }, distinct: ['userId'] }),
    prisma.userPermGrant.findMany({ select: { userId: true }, distinct: ['userId'] }),
  ])
  // 로그인이 차단된 계정은 고를 거리에 올리지 않는다(13-467 · 리뷰 R-433)
  const locked = await lockedUserIds(prisma)
  const ids = [...new Set([...supers.map((u) => u.id), ...members.map((m) => m.userId), ...grants.map((g) => g.userId)])].filter((id) => !locked.has(id))
  return [...(await permsOf(prisma, ids)).values()]
}

/**
 * 받는 계정 정하기 표 — 17종(13-391 · 리뷰 R-333). 고를 수 있는 12종(03-flows 17 의 순서) 뒤에 수신 계정이 고정된 5종(최고 관리자 전원)을
 * 둔다 — 메신저 발송은 이 표에서만 변경하므로 그 5종도 줄이 있어야 한다. 지정된 사람 · 적은 사람에게 가는 종류는 개인 알림이라 없다.
 * `notify` 조회면 열고, 고를 거리(`candidates`)는 수정 권한이 있을 때만 싣는다.
 */
export async function listReceiverRows(ctx: Ctx): Promise<ReceiverRowDto[]> {
  requireReadSettings(ctx)
  const edit = canAssignNotification(ctx)
  const [people, all, slack, locked] = await Promise.all([
    edit ? receiverCandidates() : Promise.resolve([] as Ctx[]),
    prisma.notificationReceiver.findMany({ select: { kind: true, userId: true } }),
    readSlackKinds(),
    lockedUserIds(prisma),
  ])
  // 차단된 계정의 지정은 표에 보이지 않는다 — 저장해도 유지되고 퇴사를 취소하면 다시 받는다(13-467 · 리뷰 R-433, `writeReceivers`)
  const set = all.filter((r) => !locked.has(r.userId))
  const labels = await listAccountLabels([...new Set([...people.map((c) => c.userId), ...set.map((r) => r.userId)])])
  const named = people
    .map((c) => ({ ctx: c, label: labels.get(c.userId) ?? c.userId }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ko'))

  const fixed = NOTIFY_KINDS.filter((k) => RECEIVE_AREA[k] === 'ALL_SUPERADMINS')
  const assignable = NOTIFY_KINDS.filter(isAssignableKind).map((kind) => {
    const mine = set.filter((r) => r.kind === kind).map((r) => r.userId)
    return {
      kind,
      slack: sendsToMessenger(kind, slack),
      slackLocked: isAnomalyKind(kind),
      fixed: false,
      need: needLabel(kind),
      managerFirst: managerFirst(kind),
      candidates: named.filter((p) => canReceive(p.ctx, kind)).map((p) => ({ userId: p.ctx.userId, label: p.label })),
      receiverIds: mine,
      receivers: mine
        .map((userId) => ({ userId, label: labels.get(userId) ?? userId }))
        .sort((a, b) => a.label.localeCompare(b.label, 'ko')),
    }
  })
  return [
    ...assignable,
    ...fixed.map((kind) => ({
      kind, slack: sendsToMessenger(kind, slack), slackLocked: isAnomalyKind(kind), fixed: true,
      need: needLabel(kind), managerFirst: false, candidates: [], receiverIds: [], receivers: [],
    })),
  ]
}

/** 저장 전에 따져 본 한 종류의 받는 계정 — `checkReceivers` 만 만든다. */
export type CheckedReceivers = { kind: NotifyKind; ids: string[] }

/**
 * 한 종류의 받는 계정을 저장 전에 따져 본다 — 모르는 종류 · 정해진 종류 · 없는 계정 · 받을 권한이 없는 계정(E-3)을 막는다.
 * 쓰지 않는다. 여러 종류를 한 번에 저장할 때(관리자 설정 › 알림, S-13) 모두 따져 본 뒤에 트랜잭션을 연다.
 */
export async function checkReceivers(input: { kind: string; userIds: string[] }): Promise<CheckedReceivers> {
  if (!isNotifyKind(input.kind)) throw new Invalid('모르는 알림 종류입니다.')
  const kind = input.kind
  if (!isAssignableKind(kind)) throw new Invalid(`"${common.notifyKind[kind]}" 알림은 받는 사람이 정해져 있어 선택할 수 없습니다.`)
  const ids = [...new Set(input.userIds)]

  // 로그인이 차단된 계정을 새로 지정할 수 없다. 이미 지정된 차단 계정은 `writeReceivers` 가 그대로 둔다(13-467 · 리뷰 R-433)
  if ((await lockedUserIds(prisma, ids)).size > 0) throw new Invalid('로그인이 차단된 계정은 수신 계정으로 지정할 수 없습니다.')
  const ctxs = await permsOf(prisma, ids)
  if (ctxs.size !== ids.length) throw new Invalid('없는 계정이 들어 있습니다.')
  const refused = [...ctxs.values()].filter((c) => !canReceive(c, kind))
  if (refused.length > 0) {
    const labels = await listAccountLabels(refused.map((c) => c.userId))
    throw new Invalid(
      `"${common.notifyKind[kind]}" 알림을 볼 권한이 없어 받을 수 없는 계정이 있습니다 — ${refused.map((c) => labels.get(c.userId) ?? c.userId).join(', ')}.`,
    )
  }
  return { kind, ids }
}

/**
 * 따져 본 한 종류의 받는 계정을 적고 이력(`NOTIFICATION_RECEIVER_CHANGE`)을 남긴다. **부르는 쪽의 트랜잭션 안에서만** 부른다
 * (절대 규칙 6 — 저장과 이력이 같은 경계). 지금과 같으면 아무것도 적지 않는다 — 바뀌지 않은 종류가 이력에 남지 않게.
 */
export async function writeReceivers(tx: Prisma.TransactionClient, ctx: Ctx, input: CheckedReceivers): Promise<void> {
  const { kind } = input
  const before = (await tx.notificationReceiver.findMany({ where: { kind }, select: { userId: true } }))
    .map((r) => r.userId)
    .sort()
  // 화면에 없는 차단 계정의 지정은 남긴다 — 퇴사를 취소하면 그대로 받는다(13-467 · 리뷰 R-433)
  const kept = [...(await lockedUserIds(tx, before))]
  const ids = [...new Set([...input.ids, ...kept])]
  const after = [...ids].sort()
  if (before.join() === after.join()) return
  await tx.notificationReceiver.deleteMany({ where: { kind, userId: { notIn: ids } } })
  const added = ids.filter((id) => !before.includes(id))
  if (added.length > 0) {
    await tx.notificationReceiver.createMany({ data: added.map((userId) => ({ kind, userId, assignedBy: ctx.userId })) })
  }
  await writeChangeLog(tx, ctx, {
    entity: 'notification_receiver',
    entityId: kind,
    type: 'NOTIFICATION_RECEIVER_CHANGE',
    label: common.notifyKind[kind],
    action: 'UPDATE',
    before: { userIds: before },
    after: { userIds: after },
  })
}

/**
 * 한 종류의 받는 계정을 바꾼다. **다음 알림부터** 새 계정이 받는다 — 이미 알림함에 들어간 줄은 그대로다(E-5).
 *
 * 받을 수 있는 역할이 아닌 계정은 막는다(E-3). 저장과 이력(`NOTIFICATION_RECEIVER_CHANGE`)이 한 트랜잭션이다
 * (절대 규칙 6). 빈 목록이면 그 종류는 시스템 운영자 전원이 받는다(E-4). 화면은 여러 종류를 한 번에 저장한다
 * (`saveNotifySettings`, S-13) — 이 함수는 한 종류만 바꾸는 자리(테스트 · 시드)에 남는다.
 */
export async function setReceivers(ctx: Ctx, input: { kind: string; userIds: string[] }): Promise<void> {
  requireAssign(ctx)
  const checked = await checkReceivers(input)
  await prisma.$transaction((tx) => writeReceivers(tx, ctx, checked))
}
