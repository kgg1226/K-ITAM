// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
//
// 리뷰 01 R-14 의 닫는 기준 — **다섯이 `allJobs()` 에 등록되고, 각각 이어서 두 번 돌아도 결과가 같다.**
// 함수를 직접 부르지 않고 **등록된 작업을 이름으로 꺼내** 돌린다. slot.ts 의 `import('./service')` 가
// 틀렸거나 모듈이 `modules/index.ts` 에서 빠졌으면 여기서 드러난다 — 스케줄러가 실제로 부르는 길이다.
// 경계(3년·1년·한국 날짜·이틀 간격)는 각 주인 모듈의 jobs.db.test.ts 가 시각을 넘겨 가며 본다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { allJobs } from '@/core/slots'
import { dayIndex, dayToDate, kstToday } from '@/core/domain/day'

const DAY = 86_400_000
const YEAR = 366 * DAY

/**
 * 작업은 인자 없이 불려 지금 시각으로 돈다. **시계를 고정한다** — 두 실행 사이에 한국 자정이 끼면
 * 기준일과 `dedupeKey` 가 바뀌어 "두 번 돌려도 같다" 가 우연히 깨진다. 초기화 필요 알림은 이틀에
 * 한 번이라 알림을 만드는 날과 아닌 날을 둘 다 본다. 짝·홀은 손으로 세지 않고 day.ts 에 묻는다.
 */
const nine = new Date('2026-11-12T00:00:00Z') // 한국 09:00
const DUE_DAY = dayIndex(kstToday(nine)) % 2 === 0 ? nine : new Date(nine.getTime() + DAY)
const OFF_DAY = new Date(DUE_DAY.getTime() + DAY)

function clockAt(now: Date) {
  // Date 만 바꾼다. 타이머까지 바꾸면 DB 연결이 멈춘다(tests/app/eol.db.test.ts 와 같은 방법).
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
}

beforeEach(clean)
afterEach(() => { vi.useRealTimers() })
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** R-14 의 다섯. 05-operations 의 표에 적힌 이름이다. */
const FIVE = [
  'wipe-required-remind',
  'asset-event-cleanup',
  'login-log-cleanup',
  'notification-cleanup',
  'person-retention-remind',
] as const

function job(name: string) {
  const j = allJobs().find((x) => x.name === name)
  if (!j) throw new Error(`${name} 이 allJobs() 에 없다`)
  return j
}

/** 다섯이 각자 할 일이 있는 상태. 작업은 지금 시각으로 돌므로 지금에서 거슬러 만든다. */
async function seed() {
  const now = Date.now()
  const asset = await prisma.asset.create({ data: { assetNo: 'T-1', name: '노트북', opStatus: 'WIPE_REQUIRED' } })
  await prisma.assetEvent.create({ data: { assetId: asset.id, type: 'REGISTER', occurredAt: new Date(now - 4 * YEAR) } })
  await prisma.assetEvent.create({ data: { assetId: asset.id, type: 'RETURN', occurredAt: new Date(now - DAY) } })
  await prisma.loginLog.create({ data: { at: new Date(now - 2 * YEAR), ip: '203.0.113.7', result: 'FAIL', attemptedId: 'someone@example.com' } })
  await prisma.loginLog.create({ data: { at: new Date(now - DAY), ip: '203.0.113.7', result: 'SUCCESS' } })
  await prisma.notificationLog.create({ data: { kind: 'OLD', channel: 'SYSTEM', title: '오래된 알림', body: '본문', result: 'SENT', createdAt: new Date(now - 2 * YEAR) } })
  await prisma.person.create({ data: { email: 'left@example.com', name: '퇴사자', status: 'LEFT', retainUntil: dayToDate('2020-01-01') } })
}

/** 작업이 바꿀 수 있는 것 전부. 두 번째 실행 뒤에 이것이 같아야 한다. */
async function state() {
  const [events, logins, notes, changes, people, assets] = await Promise.all([
    prisma.assetEvent.findMany({ orderBy: { occurredAt: 'asc' }, select: { type: true } }),
    prisma.loginLog.findMany({ orderBy: { at: 'asc' }, select: { result: true } }),
    prisma.notificationLog.findMany({ orderBy: { kind: 'asc' }, select: { kind: true, dedupeKey: true, title: true, body: true } }),
    prisma.changeLog.findMany({ orderBy: { type: 'asc' }, select: { type: true, entity: true, entityId: true, before: true } }),
    prisma.person.findMany({ select: { email: true, status: true, version: true } }),
    prisma.asset.findMany({ select: { assetNo: true, opStatus: true, version: true } }),
  ])
  return { events, logins, notes, changes, people, assets }
}

describe('R-14 의 다섯 — 등록돼 있고, 이어서 두 번 돌려도 결과가 같다', () => {
  it('다섯이 모두 allJobs() 에 있다', () => {
    const names = allJobs().map((j) => j.name)
    expect(FIVE.filter((n) => !names.includes(n))).toEqual([])
  })

  it.each(FIVE)('%s — 두 번째 실행은 아무것도 바꾸지 않는다', async (name) => {
    clockAt(DUE_DAY)
    await seed()
    const before = await state()
    await job(name).run()
    const after1 = await state()
    // 첫 실행은 무언가를 했다 — 아무 일도 안 하는 작업은 두 번 돌려도 당연히 같다.
    expect(after1).not.toEqual(before)
    await job(name).run()
    expect(await state()).toEqual(after1)
  })

  it('다섯을 차례로 한 번씩 돌리면 지울 것은 지워지고 알릴 것은 알려진다', async () => {
    clockAt(DUE_DAY)
    await seed()
    for (const name of FIVE) await job(name).run()
    const s = await state()

    // 3년·1년이 지난 행만 지워졌다.
    expect(s.events.map((e) => e.type)).toEqual(['RETURN'])
    expect(s.logins.map((l) => l.result)).toEqual(['SUCCESS'])
    expect(s.notes.map((n) => n.kind)).not.toContain('OLD')
    // 지운 사실이 하나씩 남았다.
    expect(s.changes.map((c) => c.type)).toEqual(['ASSET_EVENT_PURGE', 'LOGIN_LOG_PURGE', 'NOTIFICATION_PURGE'])
    expect(s.changes.every((c) => (c.before as { count: number }).count === 1)).toBe(true)
    expect(s.notes.map((n) => [n.kind, n.dedupeKey])).toEqual([
      ['PERSON_RETENTION', `PERSON_RETENTION:${kstToday(DUE_DAY)}`],
      ['WIPE_REQUIRED', `WIPE_REQUIRED:${kstToday(DUE_DAY)}`],
    ])
    // 본문의 기준일은 화면 꼴(03-decisions 13-48) — 중복 방지 열쇠는 ISO 그대로
    for (const n of s.notes) {
      expect(n.body).toContain(`${kstToday(DUE_DAY).replaceAll('-', '/')} 기준으로`)
      expect(n.body).not.toContain(kstToday(DUE_DAY))
    }
    // 사람과 자산은 그대로다.
    expect(s.people).toEqual([{ email: 'left@example.com', status: 'LEFT', version: 0 }])
    expect(s.assets).toEqual([{ assetNo: 'T-1', opStatus: 'WIPE_REQUIRED', version: 0 }])
  })

  it('다섯을 통째로 두 바퀴 돌려도 한 바퀴 돌린 것과 같다', async () => {
    clockAt(DUE_DAY)
    await seed()
    for (const name of FIVE) await job(name).run()
    const after1 = await state()
    for (const name of FIVE) await job(name).run()
    expect(await state()).toEqual(after1)
  })

  it('사이 날에는 초기화 필요 알림을 만들지 않는다 — 나머지 넷은 날마다 돈다', async () => {
    clockAt(OFF_DAY)
    await seed()
    for (const name of FIVE) await job(name).run()
    const after1 = await state()
    expect(after1.notes.map((n) => n.kind)).toEqual(['PERSON_RETENTION'])
    expect(after1.changes.map((c) => c.type)).toEqual(['ASSET_EVENT_PURGE', 'LOGIN_LOG_PURGE', 'NOTIFICATION_PURGE'])
    for (const name of FIVE) await job(name).run()
    expect(await state()).toEqual(after1)
  })
})
