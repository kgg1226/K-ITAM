// 알림. **기록과 발송을 분리한다** — 외부 발송이 못 가도 시스템 안에는 남아야 한다(05-operations).
//
// 여러 모듈이 알림을 쓰므로 모듈 안에 두지 않는다. 모듈 안에 두면 서로 부르게 되고
// 층 규칙이 깨진다.

import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import { kstDayStart, kstToday, shiftDayYears } from '@/core/domain/day'
import { writeSystemChangeLog } from '@/core/app/record/change-log'

export type NotifyInput = {
  /** 무슨 알림인지. `EXPIRY_DAILY` 처럼 작업 이름을 쓴다. */
  kind: string
  /** 한 줄 제목. 알림함 목록에 그대로 나간다. */
  title: string
  /** 본문. 보낸 글 그대로 남는다 — 나중에 다시 조립하지 않는다(02-data-model). */
  body: string
  /** 무엇에 대한 알림인지. 목록에서 눌러 갈 곳이 있으면 적는다. */
  targetId?: string | null
  /**
   * 같은 알림을 두 번 만들지 않기 위한 열쇠. `expiry:2026-11-06` 처럼
   * **작업과 날짜**로 만든다. 이미 있으면 조용히 건너뛴다.
   */
  dedupeKey?: string | null
  channel?: string
}

/**
 * 알림을 남긴다. **항상 성공한다** — 발송은 나중에 스케줄러가 한다.
 *
 * 발송과 한 트랜잭션에 묶지 않는다. 받는 쪽이 느리면 트랜잭션이 그만큼 열려 있고,
 * 발송이 실패하면 기록까지 롤백되어 "알림이 있었다는 사실" 자체가 사라진다.
 *
 * @returns 만들었으면 id, 같은 열쇠가 이미 있으면 `null`
 */
export async function notify(input: NotifyInput): Promise<string | null> {
  try {
    const row = await prisma.notificationLog.create({
      data: {
        kind: input.kind,
        title: input.title,
        body: input.body,
        targetId: input.targetId ?? null,
        dedupeKey: input.dedupeKey ?? null,
        channel: input.channel ?? 'SYSTEM',
        result: 'PENDING',
        nextTryAt: new Date(),
      },
      select: { id: true },
    })
    return row.id
  } catch (e) {
    // 부분 유니크가 막았으면 이미 같은 알림이 있다는 뜻이다. 정상 경로다.
    if (isDuplicate(e)) {
      log.debug({ kind: input.kind, dedupeKey: input.dedupeKey }, '같은 알림이 이미 있다')
      return null
    }
    throw e
  }
}

function isDuplicate(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === 'P2002'
}

/** 1분 → 5분 → 30분. 네 번째 실패는 포기한다. */
const BACKOFF_MIN = [1, 5, 30]
export const MAX_TRIES = BACKOFF_MIN.length + 1
/** 집은 행을 다른 실행이 다시 집지 못하는 시간. 발송 하나가 이보다 오래 걸리지 않는다. */
const CLAIM_MS = 5 * 60_000

/**
 * 보낼 것을 집어 내보낸다. 스케줄러가 1분마다 부른다.
 *
 * **앱은 알림을 외부로 보내지 않는다.** 외부 경로는 Slack 하나이고(메일은 보내지 않는다 —
 * 05-operations "외부 연동"), 그것은 앱 밖에서 운영 경보에만 쓴다(step-9 "Slack 으로 보내는 것" —
 * 이름이 들어가는 알림은 화면에서만 본다). 그래서 `SYSTEM` 채널은 기록만으로 끝난 것으로 본다.
 */
export async function flushNotifications(now = new Date()): Promise<{ sent: number; failed: number }> {
  const rows = await prisma.notificationLog.findMany({
    where: { result: 'PENDING', OR: [{ nextTryAt: null }, { nextTryAt: { lte: now } }] },
    orderBy: { createdAt: 'asc' },
    take: 200,
  })

  let sent = 0
  let failed = 0
  for (const r of rows) {
    // **보내기 전에 집는다.** 겹친 다른 실행이 같은 행을 이미 집었으면 건너뛴다 — 보낸 뒤에 상태를
    // 고치는 것으로는 두 번째 발송을 막지 못한다(step-9 Q7). 집은 채 죽으면 CLAIM_MS 뒤 다시 집힌다.
    const claimed = await prisma.notificationLog.updateMany({
      where: { id: r.id, result: 'PENDING', nextTryAt: r.nextTryAt },
      data: { nextTryAt: new Date(now.getTime() + CLAIM_MS) },
    })
    if (claimed.count === 0) continue
    try {
      await deliver(r.channel, r.title, r.body)
      await prisma.notificationLog.updateMany({
        where: { id: r.id, result: 'PENDING' },
        data: { result: 'SENT', sentAt: now, nextTryAt: null },
      })
      sent += 1
    } catch (e) {
      const tries = r.retryCount + 1
      const giveUp = tries >= MAX_TRIES
      await prisma.notificationLog.updateMany({
        where: { id: r.id, result: 'PENDING' },
        data: {
          retryCount: tries,
          result: giveUp ? 'FAILED' : 'PENDING',
          nextTryAt: giveUp
            ? null
            : new Date(now.getTime() + BACKOFF_MIN[tries - 1]! * 60_000),
        },
      })
      if (giveUp) failed += 1
      // 본문에 이름·이메일이 들어갈 수 있다. 로그에는 무엇이 실패했는지만 남긴다(규칙 9).
      log.warn({ id: r.id, kind: r.kind, tries, giveUp, ...errFields(e) }, '알림 발송 실패')
    }
  }
  return { sent, failed }
}

/**
 * 채널별 발송. `SYSTEM` 은 화면이 읽는 것으로 끝난다.
 * 다른 채널은 붙이지 않았다. 붙인다면 Slack 이고(메일은 쓰지 않는다), **인증 정보는 .env 로만 읽는다.**
 */
async function deliver(channel: string, _title: string, _body: string): Promise<void> {
  if (channel === 'SYSTEM') return
  throw new Error(`아직 붙이지 않은 발송 경로: ${channel}`)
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
