// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 보유기간이 지난 사람을 알린다 — 지우지 않는다(05-operations "보관 기간 정리 작업", 리뷰 01 R-14).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { dayToDate, kstToday } from '@/core/domain/day'
import { runPersonRetentionReminder } from '../service'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const DAY = 86_400_000
// 한국 2026-11-12 02:00 — 정리 작업이 도는 시각.
const now = new Date('2026-11-11T17:00:00Z')
const TODAY = '2026-11-12'

async function left(email: string, name: string, retainUntil: string | null) {
  return prisma.person.create({
    data: { email, name, status: retainUntil ? 'LEFT' : 'ACTIVE', retainUntil: retainUntil ? dayToDate(retainUntil) : null },
  })
}
const reminders = () => prisma.notificationLog.findMany({ where: { kind: 'PERSON_RETENTION' }, orderBy: { dedupeKey: 'asc' } })

describe('보유기간 경과 알림 — 지우지 않고 알린다', () => {
  it('보유기간이 어제까지였던 사람만 센다 — 오늘까지인 사람은 아직 기간 안이다', async () => {
    expect(kstToday(now)).toBe(TODAY)
    await left('a@example.com', '어제까지', '2026-11-11')
    await left('b@example.com', '오늘까지', '2026-11-12')
    await left('c@example.com', '내일까지', '2026-11-13')
    await left('d@example.com', '재직', null)

    expect(await runPersonRetentionReminder(now)).toEqual({ overdue: 1, notified: true })
    const [n] = await reminders()
    expect(n!.title).toContain('1명')
    expect(n!.dedupeKey).toBe(`PERSON_RETENTION:${TODAY}`)
    // 본문의 기준일은 화면 꼴(03-decisions 13-48) — 중복 방지 열쇠는 저장 값이라 ISO 그대로다
    expect(n!.body).toContain('2026/11/12 기준으로')
    expect(n!.body).not.toContain(TODAY)
  })

  it('이름과 이메일을 알림에 적지 않는다 — 알림 본문은 1년 남는다', async () => {
    await left('gildong@example.com', '홍길동', '2026-01-01')
    await runPersonRetentionReminder(now)
    const [n] = await reminders()
    expect(`${n!.title}\n${n!.body}`).not.toContain('홍길동')
    expect(`${n!.title}\n${n!.body}`).not.toContain('gildong')
  })

  it('이어서 두 번 돌려도 알림은 하나다', async () => {
    await left('a@example.com', '가', '2026-01-01')
    expect((await runPersonRetentionReminder(now)).notified).toBe(true)
    expect(await runPersonRetentionReminder(now)).toEqual({ overdue: 1, notified: false })
    expect(await reminders()).toHaveLength(1)
  })

  it('사람을 지우거나 고치지 않는다', async () => {
    const p = await left('a@example.com', '가', '2026-01-01')
    await runPersonRetentionReminder(now)
    const after = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    expect([after.name, after.email, after.status, after.version]).toEqual(['가', 'a@example.com', 'LEFT', 0])
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('파기 기록이 있는 사람은 세지 않는다', async () => {
    const p = await left('a@example.com', '가', '2026-01-01')
    await left('b@example.com', '나', '2026-01-01')
    await prisma.personDisposal.create({
      data: { personId: p.id, retainedUntil: dayToDate('2026-01-01'), disposedAt: new Date(now.getTime() - DAY), disposedBy: 'u-super', method: '수동 파기' },
    })
    expect(await runPersonRetentionReminder(now)).toEqual({ overdue: 1, notified: true })
  })

  it('파기 기록이 생길 때까지 날마다 알린다 — 다음 날은 새 알림이다', async () => {
    await left('a@example.com', '가', '2026-01-01')
    await left('b@example.com', '오늘까지', TODAY)
    await runPersonRetentionReminder(now)
    // 다음 날에는 "오늘까지" 였던 사람도 기간이 지났다.
    expect(await runPersonRetentionReminder(new Date(now.getTime() + DAY))).toEqual({ overdue: 2, notified: true })
    expect((await reminders()).map((n) => n.dedupeKey)).toEqual(['PERSON_RETENTION:2026-11-12', 'PERSON_RETENTION:2026-11-13'])
  })

  it('지난 사람이 없으면 만들지 않는다', async () => {
    await left('c@example.com', '내일까지', '2026-11-13')
    expect(await runPersonRetentionReminder(now)).toEqual({ overdue: 0, notified: false })
    expect(await reminders()).toHaveLength(0)
  })
})
