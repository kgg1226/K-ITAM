// 알림 기록과 재시도. DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { MAX_TRIES, flushNotifications, notify } from '@/core/app/notify'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const base = { kind: 'TEST', title: '제목', body: '본문' }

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

  it('붙이지 않은 채널은 1분 → 5분 → 30분으로 물러났다가 포기한다', async () => {
    await notify({ ...base, channel: 'EMAIL' })
    // **고정 날짜를 쓰지 않는다.** `notify()` 는 `nextTryAt` 을 현재 시각으로 적는데,
    // 고정값을 넘기면 그 시각이 지나간 날부터 행이 집히지 않아 조용히 깨진다 —
    // 2026-11-06 으로 적어 둔 것이 그날 00:00 을 지나며 실제로 깨졌다(07-pitfalls 44).
    // 만들어진 행에서 시작하면 어느 날 돌려도 같다.
    let now = (await prisma.notificationLog.findFirstOrThrow()).nextTryAt!

    for (const expectMin of [1, 5, 30]) {
      const r = await flushNotifications(now)
      expect(r.failed).toBe(0)
      const row = await prisma.notificationLog.findFirstOrThrow()
      expect(row.result).toBe('PENDING')
      const waited = (row.nextTryAt!.getTime() - now.getTime()) / 60_000
      expect(waited).toBe(expectMin)
      now = row.nextTryAt!
    }

    // 네 번째 실패는 포기한다. 화면에는 그대로 남는다.
    const last = await flushNotifications(now)
    expect(last.failed).toBe(1)
    const row = await prisma.notificationLog.findFirstOrThrow()
    expect(row.result).toBe('FAILED')
    expect(row.retryCount).toBe(MAX_TRIES)
    expect(row.nextTryAt).toBeNull()
  })

  it('아직 시각이 안 된 것은 집지 않는다', async () => {
    await notify({ ...base, channel: 'EMAIL' })
    const now = (await prisma.notificationLog.findFirstOrThrow()).nextTryAt!
    await flushNotifications(now)

    // 1분 뒤로 밀렸으므로 같은 시각에 다시 돌려도 아무것도 안 집는다.
    const again = await flushNotifications(now)
    expect(again.sent + again.failed).toBe(0)
    expect((await prisma.notificationLog.findFirstOrThrow()).retryCount).toBe(1)
  })

  it('FAILED 는 다시 보내지 않는다', async () => {
    const id = await notify({ ...base, channel: 'EMAIL' })
    await prisma.notificationLog.update({
      where: { id: id! },
      data: { result: 'FAILED', retryCount: MAX_TRIES, nextTryAt: null },
    })
    const r = await flushNotifications()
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
