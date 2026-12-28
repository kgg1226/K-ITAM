// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 만료가 지난 세션 줄 정리(03-decisions 13-275 ①, 리뷰 R-225). 이름은 지어낸 것만, 주소는 문서용(RFC 5737)만.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { runSessionCleanup } from '@/core/app/access/session'
import { allJobs } from '@/core/slots'

const U = 'u-r225-session'
const now = new Date('2026-12-17T03:00:00Z')

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: U } })
  await prisma.user.create({ data: { id: U, name: '윤서진', email: 'seojin@r225.example.com', emailVerified: false } })
})
afterAll(async () => { await cleanDb(); await prisma.user.deleteMany({ where: { id: U } }); await prisma.$disconnect() })

const session = (id: string, expiresAt: Date) => prisma.session.create({
  data: { id, token: `${id}-token`, userId: U, expiresAt, ipAddress: '203.0.113.20', userAgent: 'Mozilla/5.0 (예시)' },
})

describe('세션 — 만료가 지난 줄 정리(13-275 ①)', () => {
  it('만료가 지난 줄만 지우고 유효한 세션은 남기며, 지운 건수를 한 줄 남긴다', async () => {
    await session('r225-expired', new Date('2026-12-17T02:59:59Z'))
    await session('r225-valid', new Date('2026-12-17T03:20:00Z'))

    const r = await runSessionCleanup(now)
    // 공용 테스트 DB 에 다른 테스트가 남긴 만료 세션도 함께 지워질 수 있다 — 이 테스트의 줄로 판정한다
    expect(r.deleted).toBeGreaterThanOrEqual(1)
    const mine = (await prisma.session.findMany({ where: { userId: U }, select: { id: true } })).map((s) => s.id)
    expect(mine).toEqual(['r225-valid'])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SESSION_PURGE' } })
    expect(log).toMatchObject({ entity: 'session', entityId: '2026-12-17', action: 'DELETE', source: 'system' })
    expect(log.before).toEqual({ count: r.deleted, before: '2026-12-17' })
    // 기록에는 건수 · 기준일만 — IP · User-Agent · 토큰을 싣지 않는다
    expect(JSON.stringify(log)).not.toMatch(/203\.0\.113|Mozilla|token/)
    expect((await runSessionCleanup(now)).deleted).toBe(0)
  })

  it('매일 02:00 작업으로 등록되어 있다 — 신뢰된 기기 · 해제된 차단 정리도 함께', () => {
    const jobs = new Map(allJobs().map((j) => [j.name, j.cron]))
    expect(jobs.get('session-cleanup')).toBe('0 2 * * *')
    expect(jobs.get('device-cookie-cleanup')).toBe('0 2 * * *')
    expect(jobs.get('block-cleanup')).toBe('0 2 * * *')
  })
})
