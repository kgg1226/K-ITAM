// 일반 설정 — 본인에게만 적용되는 설정(screens.md "일반 설정", 02-data-model notification_mute · user_pref, 단계 U-6).
// 화면 테마는 쿠키에 있다(core/domain/theme). 여기는 받을 알림 끄기와 닫아 둔 화면 안내다.
//
// **늘 `ctx.userId` 로 좁힌다** — 남의 설정을 읽거나 고치는 길이 없다(절대 규칙 7). 개인의 표시라 change_log 에 남기지 않는다.

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { RECEIVE_AREA, canReceive, isSuperadmin } from '@/core/domain/auth/policy'
import { Invalid } from '@/core/domain/errors'
import { NOTIFY_KINDS, isAnomalyKind, isNotifyKind, sendsToMessenger, type NotifyKind } from '@/core/domain/notify/kinds'
import { permsOf } from '@/core/app/access/perms'
import { common } from '@/core/locales/ko'
import { readSlackKinds } from '@/core/app/notify'

/**
 * 왜 받는가(screens.md "받을 알림" 의 꼬리표).
 * - `RECEIVER` — 수신 계정으로 지정되었다. **끌 수 있다.**
 * - `MANAGER` — 소프트웨어의 관리 책임자라 그 요청을 받는다. 끌 수 없다.
 * - `SUPERADMIN` — 최고 관리자 전원에게 가는 종류이거나, 받을 수 있는 수신 계정이 없어 최고 관리자가 받는다(E-4). 끌 수 없다.
 */
export type ReceiveReason = 'RECEIVER' | 'MANAGER' | 'SUPERADMIN'

export type MyNotifyRowDto = {
  kind: NotifyKind
  label: string
  /** 메신저로도 가는 종류인가(13-281). */
  slack: boolean
  /** 메신저 발송을 끌 수 없는가 — 이상 행위 알림 셋(13-311). 스위치를 켠 채로 잠근다. */
  slackLocked: boolean
  reasons: ReceiveReason[]
  /** 관리 책임자로 받으면 맡은 소프트웨어 요약 — "Slack 외 1건". 아니면 null. */
  managerOf: string | null
  /** 수신 계정으로 받는 길이 있어 끌 수 있는가. */
  canMute: boolean
  /** 지금 꺼 두었는가(끌 수 있는 줄만 참이 된다). */
  muted: boolean
}

/** 맡은 소프트웨어 요약 — 첫 이름과 나머지 건수. */
function managerSummary(names: readonly string[]): string | null {
  if (names.length === 0) return null
  return names.length === 1 ? names[0]! : `${names[0]} 외 ${names.length - 1}건`
}

/**
 * 내가 받는 알림 — **수신 계정으로 지정되었거나, 관리 책임자 · 최고 관리자여서 받는 종류만**(screens.md). 03-flows 17 의 순서.
 *
 * `managedSoftware` 는 내가 관리 책임자로 맡은 소프트웨어의 이름이다. 소프트웨어는 `account` 모듈의 표라 core 가 직접 읽지 않고,
 * 화면이 core 의 `managedByOf` 로 받아 넘긴다(04-architecture "모듈이 core 에 맡기는 것").
 */
export async function listMyNotifications(ctx: Ctx, managedSoftware: readonly string[] = []): Promise<MyNotifyRowDto[]> {
  const [mine, all, mutes, slack] = await Promise.all([
    prisma.notificationReceiver.findMany({ where: { userId: ctx.userId }, select: { kind: true } }),
    prisma.notificationReceiver.findMany({ select: { kind: true, userId: true } }),
    prisma.notificationMute.findMany({ where: { userId: ctx.userId }, select: { kind: true } }),
    readSlackKinds(),
  ])
  const designated = new Set(mine.map((r) => r.kind))
  const muted = new Set(mutes.map((m) => m.kind))
  const superadmin = isSuperadmin(ctx)

  // 받을 수 있는 수신 계정이 하나도 없는 종류 — 그 종류는 최고 관리자가 받는다(E-4). 최고 관리자에게만 필요하다.
  const covered = new Set<string>()
  if (superadmin && all.length > 0) {
    const ctxs = await permsOf(prisma, [...new Set(all.map((r) => r.userId))])
    for (const r of all) {
      const c = ctxs.get(r.userId)
      if (c && isNotifyKind(r.kind) && canReceive(c, r.kind)) covered.add(r.kind)
    }
  }

  const rows: MyNotifyRowDto[] = []
  for (const kind of NOTIFY_KINDS) {
    const rule = RECEIVE_AREA[kind]
    const reasons: ReceiveReason[] = []
    if (designated.has(kind) && canReceive(ctx, kind)) reasons.push('RECEIVER')
    const managerOf = typeof rule === 'object' && 'manager' in rule ? managerSummary(managedSoftware) : null
    if (managerOf) reasons.push('MANAGER')
    if (superadmin && (rule === 'ALL_SUPERADMINS' || (rule !== 'TARGET' && rule !== 'WRITER' && !covered.has(kind)))) reasons.push('SUPERADMIN')
    if (reasons.length === 0) continue
    const canMute = reasons.includes('RECEIVER')
    rows.push({
      kind,
      label: common.notifyKind[kind],
      slack: sendsToMessenger(kind, slack),
      slackLocked: isAnomalyKind(kind),
      reasons,
      managerOf,
      canMute,
      muted: canMute && muted.has(kind),
    })
  }
  return rows
}

/**
 * 받을 알림을 끄거나 켠다. **수신 계정으로 지정되어 받는 종류만 끈다** — 관리 책임자 · 최고 관리자로 받는 길은 끄지 못한다
 * (03-decisions 7-4). 모두 끄면 최고 관리자가 대신 받는다(03-flows 17). 켜기(줄 지우기)는 언제나 된다.
 */
export async function setNotificationMute(ctx: Ctx, input: { kind: string; muted: boolean }): Promise<void> {
  if (!isNotifyKind(input.kind)) throw new Invalid('모르는 알림 종류입니다.')
  const kind = input.kind
  if (!input.muted) {
    await prisma.notificationMute.deleteMany({ where: { userId: ctx.userId, kind } })
    return
  }
  const designated = await prisma.notificationReceiver.findUnique({
    where: { kind_userId: { kind, userId: ctx.userId } },
    select: { kind: true },
  })
  if (!designated || !canReceive(ctx, kind)) {
    throw new Invalid(`"${common.notifyKind[kind]}" 알림은 수신 계정으로 지정되어 받는 알림이 아니라 끌 수 없습니다.`)
  }
  await prisma.notificationMute.upsert({
    where: { userId_kind: { userId: ctx.userId, kind } },
    create: { userId: ctx.userId, kind },
    update: {},
  })
}

// ── 화면 안내(03-decisions U-23, rulebook 04-ui "펼침 · 팝업") ─────────────────

/** 안내 열쇠 — 화면 이름처럼 짧은 영문 소문자(예: `attributes`). 모듈이 core 를 고치지 않고 안내를 더할 수 있게 모양만 본다. */
const GUIDE_KEY = /^[a-z][a-z0-9-]{1,39}$/
/** 한 사람이 닫아 둘 수 있는 안내의 수. 열쇠 모양만 보므로 끝없이 쌓이지 않게 막는다. */
const GUIDE_MAX = 50

/**
 * 대시보드의 IP 제한 안내 띠(03-flows 2 "설정 권유", 03-decisions ⑩ S-14). "표시하지 않기" 는 이 열쇠를 닫아 둔 목록에 넣는다
 * — 새 칸 없음. 일반 설정 › 화면 안내의 "IP 제한 안내" 스위치가 따로 켜고 끄므로, "닫아 둔 안내 n개" · "모두 다시 보기" 에는 세지 않는다.
 */
export const IP_GUIDE = 'ip-restriction'

/** 내가 닫아 둔 안내(스위치로 다루는 `IP_GUIDE` 포함). */
export async function dismissedGuidesOf(ctx: Ctx): Promise<string[]> {
  const row = await prisma.userPref.findUnique({ where: { userId: ctx.userId }, select: { dismissedGuides: true } })
  return row?.dismissedGuides ?? []
}

/** "닫아 둔 안내 n개" 에 세는 것 — 화면 안 안내 상자들. 스위치로 다루는 IP 제한 안내는 뺀다. */
export function boxGuides(dismissed: readonly string[]): string[] {
  return dismissed.filter((k) => k !== IP_GUIDE)
}

/** 안내를 닫는다("다시 보지 않기"). 이미 닫았으면 그대로다. */
export async function dismissGuide(ctx: Ctx, input: { key: string }): Promise<void> {
  if (!GUIDE_KEY.test(input.key)) throw new Invalid('모르는 화면 안내입니다.')
  const now = await dismissedGuidesOf(ctx)
  if (now.includes(input.key)) return
  if (now.length >= GUIDE_MAX) throw new Invalid('닫아 둔 안내가 너무 많습니다. 일반 설정에서 "모두 다시 보기" 를 누르십시오.')
  const next = [...now, input.key]
  await prisma.userPref.upsert({
    where: { userId: ctx.userId },
    create: { userId: ctx.userId, dismissedGuides: next },
    update: { dismissedGuides: next },
  })
}

/** 닫은 안내 하나를 다시 보이게 한다 — 일반 설정 › 화면 안내의 스위치를 켤 때. 닫혀 있지 않으면 그대로다. */
export async function restoreGuide(ctx: Ctx, input: { key: string }): Promise<void> {
  if (!GUIDE_KEY.test(input.key)) throw new Invalid('모르는 화면 안내입니다.')
  const now = await dismissedGuidesOf(ctx)
  if (!now.includes(input.key)) return
  await prisma.userPref.update({ where: { userId: ctx.userId }, data: { dismissedGuides: now.filter((k) => k !== input.key) } })
}

/** 닫아 둔 안내 상자를 모두 다시 보이게 한다(일반 설정의 "모두 다시 보기"). 스위치로 다루는 IP 제한 안내는 그대로 둔다. */
export async function resetGuides(ctx: Ctx): Promise<{ reset: number }> {
  const now = await dismissedGuidesOf(ctx)
  const boxes = boxGuides(now)
  if (boxes.length === 0) return { reset: 0 }
  await prisma.userPref.update({ where: { userId: ctx.userId }, data: { dismissedGuides: now.filter((k) => k === IP_GUIDE) } })
  return { reset: boxes.length }
}
