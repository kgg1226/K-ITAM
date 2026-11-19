// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// login_log 1년 정리 — 절대 규칙 9 가 약속한 삭제다(리뷰 01 R-14). 이어서 두 번 돌아도 결과가 같다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { runLoginLogCleanup } from '../service'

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
// 한국 2026-11-12 02:00. 기준은 1년 전 같은 날의 한국 00:00 = 2025-11-11T15:00:00Z.
const now = new Date('2026-11-11T17:00:00Z')
const cutoff = new Date('2025-11-11T15:00:00Z')

async function seed() {
  const row = (at: Date, userAgent: string) =>
    prisma.loginLog.create({
      // 시도한 아이디가 들어 있는 행 — 1년 뒤 지워져야 하는 바로 그 값이다(절대 규칙 9).
      data: { at, ip: '203.0.113.7', result: 'FAIL', failReason: 'BAD_PASSWORD', attemptedId: 'someone@example.com', userAgent },
    })
  await row(new Date(cutoff.getTime() - 200 * DAY), '오래전')
  await row(new Date(cutoff.getTime() - 1), '경계 1ms 앞')
  await row(cutoff, '경계')
  await row(new Date(now.getTime() - DAY), '어제')
}
const left = async () => (await prisma.loginLog.findMany({ orderBy: { at: 'asc' } })).map((r) => r.userAgent)
const purges = () => prisma.changeLog.findMany({ where: { type: 'LOGIN_LOG_PURGE' } })

describe('보관 기간 정리 — login_log 1년 (05-operations · 절대 규칙 9)', () => {
  it('1년이 지난 로그인 이력만 지우고, 지운 사실을 change_log 에 한 줄 남긴다', async () => {
    await seed()
    expect(await runLoginLogCleanup(now)).toEqual({ deleted: 2, before: '2025-11-12' })
    expect(await left()).toEqual(['경계', '어제'])

    const [log] = await purges()
    expect([log!.entity, log!.entityId, log!.action, log!.actorId, log!.source])
      .toEqual(['login_log', '2025-11-12', 'DELETE', null, 'system'])
    expect(log!.before).toEqual({ count: 2, before: '2025-11-12' })
    // 지운 기록에 시도한 아이디를 다시 적지 않는다 — 건수와 기준일뿐이다.
    expect(JSON.stringify(log)).not.toContain('someone@example.com')
  })

  it('이어서 두 번 돌려도 결과가 같다 — 두 번째는 지울 것도 남길 것도 없다', async () => {
    await seed()
    await runLoginLogCleanup(now)
    const after1 = { left: await left(), logs: (await purges()).length }
    expect(await runLoginLogCleanup(now)).toEqual({ deleted: 0, before: '2025-11-12' })
    expect({ left: await left(), logs: (await purges()).length }).toEqual(after1)
    expect(after1.logs).toBe(1)
  })

  it('지울 것이 없으면 change_log 를 남기지 않는다', async () => {
    await prisma.loginLog.create({ data: { at: new Date(now.getTime() - DAY), ip: '203.0.113.7', result: 'SUCCESS' } })
    expect((await runLoginLogCleanup(now)).deleted).toBe(0)
    expect(await purges()).toHaveLength(0)
  })

  it('기기 쿠키에 물린 기록도 지운다 — 기기 행은 남는다', async () => {
    const device = await prisma.deviceCookie.create({ data: { userId: 'u-1', tokenHash: 'h-1', label: 'Chrome · macOS' } })
    await prisma.loginLog.create({
      data: { at: new Date(cutoff.getTime() - DAY), ip: '203.0.113.7', result: 'SUCCESS', deviceId: device.id },
    })
    expect((await runLoginLogCleanup(now)).deleted).toBe(1)
    expect(await prisma.deviceCookie.count()).toBe(1)
  })

  it('이력 기록이 실패하면 삭제도 되돌아간다 (절대 규칙 6)', async () => {
    await seed()
    logFault.on = true
    await expect(runLoginLogCleanup(now)).rejects.toThrow('이력 기록 실패')
    expect(await prisma.loginLog.count()).toBe(4)
    expect(await purges()).toHaveLength(0)
  })
})
