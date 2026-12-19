// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 신뢰된 기기 · 해제된 자동 차단의 보관 기간 정리(03-decisions 13-275 ② ③, 리뷰 R-225). 주소는 문서용(RFC 5737)만, 이름은 지어낸 것만.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { runBlockCleanup, runDeviceCookieCleanup } from '../service'

const now = new Date('2026-12-17T03:00:00Z') // 한국 2026-12-17 12:00
const U = 'u-r225-ip'

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: U } })
  await prisma.user.create({ data: { id: U, name: '정하율', email: 'hayul@r225.example.com', emailVerified: false } })
})
afterAll(async () => { await cleanDb(); await prisma.user.deleteMany({ where: { id: U } }); await prisma.$disconnect() })

const device = (tokenHash: string, lastSeenAt: Date) =>
  prisma.deviceCookie.create({ data: { userId: U, tokenHash, label: 'Chrome · macOS', registeredAt: lastSeenAt, lastSeenAt } })

describe('신뢰된 기기 — 마지막 사용 1년 + 하루(13-275 ②)', () => {
  it('기준보다 이른 기기만 지우고, 로그인 이력이 아직 가리키는 기기는 건너뛰며, 지운 건수를 한 줄 남긴다', async () => {
    // 기준일 = 한국 2026-12-17 의 1년 전 하루 앞 = 2025-12-16 00:00 KST(= 2025-12-15T15:00Z)
    const old = await device('r225-old', new Date('2025-12-15T14:59:00Z'))
    const edge = await device('r225-edge', new Date('2025-12-15T15:00:00Z'))
    const recent = await device('r225-recent', new Date('2026-12-01T00:00:00Z'))
    const held = await device('r225-held', new Date('2025-01-01T00:00:00Z'))
    await prisma.loginLog.create({ data: { userId: U, ip: '203.0.113.9', result: 'SUCCESS', deviceId: held.id, at: new Date('2025-01-01T00:00:00Z') } })

    const r = await runDeviceCookieCleanup(now)
    expect(r).toEqual({ deleted: 1, before: '2025-12-16' })
    const left = (await prisma.deviceCookie.findMany({ select: { id: true } })).map((d) => d.id).sort()
    expect(left).toEqual([edge.id, recent.id, held.id].sort())
    expect(left).not.toContain(old.id)
    // 가리키던 로그인 이력은 그대로 — 기기 칸도 비지 않았다
    expect((await prisma.loginLog.findFirstOrThrow()).deviceId).toBe(held.id)

    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'DEVICE_COOKIE_PURGE' } })
    expect(log).toMatchObject({ entity: 'device_cookie', action: 'DELETE', source: 'system' })
    expect(log.before).toEqual({ count: 1, before: '2025-12-16' })
    // 같은 날 다시 돌면 지울 것이 없고 기록도 늘지 않는다
    expect((await runDeviceCookieCleanup(now)).deleted).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'DEVICE_COOKIE_PURGE' } })).toBe(1)

    // 로그인 이력이 정리되면 다음 실행에서 그 기기도 지워진다
    await prisma.loginLog.deleteMany()
    expect((await runDeviceCookieCleanup(now)).deleted).toBe(1)
  })
})

describe('자동 차단 — 해제 뒤 1년(13-275 ③)', () => {
  it('해제 1년 지난 차단만 지우고, 효력 있는 차단 · 영구 차단 · 최근 해제는 남긴다', async () => {
    const at = new Date('2025-01-01T00:00:00Z')
    const released = await prisma.block.create({ data: { ip: '198.51.100.10', reason: 'FAIL_LIMIT', blockedAt: at, releasedBy: U, releasedAt: new Date('2025-12-16T14:59:00Z') } })
    const recent = await prisma.block.create({ data: { ip: '198.51.100.11', reason: 'FAIL_LIMIT', blockedAt: at, releasedBy: U, releasedAt: new Date('2025-12-16T15:00:00Z') } })
    const active = await prisma.block.create({ data: { ip: '198.51.100.12', reason: 'FAIL_LIMIT', blockedAt: at } })
    const permanent = await prisma.block.create({ data: { ip: '198.51.100.13', reason: 'FAIL_LIMIT', blockedAt: at, permanent: true } })

    const r = await runBlockCleanup(now)
    expect(r).toEqual({ deleted: 1, before: '2025-12-17' })
    const left = (await prisma.block.findMany({ select: { id: true } })).map((b) => b.id).sort()
    expect(left).toEqual([recent.id, active.id, permanent.id].sort())
    expect(left).not.toContain(released.id)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'BLOCK_PURGE' } })
    expect(log).toMatchObject({ entity: 'block', action: 'DELETE', source: 'system' })
    expect(log.before).toEqual({ count: 1, before: '2025-12-17' })
    expect((await runBlockCleanup(now)).deleted).toBe(0)
  })
})
