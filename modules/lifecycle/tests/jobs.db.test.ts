// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// lifecycle 의 일일 작업 둘 — 초기화 필요 알림(48시간마다)과 asset_event 3년 정리(리뷰 01 R-14).
// 잠금은 겹침만 막는다. 이어서 두 번 돌아도 결과가 같다는 것을 여기서 보인다(05-operations).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { dayIndex, kstToday } from '@/core/domain/day'
import { runAssetEventCleanup, runWipeRequiredReminder } from '../service'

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

const DAY = 86_400_000

/** 한국 09:00 — 작업이 깨어나는 시각. 날짜의 짝·홀은 손으로 세지 않고 day.ts 에 묻는다. */
const nine = new Date('2026-11-12T00:00:00Z')
const EVEN = dayIndex(kstToday(nine)) % 2 === 0 ? nine : new Date(nine.getTime() + DAY)
const ODD = new Date(EVEN.getTime() + DAY)

async function asset(assetNo: string, opStatus: 'WIPE_REQUIRED' | 'IN_STOCK' | 'IN_USE' = 'WIPE_REQUIRED') {
  return prisma.asset.create({ data: { assetNo, name: `노트북 ${assetNo}`, opStatus } })
}

const reminders = () => prisma.notificationLog.findMany({ where: { kind: 'WIPE_REQUIRED' }, orderBy: { dedupeKey: 'asc' } })

describe('초기화 필요 알림 — 48시간마다 (03-flows 6)', () => {
  it('초기화가 필요한 자산만 적어 알림 하나를 만든다', async () => {
    await asset('T-1')
    await asset('T-2')
    await asset('T-3', 'IN_STOCK')
    await asset('T-4', 'IN_USE')

    expect(await runWipeRequiredReminder(EVEN)).toEqual({ due: true, pending: 2, notified: true })
    const [n] = await reminders()
    expect(n!.title).toContain('2대')
    expect(n!.body).toContain('T-1')
    expect(n!.body).toContain('T-2')
    expect(n!.body).not.toContain('T-3')
    expect(n!.body).not.toContain('T-4')
    expect(n!.dedupeKey).toBe(`WIPE_REQUIRED:${kstToday(EVEN)}`)
  })

  it('이어서 두 번 돌려도 알림은 하나다', async () => {
    await asset('T-1')
    const first = await runWipeRequiredReminder(EVEN)
    const second = await runWipeRequiredReminder(EVEN)
    expect(first.notified).toBe(true)
    // 두 번째는 dedupeKey 가 막는다. 센 수는 같다.
    expect(second).toEqual({ due: true, pending: 1, notified: false })
    expect(await reminders()).toHaveLength(1)
  })

  it('하루 건너 한 번이다 — 사이 날에는 만들지 않고, 이틀 뒤에 다시 만든다', async () => {
    await asset('T-1')
    await runWipeRequiredReminder(EVEN)
    expect(await runWipeRequiredReminder(ODD)).toEqual({ due: false, pending: 0, notified: false })
    expect(await reminders()).toHaveLength(1)

    const next = new Date(EVEN.getTime() + 2 * DAY)
    expect(await runWipeRequiredReminder(next)).toEqual({ due: true, pending: 1, notified: true })
    const keys = (await reminders()).map((n) => n.dedupeKey!.split(':')[1]!)
    // 두 알림의 날짜가 정확히 이틀 떨어져 있다 — 48시간.
    expect(dayIndex(keys[1]!) - dayIndex(keys[0]!)).toBe(2)
  })

  it('달을 넘어도 간격이 48시간이다 — cron 의 날짜 칸으로는 31일 다음 1일에 하루 만에 돈다', async () => {
    await asset('T-1')
    // 2026-10-27 09:00(KST) 부터 9일. 10월 31일과 11월 1일을 지난다.
    const start = new Date('2026-10-27T00:00:00Z')
    for (let i = 0; i < 9; i++) await runWipeRequiredReminder(new Date(start.getTime() + i * DAY))
    const days = (await reminders()).map((n) => dayIndex(n.dedupeKey!.split(':')[1]!))
    expect(days.length).toBeGreaterThanOrEqual(4)
    expect(days.slice(1).map((d, i) => d - days[i]!)).toEqual(days.slice(1).map(() => 2))
  })

  it('한국 날짜로 센다 — 한국 08:00 은 UTC 로 전날이지만 그날로 센다', async () => {
    await asset('T-1')
    const eight = new Date(EVEN.getTime() - 3_600_000)
    expect(kstToday(eight)).toBe(kstToday(EVEN))
    expect((await runWipeRequiredReminder(eight)).due).toBe(true)
  })

  it('초기화가 필요한 자산이 없으면 만들지 않는다', async () => {
    await asset('T-1', 'IN_STOCK')
    expect(await runWipeRequiredReminder(EVEN)).toEqual({ due: true, pending: 0, notified: false })
    expect(await reminders()).toHaveLength(0)
  })

  it('스무 대까지만 적고 나머지는 수로 줄인다', async () => {
    for (let i = 1; i <= 22; i++) await asset(`T-${String(i).padStart(2, '0')}`)
    expect((await runWipeRequiredReminder(EVEN)).pending).toBe(22)
    const [n] = await reminders()
    expect(n!.title).toContain('22대')
    expect(n!.body).toContain('T-20')
    expect(n!.body).not.toContain('T-21')
    expect(n!.body).toContain('외 2대')
  })
})

describe('보관 기간 정리 — asset_event 3년 (05-operations)', () => {
  // 한국 2026-11-12 02:00. 기준은 3년 전 같은 날의 한국 00:00 = 2023-11-11T15:00:00Z.
  const now = new Date('2026-11-11T17:00:00Z')
  const cutoff = new Date('2023-11-11T15:00:00Z')

  async function seed() {
    const a = await asset('T-1', 'IN_STOCK')
    const at = (occurredAt: Date, note: string) =>
      prisma.assetEvent.create({ data: { assetId: a.id, type: 'FIELD_CHANGE', occurredAt, note } })
    await at(new Date(cutoff.getTime() - 400 * DAY), '4년 전')
    await at(new Date(cutoff.getTime() - 1), '경계 1ms 앞')
    await at(cutoff, '경계')
    await at(new Date(now.getTime() - DAY), '어제')
    return a
  }
  const notes = async () => (await prisma.assetEvent.findMany({ orderBy: { occurredAt: 'asc' } })).map((e) => e.note)
  const purges = () => prisma.changeLog.findMany({ where: { type: 'ASSET_EVENT_PURGE' } })

  it('3년이 지난 이력만 지우고, 지운 사실을 change_log 에 한 줄 남긴다', async () => {
    await seed()
    expect(await runAssetEventCleanup(now)).toEqual({ deleted: 2, before: '2023-11-12' })
    // 경계(한국 00:00)에 찍힌 이력은 3년 전 "그 날" 의 것이라 남는다.
    expect(await notes()).toEqual(['경계', '어제'])

    const [log] = await purges()
    expect([log!.entity, log!.entityId, log!.action, log!.actorId, log!.source])
      .toEqual(['asset_event', '2023-11-12', 'DELETE', null, 'system'])
    expect(log!.before).toEqual({ count: 2, before: '2023-11-12' })
    expect(log!.label).toContain('2건')
  })

  it('이어서 두 번 돌려도 결과가 같다 — 두 번째는 지울 것도 남길 것도 없다', async () => {
    await seed()
    await runAssetEventCleanup(now)
    const after1 = { notes: await notes(), logs: (await purges()).length }
    expect(await runAssetEventCleanup(now)).toEqual({ deleted: 0, before: '2023-11-12' })
    expect({ notes: await notes(), logs: (await purges()).length }).toEqual(after1)
    expect(after1.logs).toBe(1)
  })

  it('지울 것이 없으면 change_log 를 남기지 않는다', async () => {
    const a = await asset('T-1', 'IN_STOCK')
    await prisma.assetEvent.create({ data: { assetId: a.id, type: 'REGISTER', occurredAt: new Date(now.getTime() - DAY) } })
    expect((await runAssetEventCleanup(now)).deleted).toBe(0)
    expect(await purges()).toHaveLength(0)
  })

  it('기준은 한국 날짜다 — 한국 자정 30분 전에 돌면 하루치를 덜 지운다', async () => {
    await seed()
    // 한국 2026-11-11 23:30. 오늘이 11일이므로 기준은 2023-11-11 00:00(KST) — "경계 1ms 앞"(11일 23:59)은 남는다.
    expect(await runAssetEventCleanup(new Date('2026-11-11T14:30:00Z'))).toEqual({ deleted: 1, before: '2023-11-11' })
    expect(await notes()).toEqual(['경계 1ms 앞', '경계', '어제'])
  })

  it('이력 기록이 실패하면 삭제도 되돌아간다 (절대 규칙 6)', async () => {
    await seed()
    logFault.on = true
    await expect(runAssetEventCleanup(now)).rejects.toThrow('이력 기록 실패')
    expect(await prisma.assetEvent.count()).toBe(4)
    expect(await purges()).toHaveLength(0)
  })

  it('자산은 건드리지 않는다 — 이력만 지운다', async () => {
    const a = await seed()
    await runAssetEventCleanup(now)
    expect(await prisma.asset.count({ where: { id: a.id } })).toBe(1)
  })
})
