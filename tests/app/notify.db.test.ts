// 알림 기록과 재시도. DB 를 쓰는 테스트다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { MAX_TRIES, flushNotifications, notify, purgeNotifications } from '@/core/app/notify'

/** 이력 기록을 일부러 실패시키는 스위치 — 기록이 실패하면 삭제도 되돌아가는지 본다(05-test). */
const logFault = vi.hoisted(() => ({ on: false }))
vi.mock('@/core/app/record/change-log', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/change-log')>()
  return {
    ...real,
    writeSystemChangeLog: async (...args: Parameters<typeof real.writeSystemChangeLog>) => {
      if (logFault.on) throw new Error('이력 기록 실패 (테스트가 일부러 냄)')
      return real.writeSystemChangeLog(...args)
    },
  }
})

beforeEach(clean)
afterEach(() => { logFault.on = false })
afterAll(async () => { await clean(); await prisma.$disconnect() })

// 만료 알림 — Slack 으로 가지 않는 종류(기본 5종 밖)라 SYSTEM 채널이 된다.
const base = { kind: 'EXPIRY_DAILY', title: '제목', body: '본문', href: '/' } as const
// 분실 신고 — Slack 으로도 가는 종류. 보내기에 실패하는 함수를 끼워 재시도를 본다.
const slack = { kind: 'LOST_REPORTED', title: '제목', body: '본문', href: '/incidents' } as const
const failing = async () => { throw new Error('Slack 이 막혔다 (테스트가 일부러 냄)') }

describe('알림 기록', () => {
  it('항상 PENDING 으로 남는다 — 발송은 나중이다', async () => {
    const id = await notify(base)
    expect(id).not.toBeNull()
    const row = await prisma.notificationLog.findUniqueOrThrow({ where: { id: id! } })
    expect(row.result).toBe('PENDING')
    expect(row.title).toBe('제목')
    expect(row.body).toBe('본문')
    expect(row.nextTryAt).not.toBeNull()
  })

  it('같은 dedupeKey 는 한 번만 만들어진다', async () => {
    const a = await notify({ ...base, dedupeKey: 'K:2026-11-06' })
    const b = await notify({ ...base, dedupeKey: 'K:2026-11-06' })
    expect(a).not.toBeNull()
    // 잠금이 풀린 60초를 DB 가 막는다.
    expect(b).toBeNull()
    expect(await prisma.notificationLog.count()).toBe(1)
  })

  it('dedupeKey 가 없으면 여러 번 만들어진다', async () => {
    await notify(base)
    await notify(base)
    expect(await prisma.notificationLog.count()).toBe(2)
  })
})

describe('발송과 재시도', () => {
  it('SYSTEM 채널은 보내면 SENT 가 된다', async () => {
    await notify(base)
    const r = await flushNotifications()
    expect(r.sent).toBe(1)
    const row = await prisma.notificationLog.findFirstOrThrow()
    expect(row.result).toBe('SENT')
    expect(row.sentAt).not.toBeNull()
    expect(row.nextTryAt).toBeNull()
  })

  it('보내지 못하면 1분 → 5분 → 30분으로 물러났다가 포기한다', async () => {
    await notify(slack)
    // **고정 날짜를 쓰지 않는다.** `notify()` 는 `nextTryAt` 을 현재 시각으로 적는데,
    // 고정값을 넘기면 그 시각이 지나간 날부터 행이 집히지 않아 조용히 깨진다 —
    // 2026-11-06 으로 적어 둔 것이 그날 00:00 을 지나며 실제로 깨졌다(07-pitfalls 44).
    // 만들어진 행에서 시작하면 어느 날 돌려도 같다.
    let now = (await prisma.notificationLog.findFirstOrThrow()).nextTryAt!

    for (const expectMin of [1, 5, 30]) {
      const r = await flushNotifications(now, failing)
      expect(r.failed).toBe(0)
      const row = await prisma.notificationLog.findFirstOrThrow()
      expect(row.result).toBe('PENDING')
      const waited = (row.nextTryAt!.getTime() - now.getTime()) / 60_000
      expect(waited).toBe(expectMin)
      now = row.nextTryAt!
    }

    // 네 번째 실패는 포기한다. 화면에는 그대로 남는다.
    const last = await flushNotifications(now, failing)
    expect(last.failed).toBe(1)
    const row = await prisma.notificationLog.findFirstOrThrow()
    expect(row.result).toBe('FAILED')
    expect(row.retryCount).toBe(MAX_TRIES)
    expect(row.nextTryAt).toBeNull()
  })

  it('아직 시각이 안 된 것은 집지 않는다', async () => {
    await notify(slack)
    const now = (await prisma.notificationLog.findFirstOrThrow()).nextTryAt!
    await flushNotifications(now, failing)

    // 1분 뒤로 밀렸으므로 같은 시각에 다시 돌려도 아무것도 안 집는다.
    const again = await flushNotifications(now, failing)
    expect(again.sent + again.failed).toBe(0)
    expect((await prisma.notificationLog.findFirstOrThrow()).retryCount).toBe(1)
  })

  it('FAILED 는 다시 보내지 않는다', async () => {
    const id = await notify(slack)
    await prisma.notificationLog.update({
      where: { id: id! },
      data: { result: 'FAILED', retryCount: MAX_TRIES, nextTryAt: null },
    })
    const r = await flushNotifications(undefined, failing)
    expect(r.sent + r.failed).toBe(0)
  })

  it('겹쳐 돈 두 실행이 같은 알림을 두 번 보내지 않는다 — 보내기 전에 집는다(step-9 Q7)', async () => {
    for (let i = 0; i < 20; i++) await notify(base)
    const now = new Date(Date.now() + 1_000)
    const [a, b] = await Promise.all([flushNotifications(now), flushNotifications(now)])
    expect(a.sent + b.sent).toBe(20)
    expect(await prisma.notificationLog.count({ where: { result: 'SENT' } })).toBe(20)
  })
})

describe('보관 기간 정리 — notification_log 1년 (05-operations, 리뷰 01 R-14)', () => {
  const DAY = 86_400_000
  // 한국 2026-11-12 02:00. 기준은 1년 전 같은 날의 한국 00:00 = 2025-11-11T15:00:00Z.
  const now = new Date('2026-11-11T17:00:00Z')
  const cutoff = new Date('2025-11-11T15:00:00Z')

  async function seed() {
    const row = (createdAt: Date, title: string, result = 'SENT') =>
      prisma.notificationLog.create({
        data: { kind: 'TEST', channel: 'SYSTEM', title, body: '본문 — 홍길동', result, createdAt },
      })
    await row(new Date(cutoff.getTime() - 200 * DAY), '오래전')
    await row(new Date(cutoff.getTime() - 1), '경계 1ms 앞', 'FAILED')
    await row(cutoff, '경계')
    await row(new Date(now.getTime() - DAY), '어제', 'PENDING')
  }
  const titles = async () => (await prisma.notificationLog.findMany({ orderBy: { createdAt: 'asc' } })).map((r) => r.title)
  const purges = () => prisma.changeLog.findMany({ where: { type: 'NOTIFICATION_PURGE' } })

  it('1년이 지난 알림만 지우고, 지운 사실을 change_log 에 한 줄 남긴다', async () => {
    await seed()
    expect(await purgeNotifications(now)).toEqual({ deleted: 2, before: '2025-11-12' })
    expect(await titles()).toEqual(['경계', '어제'])

    const [log] = await purges()
    expect([log!.entity, log!.entityId, log!.action, log!.actorId, log!.source])
      .toEqual(['notification_log', '2025-11-12', 'DELETE', null, 'system'])
    expect(log!.before).toEqual({ count: 2, before: '2025-11-12' })
    // 지운 기록에 본문을 다시 적지 않는다 — 건수와 기준일뿐이다.
    expect(JSON.stringify(log)).not.toContain('홍길동')
  })

  it('이어서 두 번 돌려도 결과가 같다 — 두 번째는 지울 것도 남길 것도 없다', async () => {
    await seed()
    await purgeNotifications(now)
    const after1 = { titles: await titles(), logs: (await purges()).length }
    expect(await purgeNotifications(now)).toEqual({ deleted: 0, before: '2025-11-12' })
    expect({ titles: await titles(), logs: (await purges()).length }).toEqual(after1)
    expect(after1.logs).toBe(1)
  })

  it('지울 것이 없으면 change_log 를 남기지 않는다', async () => {
    await notify(base)
    expect((await purgeNotifications(now)).deleted).toBe(0)
    expect(await purges()).toHaveLength(0)
  })

  it('지운 뒤에도 아직 보내지 않은 알림은 그대로 나간다', async () => {
    await seed()
    await purgeNotifications(now)
    expect((await flushNotifications(now)).sent).toBe(1)
  })

  it('이력 기록이 실패하면 삭제도 되돌아간다', async () => {
    await seed()
    logFault.on = true
    await expect(purgeNotifications(now)).rejects.toThrow('이력 기록 실패')
    expect(await prisma.notificationLog.count()).toBe(4)
    expect(await purges()).toHaveLength(0)
  })
})
